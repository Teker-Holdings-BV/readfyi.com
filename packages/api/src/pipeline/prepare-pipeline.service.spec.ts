import { Logger } from '@nestjs/common';
import { IssuesService } from '../issues/issues.service';
import { ArticleScoringService } from '../sources/article-scoring.service';
import { ArticleScraperService } from '../sources/article-scraper.service';
import { ArticlesService } from '../sources/articles.service';
import { PreparePipelineService } from './prepare-pipeline.service';

describe('PreparePipelineService', () => {
  let calls: string[];
  let scrape: jest.Mock;
  let deleteExpiredArticles: jest.Mock;
  let scoreUnscoredArticles: jest.Mock;
  let draftIssues: jest.Mock;
  let logError: jest.SpyInstance;
  let service: PreparePipelineService;

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    logError = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);

    calls = [];
    scrape = jest.fn(() => {
      calls.push('scrape');
      return Promise.resolve({ inserted: 3 });
    });
    deleteExpiredArticles = jest.fn(() => {
      calls.push('cleanup');
      return Promise.resolve(2);
    });
    scoreUnscoredArticles = jest.fn(() => {
      calls.push('score');
      return Promise.resolve({ scored: 3 });
    });
    draftIssues = jest.fn(() => {
      calls.push('draft');
      return Promise.resolve([{ newsletter: 'ai', status: 'drafted' }]);
    });

    service = new PreparePipelineService(
      { scrape } as unknown as ArticleScraperService,
      { deleteExpiredArticles } as unknown as ArticlesService,
      { scoreUnscoredArticles } as unknown as ArticleScoringService,
      { draftIssues } as unknown as IssuesService,
    );
  });

  afterEach(() => jest.restoreAllMocks());

  it('runs scrape, then cleanup, then score, then draft', async () => {
    const result = await service.prepare();

    expect(calls).toEqual(['scrape', 'cleanup', 'score', 'draft']);
    expect(result.ran).toBe(true);
    expect(result.scrape).toMatchObject({
      ok: true,
      summary: { inserted: 3 },
    });
    expect(result.cleanup).toMatchObject({ ok: true, summary: { deleted: 2 } });
    expect(result.score).toMatchObject({ ok: true, summary: { scored: 3 } });
    expect(result.draft).toMatchObject({
      ok: true,
      summary: [{ newsletter: 'ai', status: 'drafted' }],
    });
    expect(logError).not.toHaveBeenCalled();
  });

  it('still runs cleanup and score when scrape fails', async () => {
    scrape.mockImplementation(() => {
      calls.push('scrape');
      return Promise.reject(new Error('database down'));
    });

    const result = await service.prepare();

    expect(calls).toEqual(['scrape', 'cleanup', 'score', 'draft']);
    expect(result.scrape).toMatchObject({ ok: false, error: 'database down' });
    expect(result.cleanup?.ok).toBe(true);
    expect(result.score?.ok).toBe(true);
    expect(logError).toHaveBeenCalledWith('Scrape step failed: database down');
  });

  it('still runs draft when score fails', async () => {
    scoreUnscoredArticles.mockImplementation(() => {
      calls.push('score');
      return Promise.reject(new Error('jev down'));
    });

    const result = await service.prepare();

    expect(calls).toEqual(['scrape', 'cleanup', 'score', 'draft']);
    expect(result.score).toMatchObject({ ok: false, error: 'jev down' });
    expect(result.draft?.ok).toBe(true);
  });

  it('skips a run while the previous one is still in progress', async () => {
    let finishScrape!: () => void;
    scrape.mockImplementation(
      () => new Promise((resolve) => (finishScrape = () => resolve({}))),
    );

    const first = service.prepare();
    expect(await service.prepare()).toEqual({ ran: false });
    finishScrape();
    expect((await first).ran).toBe(true);
  });

  it('prepare() re-drafts existing issues', async () => {
    await service.prepare();

    expect(draftIssues).toHaveBeenCalledWith(expect.any(Date), {
      onlyMissing: false,
    });
  });

  it('prepareMissingDrafts() runs all four steps and drafts only missing issues', async () => {
    const result = await service.prepareMissingDrafts();

    expect(calls).toEqual(['scrape', 'cleanup', 'score', 'draft']);
    expect(result.ran).toBe(true);
    expect(draftIssues).toHaveBeenCalledWith(expect.any(Date), {
      onlyMissing: true,
    });
  });

  it('prepareMissingDrafts() joins a run that is already in flight', async () => {
    let finishScrape!: () => void;
    scrape.mockImplementation(
      () => new Promise((resolve) => (finishScrape = () => resolve({}))),
    );

    const first = service.prepare();
    const joined = service.prepareMissingDrafts();
    finishScrape();

    const [firstResult, joinedResult] = await Promise.all([first, joined]);
    expect(joinedResult).toBe(firstResult);
    expect(joinedResult.ran).toBe(true);
    expect(scrape).toHaveBeenCalledTimes(1);
    expect(draftIssues).toHaveBeenCalledTimes(1);
  });

  it('shares one run between concurrent prepareMissingDrafts() calls', async () => {
    const [a, b] = await Promise.all([
      service.prepareMissingDrafts(),
      service.prepareMissingDrafts(),
    ]);

    expect(a).toBe(b);
    expect(scrape).toHaveBeenCalledTimes(1);
  });

  it('starts a new run once the previous one has finished', async () => {
    await service.prepareMissingDrafts();
    await service.prepareMissingDrafts();

    expect(scrape).toHaveBeenCalledTimes(2);
  });
});
