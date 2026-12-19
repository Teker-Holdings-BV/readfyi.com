import { Logger } from '@nestjs/common';
import { ArticleScoringService } from './article-scoring.service';
import { ArticleScraperService } from './article-scraper.service';
import { ArticlesService } from './articles.service';
import { PreparePipelineService } from './prepare-pipeline.service';

describe('PreparePipelineService', () => {
  let calls: string[];
  let scrape: jest.Mock;
  let deleteExpiredArticles: jest.Mock;
  let scoreUnscoredArticles: jest.Mock;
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

    service = new PreparePipelineService(
      { scrape } as unknown as ArticleScraperService,
      { deleteExpiredArticles } as unknown as ArticlesService,
      { scoreUnscoredArticles } as unknown as ArticleScoringService,
    );
  });

  afterEach(() => jest.restoreAllMocks());

  it('runs scrape, then cleanup, then score', async () => {
    const result = await service.prepare();

    expect(calls).toEqual(['scrape', 'cleanup', 'score']);
    expect(result.ran).toBe(true);
    expect(result.scrape).toMatchObject({
      ok: true,
      summary: { inserted: 3 },
    });
    expect(result.cleanup).toMatchObject({ ok: true, summary: { deleted: 2 } });
    expect(result.score).toMatchObject({ ok: true, summary: { scored: 3 } });
    expect(logError).not.toHaveBeenCalled();
  });

  it('still runs cleanup and score when scrape fails', async () => {
    scrape.mockImplementation(() => {
      calls.push('scrape');
      return Promise.reject(new Error('database down'));
    });

    const result = await service.prepare();

    expect(calls).toEqual(['scrape', 'cleanup', 'score']);
    expect(result.scrape).toMatchObject({ ok: false, error: 'database down' });
    expect(result.cleanup?.ok).toBe(true);
    expect(result.score?.ok).toBe(true);
    expect(logError).toHaveBeenCalledWith('Scrape step failed: database down');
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
});
