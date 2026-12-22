import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { NewsletterEnum } from '@readfyi/shared';
import { IsNull, LessThan, MoreThan, Not, Repository } from 'typeorm';
import { RankedArticle } from '../sources/article-ranking';
import { ArticlesService } from '../sources/articles.service';
import {
  buildIssueMarkdown,
  formatIssueTitle,
  issueDateFor,
} from './issue-content';
import { IssueWriterService } from './issue-writer.service';
import { IssuesEntity } from './issues.entity';

/** Number of articles in each newsletter issue. */
export const ARTICLES_PER_ISSUE = 10;

export type DraftStatus =
  | 'drafted'
  | 'overwritten'
  | 'skipped-no-articles'
  | 'skipped-already-sent'
  | 'skipped-existing'
  | 'failed';

export interface DraftOptions {
  /**
   * Draft only newsletters without an issue for the day, and never touch an
   * existing draft: it may have been edited before Send.
   */
  onlyMissing?: boolean;
}

export interface DraftIssueSummary {
  newsletter: NewsletterEnum;
  issueDate: string;
  status: DraftStatus;
  articles: number;
  error?: string;
  /** Who wrote the subject and summaries; 'fallback' means Claude failed. */
  writer?: 'claude' | 'fallback';
}

/** A link to another issue of the same newsletter. */
export interface IssueLink {
  /** The UTC day, 'YYYY-MM-DD'. */
  issueDate: string;
  title: string;
}

@Injectable()
export class IssuesService {
  private readonly logger = new Logger(IssuesService.name);

  constructor(
    @InjectRepository(IssuesEntity)
    private readonly issues: Repository<IssuesEntity>,
    private readonly articles: ArticlesService,
    private readonly writer: IssueWriterService,
  ) {}

  /**
   * Drafts today's (UTC day) issue for every newsletter: ranks the top
   * articles and stores them as markdown. Newsletters are independent: one
   * failing never stops the others.
   *
   * Re-running on the same day overwrites an unsent issue, but never touches
   * one that was already sent. With `onlyMissing` it never touches any existing
   * issue, sent or not. A newsletter without articles gets no issue.
   */
  async draftIssues(
    now = new Date(),
    options: DraftOptions = {},
  ): Promise<DraftIssueSummary[]> {
    const issueDate = issueDateFor(now);
    const summaries: DraftIssueSummary[] = [];

    for (const newsletter of Object.values(NewsletterEnum)) {
      const summary = await this.draftIssue(
        newsletter,
        issueDate,
        now,
        options,
      );
      summaries.push(summary);
    }
    return summaries;
  }

  private async draftIssue(
    newsletter: NewsletterEnum,
    issueDate: string,
    now: Date,
    options: DraftOptions,
  ): Promise<DraftIssueSummary> {
    const summary = (
      status: DraftStatus,
      articles = 0,
      error?: string,
      writer?: DraftIssueSummary['writer'],
    ): DraftIssueSummary => ({
      newsletter,
      issueDate,
      status,
      articles,
      ...(error === undefined ? {} : { error }),
      ...(writer === undefined ? {} : { writer }),
    });

    try {
      const existing = await this.findForDay(newsletter, issueDate);
      if (existing?.sentAt) {
        this.logger.log(
          `Issue "${newsletter}" ${issueDate} was already sent; leaving it untouched.`,
        );
        return summary('skipped-already-sent');
      }
      if (existing && options.onlyMissing) {
        this.logger.log(
          `Issue "${newsletter}" ${issueDate} is already drafted; leaving the draft untouched.`,
        );
        return summary('skipped-existing');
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

      const { title, markdown, writer } = await this.write(
        newsletter,
        issueDate,
        top,
      );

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
        return summary('overwritten', top.length, undefined, writer);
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
      return summary('drafted', top.length, undefined, writer);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `Drafting "${newsletter}" ${issueDate} failed: ${message}`,
      );
      return summary('failed', 0, message);
    }
  }

  /**
   * The title and markdown of an issue: written by Claude, or (when Claude
   * fails twice or has no key) the date title with linked titles only, so the
   * newsletter still goes out.
   */
  private async write(
    newsletter: NewsletterEnum,
    issueDate: string,
    top: RankedArticle[],
  ): Promise<{
    title: string;
    markdown: string;
    writer: 'claude' | 'fallback';
  }> {
    try {
      const written = await this.writer.write(newsletter, top);
      return {
        title: written.title,
        markdown: buildIssueMarkdown(
          top.map((article, i) => ({
            ...article,
            summary: written.summaries[i],
          })),
        ),
        writer: 'claude',
      };
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `Claude could not write "${newsletter}" ${issueDate}; using the fallback issue: ${reason}`,
      );
      return {
        title: formatIssueTitle(issueDate),
        markdown: buildIssueMarkdown(top),
        writer: 'fallback',
      };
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

  /**
   * All sent issues, newest first. The markdown is left out because the list
   * can hold years of issues.
   */
  listPublished(newsletter: NewsletterEnum): Promise<IssuesEntity[]> {
    return this.issues.find({
      where: { newsletter, sentAt: Not(IsNull()) },
      order: { issueDate: 'DESC' },
      // uuid is required: without the primary key TypeORM merges all rows
      // into one entity.
      select: { uuid: true, issueDate: true, title: true, sentAt: true },
    });
  }

  /** The closest sent issues before and after a day. */
  async findNeighbours(
    newsletter: NewsletterEnum,
    issueDate: string,
  ): Promise<{ previous: IssueLink | null; next: IssueLink | null }> {
    const [previous, next] = await Promise.all([
      this.issues.findOne({
        where: {
          newsletter,
          issueDate: LessThan(issueDate),
          sentAt: Not(IsNull()),
        },
        order: { issueDate: 'DESC' },
        select: { uuid: true, issueDate: true, title: true },
      }),
      this.issues.findOne({
        where: {
          newsletter,
          issueDate: MoreThan(issueDate),
          sentAt: Not(IsNull()),
        },
        order: { issueDate: 'ASC' },
        select: { uuid: true, issueDate: true, title: true },
      }),
    ]);
    // Only the public fields: the uuid never leaves the service.
    const link = (issue: IssuesEntity | null): IssueLink | null =>
      issue && { issueDate: issue.issueDate, title: issue.title };
    return { previous: link(previous), next: link(next) };
  }

  async markSent(uuid: string, sentAt = new Date()): Promise<void> {
    await this.issues.update({ uuid }, { sentAt });
  }
}
