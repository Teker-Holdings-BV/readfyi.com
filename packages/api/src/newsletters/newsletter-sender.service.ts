import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import {
  capitalizeFirst,
  enUS,
  isProdLike,
  NewsletterEnum,
} from '@readfyi/shared';
import {
  ACCOUNT_LEVEL_ERRORS,
  sendRatePerSecond,
  sleep,
} from 'src/email/bulk-send';
import { EmailService, SendEmailParams } from 'src/email/email.service';
import { PIPELINE_TIME_ZONE, SEND_CRON } from 'src/common/schedule';
import {
  issueDateFor,
  issuePreviewText,
  renderIssueHtml,
  renderIssuePlainText,
} from 'src/issues/issue-content';
import { IssuesEntity } from 'src/issues/issues.entity';
import { IssuesService } from 'src/issues/issues.service';
import { PreparePipelineService } from 'src/pipeline/prepare-pipeline.service';
import { SubscriptionsService } from 'src/subscriptions/subscriptions.service';
import { buildIssueEmailHeader } from './issue-email-header';

/**
 * When the newsletter is sent, in NEWSLETTER_TIME_ZONE. This is the Send job;
 * see common/schedule.ts for the Prepare job that runs before it.
 */
export const NEWSLETTER_CRON = SEND_CRON;
export const NEWSLETTER_TIME_ZONE = PIPELINE_TIME_ZONE;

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

/** One newsletter's recipients and today's issue, looked up before sending. */
interface SendEntry {
  newsletter: NewsletterEnum;
  recipients: { subscriberUuid: string; email: string }[];
  issue: IssuesEntity | null;
}

@Injectable()
export class NewsletterSenderService {
  private readonly logger = new Logger(NewsletterSenderService.name);
  private running = false;

  constructor(
    private readonly config: ConfigService,
    private readonly subscriptionsService: SubscriptionsService,
    private readonly emailService: EmailService,
    private readonly issuesService: IssuesService,
    private readonly prepare: PreparePipelineService,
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
      // Look up every newsletter first, so a missing issue is noticed (and
      // Prepare run, once) before the first email goes out.
      const entries: SendEntry[] = [];
      for (const newsletter of Object.values(NewsletterEnum)) {
        const recipients =
          await this.subscriptionsService.findActiveRecipients(newsletter);
        const issue =
          recipients.length > 0
            ? await this.issuesService.findForDay(newsletter, issueDate)
            : null;
        entries.push({ newsletter, recipients, issue });
      }
      await this.draftMissingIssues(entries, issueDate);

      for (const { newsletter, recipients, issue } of entries) {
        const summary = await this.sendNewsletter(
          newsletter,
          issueDate,
          recipients,
          issue,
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

  /**
   * Fallback for a Prepare run that never happened (e.g. the app restarted
   * across 09:00): when a newsletter with subscribers has no issue yet, runs
   * Prepare once for all of them, drafting only the missing issues. Joins a
   * Prepare run that is already in flight. An issue that is still missing
   * afterwards is reported by sendNewsletter and skipped.
   */
  private async draftMissingIssues(entries: SendEntry[], issueDate: string) {
    const missing = entries.filter((e) => e.recipients.length > 0 && !e.issue);
    if (missing.length === 0) return;

    this.logger.warn(
      `No issue drafted for ${missing.map((e) => `"${e.newsletter}"`).join(', ')} on ${issueDate}; running Prepare once to draft the missing issues.`,
    );
    try {
      await this.prepare.prepareMissingDrafts();
    } catch (error) {
      this.logger.error(
        `Prepare before sending failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    for (const entry of missing) {
      entry.issue = await this.issuesService.findForDay(
        entry.newsletter,
        issueDate,
      );
    }
  }

  private async sendNewsletter(
    newsletter: NewsletterEnum,
    issueDate: string,
    recipients: SendEntry['recipients'],
    issue: IssuesEntity | null,
    apiHost: string,
    wwwHost: string,
  ): Promise<NewsletterRunSummary> {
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
    const header = buildIssueEmailHeader(
      newsletter,
      issueDate,
      issuePreviewText(issue.markdown),
      wwwHost,
    );
    const rendered: RenderedIssue = {
      title: issue.title,
      html: header.html + renderIssueHtml(issue.markdown),
      text: header.text + renderIssuePlainText(issue.markdown),
    };

    this.logger.log(
      `Sending "${newsletter}" newsletter to ${recipients.length} subscribers.`,
    );

    const delayMs = 1000 / sendRatePerSecond(this.config);

    let marked = false;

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
      // Right after the first email, because this is what publishes the web
      // page that "View online" links to.
      if (summary.sent === 1 && !marked) {
        marked = await this.markSent(issue, newsletter);
      }
      // Stay below the SES max send rate (14/s on this account).
      await sleep(Math.max(0, delayMs - (Date.now() - startedAt)));
    }

    // Try again if that failed: an unmarked issue would be sent twice.
    if (summary.sent > 0 && !marked) await this.markSent(issue, newsletter);

    this.logger.log(
      `Finished "${newsletter}" newsletter: ${summary.sent} sent, ${summary.failed} failed${summary.stopped ? ', run stopped' : ''}.`,
    );
    return summary;
  }

  /** Returns whether it worked; a failure is logged and never stops the run. */
  private async markSent(
    issue: IssuesEntity,
    newsletter: NewsletterEnum,
  ): Promise<boolean> {
    try {
      await this.issuesService.markSent(issue.uuid);
      return true;
    } catch (error) {
      this.logger.error(
        `Sent "${newsletter}" ${issue.issueDate} but could not mark the issue as sent: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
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
        `<p>PS: How would you rate this issue from 1 to 10? Just reply to this email with a number.</p>`,
        `<p style="font-size:12px;color:#666">You receive this because you subscribed to FYI: ${label}.</p>`,
        `<p style="font-size:12px;color:#666"><a href="${manageLink}" style="color:#666">Manage your subscriptions</a> | `,
        `<a href="${manageLink}" style="color:#666">Unsubscribe</a></p>`,
      ].join(''),
      plainTextContent: [
        rendered.text,
        '',
        '--',
        `PS: How would you rate this issue from 1 to 10? Just reply to this email with a number.`,
        `You receive this because you subscribed to FYI: ${label}.`,
        '',
        `Manage your subscriptions or unsubscribe: ${manageLink}`,
        '',
      ].join('\n'),
      headers: {
        'List-Unsubscribe': `<${oneClickLink}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
    };
  }
}
