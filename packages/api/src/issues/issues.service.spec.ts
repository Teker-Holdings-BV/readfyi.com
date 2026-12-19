import { Logger } from '@nestjs/common';
import { NewsletterEnum } from '@readfyi/shared';
import { IsNull, Not, Repository } from 'typeorm';
import { ArticlesService } from '../sources/articles.service';
import { buildIssueMarkdown } from './issue-content';
import { IssuesEntity } from './issues.entity';
import { IssuesService } from './issues.service';

describe('IssuesService', () => {
  const now = new Date('2026-12-19T09:00:00Z');
  const top = [
    { title: 'Article 1', url: 'https://example.com/1' },
    { title: 'Article 2', url: 'https://example.com/2' },
  ];
  const newsletters = Object.values(NewsletterEnum);

  let findOne: jest.Mock;
  let insert: jest.Mock;
  let update: jest.Mock;
  let findTopForNewsletter: jest.Mock;
  let logError: jest.SpyInstance;
  let service: IssuesService;

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    logError = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);

    findOne = jest.fn().mockResolvedValue(null);
    insert = jest.fn().mockResolvedValue(undefined);
    update = jest.fn().mockResolvedValue({ affected: 1 });
    findTopForNewsletter = jest.fn().mockResolvedValue(top);

    service = new IssuesService(
      { findOne, insert, update } as unknown as Repository<IssuesEntity>,
      { findTopForNewsletter } as unknown as ArticlesService,
    );
  });

  afterEach(() => jest.restoreAllMocks());

  it('inserts one issue per newsletter when none exists', async () => {
    const result = await service.draftIssues(now);

    expect(result).toEqual(
      newsletters.map((newsletter) => ({
        newsletter,
        issueDate: '2026-12-19',
        status: 'drafted',
        articles: 2,
      })),
    );
    expect(insert).toHaveBeenCalledTimes(newsletters.length);
    for (const newsletter of newsletters) {
      expect(insert).toHaveBeenCalledWith({
        newsletter,
        issueDate: '2026-12-19',
        title: 'Saturday, December 19, 2026',
        markdown: buildIssueMarkdown(top),
        sentAt: null,
      });
      expect(findTopForNewsletter).toHaveBeenCalledWith(newsletter, 10, now);
    }
    expect(update).not.toHaveBeenCalled();
  });

  it('overwrites title and markdown of an unsent issue', async () => {
    findOne.mockResolvedValue({ uuid: 'u1', sentAt: null });

    const result = await service.draftIssues(now);

    expect(result.every((r) => r.status === 'overwritten')).toBe(true);
    expect(insert).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledWith(
      { uuid: 'u1', sentAt: IsNull() },
      {
        title: 'Saturday, December 19, 2026',
        markdown: buildIssueMarkdown(top),
      },
    );
  });

  it('reports skipped-already-sent when the overwrite affects no row', async () => {
    findOne.mockResolvedValue({ uuid: 'u1', sentAt: null });
    update.mockResolvedValue({ affected: 0 });

    const result = await service.draftIssues(now);

    expect(result.every((r) => r.status === 'skipped-already-sent')).toBe(true);
  });

  it('leaves an issue that was already sent untouched and does not rank', async () => {
    findOne.mockResolvedValue({ uuid: 'u1', sentAt: new Date() });

    const result = await service.draftIssues(now);

    expect(result.every((r) => r.status === 'skipped-already-sent')).toBe(true);
    expect(findTopForNewsletter).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it('creates no row and logs an error when there are no articles', async () => {
    findTopForNewsletter.mockResolvedValue([]);

    const result = await service.draftIssues(now);

    expect(
      result.every((r) => r.status === 'skipped-no-articles' && !r.articles),
    ).toBe(true);
    expect(insert).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalled();
  });

  it('keeps drafting the other newsletters when one fails', async () => {
    findTopForNewsletter.mockImplementation((newsletter: NewsletterEnum) =>
      newsletter === newsletters[0]
        ? Promise.reject(new Error('jev down'))
        : Promise.resolve(top),
    );

    const result = await service.draftIssues(now);

    expect(result[0]).toMatchObject({
      newsletter: newsletters[0],
      status: 'failed',
      error: 'jev down',
    });
    expect(result.slice(1).every((r) => r.status === 'drafted')).toBe(true);
    expect(logError).toHaveBeenCalled();
  });

  it('looks up and marks issues', async () => {
    const row = { uuid: 'u1' };
    findOne.mockResolvedValue(row);

    expect(await service.findForDay(NewsletterEnum.AI, '2026-12-19')).toBe(row);
    expect(findOne).toHaveBeenCalledWith({
      where: { newsletter: NewsletterEnum.AI, issueDate: '2026-12-19' },
    });

    await service.markSent('u1', now);
    expect(update).toHaveBeenCalledWith({ uuid: 'u1' }, { sentAt: now });
  });

  it('finds only published (sent) issues', async () => {
    const row = { uuid: 'u1' };
    findOne.mockResolvedValueOnce(row);
    expect(await service.findPublished(NewsletterEnum.AI, '2026-12-19')).toBe(
      row,
    );
    expect(findOne).toHaveBeenCalledWith({
      where: {
        newsletter: NewsletterEnum.AI,
        issueDate: '2026-12-19',
        sentAt: Not(IsNull()),
      },
    });

    findOne.mockResolvedValueOnce(null);
    expect(
      await service.findPublished(NewsletterEnum.AI, '2026-12-19'),
    ).toBeNull();
  });
});
