import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import {
  capitalizeFirst,
  enUS,
  isProdLike,
  NewsletterEnum,
} from '@readfyi/shared';
import { EmailService, SendEmailParams } from 'src/email/email.service';
import { PIPELINE_TIME_ZONE, SEND_CRON } from 'src/common/schedule';
import {
  issueDateFor,
  renderIssueHtml,
  renderIssuePlainText,
} from 'src/issues/issue-content';
import { IssuesService } from 'src/issues/issues.service';
import { SubscriptionsService } from 'src/subscriptions/subscriptions.service';

/**
 * When the newsletter is sent, in NEWSLETTER_TIME_ZONE. This is the Send job;
 * see common/schedule.ts for the Prepare job that runs before it.
 */
export const NEWSLETTER_CRON = SEND_CRON;
export const NEWSLETTER_TIME_ZONE = PIPELINE_TIME_ZONE;

/** SES errors that affect every send: stop the run instead of retrying. */
const ACCOUNT_LEVEL_ERRORS = new Set([
  'AccountSuspendedException',
  'SendingPausedException',
]);

export interface NewsletterRunSummary {
  newsletter: NewsletterEnum;
  recipients: number;
  sent: number;
  failed: number;
  /** True when an account-level SES error stopped the run. */
  stopped: boolean;
  /** Why nothing was sent, when that was decided before sending. */
  skipped?: 'no-subscribers' | 'no-issue' | 'already-sent';
}

/** The issue as rendered once per newsletter run. */
interface RenderedIssue {
  title: string;
  html: string;
  text: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

@Injectable()
export class NewsletterSenderService {
  private readonly logger = new Logger(NewsletterSenderService.name);
  private running = false;

  constructor(
    private readonly config: ConfigService,
    private readonly subscriptionsService: SubscriptionsService,
    private readonly emailService: EmailService,
    private readonly issuesService: IssuesService,
  ) {}

  @Cron(NEWSLETTER_CRON, { name: 'newsletter', timeZone: NEWSLETTER_TIME_ZONE })
  async sendNewsletters(): Promise<NewsletterRunSummary[]> {
    if (this.running) {
      this.logger.warn(
        'Previous newsletter run is still in progress; skipping.',
      );
      return [];
    }

    const apiHost = this.config.get<string>('API_HOST');
    const wwwHost = this.config.get<string>('WWW_HOST');
    if (isProdLike() && (!apiHost || !wwwHost)) {
      // Bulk mail without working unsubscribe links breaks Gmail/Yahoo sender
      // rules and invites spam complaints, so don't send at all.
      this.logger.error(
        'Newsletter run aborted: API_HOST and WWW_HOST must be set for unsubscribe links.',
      );
      return [];
    }

    this.running = true;
    // The UTC day the Draft step wrote the issues for.
    const issueDate = issueDateFor(new Date());
    const summaries: NewsletterRunSummary[] = [];
    try {
      for (const newsletter of Object.values(NewsletterEnum)) {
        const summary = await this.sendNewsletter(
          newsletter,
          issueDate,
          apiHost ?? 'http://localhost:3000',
          wwwHost ?? 'http://localhost:3001',
        );
        summaries.push(summary);
        if (summary.stopped) break;
      }
    } finally {
      this.running = false;
    }
    return summaries;
  }

  private async sendNewsletter(
    newsletter: NewsletterEnum,
    issueDate: string,
    apiHost: string,
    wwwHost: string,
  ): Promise<NewsletterRunSummary> {
    const recipients =
      await this.subscriptionsService.findActiveRecipients(newsletter);
    const summary: NewsletterRunSummary = {
      newsletter,
      recipients: recipients.length,
      sent: 0,
      failed: 0,
      stopped: false,
    };
    if (recipients.length === 0) {
      this.logger.log(`No subscribers for "${newsletter}"; skipping.`);
      return { ...summary, skipped: 'no-subscribers' };
    }

    const issue = await this.issuesService.findForDay(newsletter, issueDate);
    if (!issue) {
      this.logger.error(
        `No issue was drafted for "${newsletter}" on ${issueDate}; not sending this newsletter.`,
      );
      return { ...summary, skipped: 'no-issue' };
    }
    if (issue.sentAt) {
      this.logger.warn(
        `Issue "${newsletter}" ${issueDate} was already sent at ${issue.sentAt.toISOString()}; skipping so nobody gets it twice.`,
      );
      return { ...summary, skipped: 'already-sent' };
    }

    // Rendered once per newsletter, so every recipient gets the same issue.
    const rendered: RenderedIssue = {
      title: issue.title,
      html: renderIssueHtml(issue.markdown),
      text: renderIssuePlainText(issue.markdown),
    };

    this.logger.log(
      `Sending "${newsletter}" newsletter to ${recipients.length} subscribers.`,
    );

    const delayMs = 1000 / this.sendRatePerSecond();

    for (const recipient of recipients) {
      const startedAt = Date.now();
      try {
        await this.emailService.send(
          this.buildEmail(newsletter, rendered, recipient, apiHost, wwwHost),
        );
        summary.sent++;
      } catch (error) {
        summary.failed++;
        const name = (error as { name?: string })?.name ?? '';
        // SesMailProvider already logged the details for this recipient.
        if (ACCOUNT_LEVEL_ERRORS.has(name)) {
          this.logger.error(
            `Newsletter run stopped: SES returned ${name}, so no further emails are sent.`,
          );
          summary.stopped = true;
          break;
        }
      }
      // Stay below the SES max send rate (14/s on this account).
      await sleep(Math.max(0, delayMs - (Date.now() - startedAt)));
    }

    if (summary.sent > 0) {
      try {
        await this.issuesService.markSent(issue.uuid);
      } catch (error) {
        this.logger.error(
          `Sent "${newsletter}" ${issueDate} but could not mark the issue as sent: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    this.logger.log(
      `Finished "${newsletter}" newsletter: ${summary.sent} sent, ${summary.failed} failed${summary.stopped ? ', run stopped' : ''}.`,
    );
    return summary;
  }

  private buildEmail(
    newsletter: NewsletterEnum,
    rendered: RenderedIssue,
    recipient: { subscriberUuid: string; email: string },
    apiHost: string,
    wwwHost: string,
  ): SendEmailParams {
    const token = encodeURIComponent(recipient.subscriberUuid);
    const manageLink = `${wwwHost}/manage-subscriptions?token=${token}`;
    const oneClickLink = `${apiHost}/subscriptions/unsubscribe?token=${token}&newsletter=${encodeURIComponent(newsletter)}`;
    const label = capitalizeFirst(enUS[newsletter]);

    return {
      fromName: `FYI: ${label}`,
      to: [{ email: recipient.email, name: '' }],
      subject: rendered.title,
      htmlBody: [
        rendered.html,
        `<p style="font-size:12px;color:#666">You receive this because you subscribed to FYI: ${label}. `,
        `<a href="${manageLink}" style="color:#666">Unsubscribe or manage your subscriptions</a>.</p>`,
      ].join(''),
      plainTextContent: [
        rendered.text,
        '',
        '--',
        `You receive this because you subscribed to FYI: ${label}.`,
        `Unsubscribe or manage your subscriptions: ${manageLink}`,
        '',
      ].join('\n'),
      headers: {
        'List-Unsubscribe': `<${oneClickLink}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
    };
  }

  private sendRatePerSecond(): number {
    const rate = Number(this.config.get<string>('NEWSLETTER_SEND_RATE'));
    return Number.isFinite(rate) && rate > 0 ? rate : 14;
  }
}
