import {
  BadRequestException,
  Controller,
  Get,
  NotFoundException,
  Param,
} from '@nestjs/common';
import { NewsletterEnum } from '@readfyi/shared';
import { isIssueDate } from './issue-content';
import { IssueLink, IssuesService } from './issues.service';

/** What the public issue endpoint returns. Nothing else is exposed. */
export interface PublishedIssueResponse {
  newsletter: NewsletterEnum;
  /** The UTC day, 'YYYY-MM-DD'. */
  issueDate: string;
  title: string;
  markdown: string;
  /** ISO timestamp of when the issue was emailed. */
  sentAt: Date;
  /** The sent issue before this one, or null for the first. */
  previous: IssueLink | null;
  /** The sent issue after this one, or null for the latest. */
  next: IssueLink | null;
}

/** What the public issue list returns: sent issues only, newest first. */
export interface PublishedIssueListResponse {
  newsletter: NewsletterEnum;
  issues: {
    /** The UTC day, 'YYYY-MM-DD'. */
    issueDate: string;
    title: string;
    /** ISO timestamp of when the issue was emailed. */
    sentAt: Date;
  }[];
}

const isNewsletter = (value: string): value is NewsletterEnum =>
  (Object.values(NewsletterEnum) as string[]).includes(value);

@Controller('newsletters')
export class IssuesController {
  constructor(private readonly issuesService: IssuesService) {}

  /** The sent issues, for the public archive and sitemap. Never drafts. */
  @Get(':newsletter/issues')
  async listPublishedIssues(
    @Param('newsletter') newsletter: string,
  ): Promise<PublishedIssueListResponse> {
    if (!isNewsletter(newsletter)) {
      throw new BadRequestException('Unknown newsletter.');
    }

    const issues = await this.issuesService.listPublished(newsletter);
    return {
      newsletter,
      issues: issues.map(({ issueDate, title, sentAt }) => ({
        issueDate,
        title,
        // listPublished only returns sent issues, so sentAt is set.
        sentAt: sentAt!,
      })),
    };
  }

  /** A sent issue, for the public web page. Drafts are never returned. */
  @Get(':newsletter/issues/:date')
  async getPublishedIssue(
    @Param('newsletter') newsletter: string,
    @Param('date') date: string,
  ): Promise<PublishedIssueResponse> {
    if (!isNewsletter(newsletter)) {
      throw new BadRequestException('Unknown newsletter.');
    }
    if (!isIssueDate(date)) {
      throw new BadRequestException('The date must be a real YYYY-MM-DD day.');
    }

    const issue = await this.issuesService.findPublished(newsletter, date);
    if (!issue || !issue.sentAt) {
      throw new NotFoundException('Issue not found.');
    }

    const { previous, next } = await this.issuesService.findNeighbours(
      newsletter,
      date,
    );

    return {
      newsletter,
      issueDate: date,
      title: issue.title,
      markdown: issue.markdown,
      sentAt: issue.sentAt,
      previous,
      next,
    };
  }
}
