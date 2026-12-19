import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { NewsletterEnum } from '@readfyi/shared';
import { IsNull, Not, Repository } from 'typeorm';
import { ArticlesService } from '../sources/articles.service';
import {
  buildIssueMarkdown,
  formatIssueTitle,
  issueDateFor,
} from './issue-content';
import { IssuesEntity } from './issues.entity';

/** Number of articles in each newsletter issue. */
export const ARTICLES_PER_ISSUE = 10;

export type DraftStatus =
  | 'drafted'
  | 'overwritten'
  | 'skipped-no-articles'
  | 'skipped-already-sent'
  | 'failed';

export interface DraftIssueSummary {
  newsletter: NewsletterEnum;
  issueDate: string;
  status: DraftStatus;
  articles: number;
  error?: string;
}

@Injectable()
export class IssuesService {
  private readonly logger = new Logger(IssuesService.name);

  constructor(
    @InjectRepository(IssuesEntity)
    private readonly issues: Repository<IssuesEntity>,
    private readonly articles: ArticlesService,
  ) {}

  /**
   * Drafts today's (UTC day) issue for every newsletter: ranks the top
   * articles and stores them as markdown. Newsletters are independent: one
   * failing never stops the others.
   *
   * Re-running on the same day overwrites an unsent issue, but never touches
   * one that was already sent. A newsletter without articles gets no issue.
   */
  async draftIssues(now = new Date()): Promise<DraftIssueSummary[]> {
    const issueDate = issueDateFor(now);
    const summaries: DraftIssueSummary[] = [];

    for (const newsletter of Object.values(NewsletterEnum)) {
      const summary = await this.draftIssue(newsletter, issueDate, now);
      summaries.push(summary);
    }
    return summaries;
  }

  private async draftIssue(
    newsletter: NewsletterEnum,
    issueDate: string,
    now: Date,
  ): Promise<DraftIssueSummary> {
    const summary = (status: DraftStatus, articles = 0, error?: string) => ({
      newsletter,
      issueDate,
      status,
      articles,
      ...(error === undefined ? {} : { error }),
    });

    try {
      const existing = await this.findForDay(newsletter, issueDate);
      if (existing?.sentAt) {
        this.logger.log(
          `Issue "${newsletter}" ${issueDate} was already sent; leaving it untouched.`,
        );
        return summary('skipped-already-sent');
      }

      const top = await this.articles.findTopForNewsletter(
        newsletter,
        ARTICLES_PER_ISSUE,
        now,
      );
      if (top.length === 0) {
        this.logger.error(
          `No scored articles found for "${newsletter}" on ${issueDate}; no issue drafted.`,
        );
        return summary('skipped-no-articles');
      }

      const title = formatIssueTitle(issueDate);
      const markdown = buildIssueMarkdown(top);

      if (existing) {
        // The sentAt guard makes the overwrite atomic against a concurrent Send.
        const result = await this.issues.update(
          { uuid: existing.uuid, sentAt: IsNull() },
          { title, markdown },
        );
        if (!result.affected) {
          this.logger.log(
            `Issue "${newsletter}" ${issueDate} was sent meanwhile; leaving it untouched.`,
          );
          return summary('skipped-already-sent');
        }
        this.logger.log(
          `Overwrote the draft of "${newsletter}" ${issueDate} (${top.length} articles).`,
        );
        return summary('overwritten', top.length);
      }

      await this.issues.insert({
        newsletter,
        issueDate,
        title,
        markdown,
        sentAt: null,
      });
      this.logger.log(
        `Drafted "${newsletter}" ${issueDate} (${top.length} articles).`,
      );
      return summary('drafted', top.length);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `Drafting "${newsletter}" ${issueDate} failed: ${message}`,
      );
      return summary('failed', 0, message);
    }
  }

  findForDay(
    newsletter: NewsletterEnum,
    issueDate: string,
  ): Promise<IssuesEntity | null> {
    return this.issues.findOne({ where: { newsletter, issueDate } });
  }

  /** Only issues that were sent are public; drafts never are. */
  findPublished(
    newsletter: NewsletterEnum,
    issueDate: string,
  ): Promise<IssuesEntity | null> {
    return this.issues.findOne({
      where: { newsletter, issueDate, sentAt: Not(IsNull()) },
    });
  }

  async markSent(uuid: string, sentAt = new Date()): Promise<void> {
    await this.issues.update({ uuid }, { sentAt });
  }
}
