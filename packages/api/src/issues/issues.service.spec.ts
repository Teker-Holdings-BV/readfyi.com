import { Logger } from '@nestjs/common';
import { NewsletterEnum } from '@readfyi/shared';
import { IsNull, LessThan, MoreThan, Not, Repository } from 'typeorm';
import { ArticlesService } from '../sources/articles.service';
import { buildIssueMarkdown, formatIssueTitle } from './issue-content';
import { IssueWriterService } from './issue-writer.service';
import { IssuesEntity } from './issues.entity';
import { IssuesService } from './issues.service';

describe('IssuesService', () => {
  const now = new Date('2026-12-19T09:00:00Z');
  const top = [
    { title: 'Article 1', url: 'https://example.com/1' },
    { title: 'Article 2', url: 'https://example.com/2' },
  ];
  const written = {
    title: 'One 🧪 · Two 📈',
    summaries: ['Summary one.', 'Summary two.'],
  };
  const withSummaries = top.map((article, i) => ({
    ...article,
    summary: written.summaries[i],
  }));
  const newsletters = Object.values(NewsletterEnum);

  let findOne: jest.Mock;
  let find: jest.Mock;
  let insert: jest.Mock;
  let update: jest.Mock;
  let findTopForNewsletter: jest.Mock;
  let write: jest.Mock;
  let logError: jest.SpyInstance;
  let service: IssuesService;

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    logError = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);

    findOne = jest.fn().mockResolvedValue(null);
    find = jest.fn().mockResolvedValue([]);
    insert = jest.fn().mockResolvedValue(undefined);
    update = jest.fn().mockResolvedValue({ affected: 1 });
    findTopForNewsletter = jest.fn().mockResolvedValue(top);
    write = jest.fn().mockResolvedValue(written);

    service = new IssuesService(
      { findOne, find, insert, update } as unknown as Repository<IssuesEntity>,
      { findTopForNewsletter } as unknown as ArticlesService,
      { write } as unknown as IssueWriterService,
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
        writer: 'claude',
      })),
    );
    expect(insert).toHaveBeenCalledTimes(newsletters.length);
    for (const newsletter of newsletters) {
      expect(insert).toHaveBeenCalledWith({
        newsletter,
        issueDate: '2026-12-19',
        title: written.title,
        markdown: buildIssueMarkdown(withSummaries),
        sentAt: null,
      });
      expect(findTopForNewsletter).toHaveBeenCalledWith(newsletter, 10, now);
      expect(write).toHaveBeenCalledWith(newsletter, top);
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
      { title: written.title, markdown: buildIssueMarkdown(withSummaries) },
    );
    expect(result.every((r) => r.writer === 'claude')).toBe(true);
  });

  it('falls back to the date title and unsummarised links when the writer fails', async () => {
    write.mockRejectedValue(new Error('claude down'));

    const result = await service.draftIssues(now);

    expect(result.every((r) => r.status === 'drafted')).toBe(true);
    expect(result.every((r) => r.writer === 'fallback')).toBe(true);
    expect(insert).toHaveBeenCalledTimes(newsletters.length);
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({
        title: formatIssueTitle('2026-12-19'),
        markdown: buildIssueMarkdown(top),
      }),
    );
    expect(logError).toHaveBeenCalledWith(
      expect.stringContaining('claude down'),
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
    expect(write).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  describe('with onlyMissing', () => {
    it('never touches an existing unsent issue', async () => {
      findOne.mockResolvedValue({ uuid: 'u1', sentAt: null });

      const result = await service.draftIssues(now, { onlyMissing: true });

      expect(result.map((r) => r.status)).toEqual(
        newsletters.map(() => 'skipped-existing'),
      );
      expect(findTopForNewsletter).not.toHaveBeenCalled();
      expect(write).not.toHaveBeenCalled();
      expect(update).not.toHaveBeenCalled();
      expect(insert).not.toHaveBeenCalled();
    });

    it('still inserts an issue that does not exist', async () => {
      const result = await service.draftIssues(now, { onlyMissing: true });

      expect(result.map((r) => r.status)).toEqual(
        newsletters.map(() => 'drafted'),
      );
      expect(insert).toHaveBeenCalledTimes(newsletters.length);
    });

    it('still reports an issue that was already sent', async () => {
      findOne.mockResolvedValue({ uuid: 'u1', sentAt: new Date() });

      const result = await service.draftIssues(now, { onlyMissing: true });

      expect(result.map((r) => r.status)).toEqual(
        newsletters.map(() => 'skipped-already-sent'),
      );
      expect(insert).not.toHaveBeenCalled();
      expect(update).not.toHaveBeenCalled();
    });
  });

  it('creates no row and logs an error when there are no articles', async () => {
    findTopForNewsletter.mockResolvedValue([]);

    const result = await service.draftIssues(now);

    expect(
      result.every((r) => r.status === 'skipped-no-articles' && !r.articles),
    ).toBe(true);
    expect(insert).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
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

  it('lists sent issues newest first, without the markdown', async () => {
    const rows = [{ uuid: 'u2' }, { uuid: 'u1' }];
    find.mockResolvedValue(rows);

    expect(await service.listPublished(NewsletterEnum.AI)).toBe(rows);
    expect(find).toHaveBeenCalledWith({
      where: { newsletter: NewsletterEnum.AI, sentAt: Not(IsNull()) },
      order: { issueDate: 'DESC' },
      // Without uuid (the primary key) TypeORM merges all rows into one.
      select: { uuid: true, issueDate: true, title: true, sentAt: true },
    });
  });

  it('finds the sent issues before and after a day, without their uuid', async () => {
    findOne
      .mockResolvedValueOnce({
        uuid: 'u1',
        issueDate: '2026-12-18',
        title: 'Friday',
      })
      .mockResolvedValueOnce({
        uuid: 'u3',
        issueDate: '2026-12-21',
        title: 'Monday',
      });

    const result = await service.findNeighbours(
      NewsletterEnum.AI,
      '2026-12-19',
    );

    expect(result).toStrictEqual({
      previous: { issueDate: '2026-12-18', title: 'Friday' },
      next: { issueDate: '2026-12-21', title: 'Monday' },
    });
    expect(findOne).toHaveBeenCalledTimes(2);
    expect(findOne).toHaveBeenNthCalledWith(1, {
      where: {
        newsletter: NewsletterEnum.AI,
        issueDate: LessThan('2026-12-19'),
        sentAt: Not(IsNull()),
      },
      order: { issueDate: 'DESC' },
      select: { uuid: true, issueDate: true, title: true },
    });
    expect(findOne).toHaveBeenNthCalledWith(2, {
      where: {
        newsletter: NewsletterEnum.AI,
        issueDate: MoreThan('2026-12-19'),
        sentAt: Not(IsNull()),
      },
      order: { issueDate: 'ASC' },
      select: { uuid: true, issueDate: true, title: true },
    });
  });

  it('returns null where there is no neighbouring issue', async () => {
    expect(
      await service.findNeighbours(NewsletterEnum.AI, '2026-12-19'),
    ).toStrictEqual({ previous: null, next: null });
  });
});
