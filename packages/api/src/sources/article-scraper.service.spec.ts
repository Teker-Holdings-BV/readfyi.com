import { Logger } from '@nestjs/common';
import { Repository } from 'typeorm';
import { ArticlesEntity } from './articles.entity';
import { ArticleScraperService } from './article-scraper.service';
import { FeedItem, fetchFeed, isLinkWorking } from './feed-fetcher';
import { loadSourceCatalog } from './source-catalog';

jest.mock('./feed-fetcher', () => ({
  fetchFeed: jest.fn(),
  isLinkWorking: jest.fn(),
}));
jest.mock('./source-catalog', () => ({ loadSourceCatalog: jest.fn() }));

const fetchFeedMock = fetchFeed as jest.Mock;
const isLinkWorkingMock = isLinkWorking as jest.Mock;
const loadSourceCatalogMock = loadSourceCatalog as jest.Mock;

const DAY_MS = 24 * 60 * 60 * 1000;

const catalogSource = (name: string) => ({
  name,
  feedUrl: `https://${name}.example/feed`,
  homepageUrl: `https://${name}.example`,
  paywall: 'none',
  cadence: 'daily',
  enabled: true,
});

const item = (
  source: string,
  slug: string,
  publishedAt: Date | undefined = new Date(),
): FeedItem => ({
  source,
  feedUrl: `https://${source}.example/feed`,
  title: `Title ${slug}`,
  url: `https://${source}.example/${slug}`,
  publishedAt,
  content: `Content ${slug}`,
});

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

describe('ArticleScraperService', () => {
  let knownUrls: string[];
  let insertedBatches: { url: string }[][];
  let failInsertFor: string | undefined;
  let service: ArticleScraperService;
  let logError: jest.SpyInstance;
  let logWarn: jest.SpyInstance;

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    logWarn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    logError = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);

    knownUrls = [];
    insertedBatches = [];
    failInsertFor = undefined;
    fetchFeedMock.mockReset();
    isLinkWorkingMock.mockReset().mockResolvedValue(true);
    loadSourceCatalogMock.mockReset();

    let lookedUp: string[] = [];
    const lookup: Record<string, jest.Mock> = {
      select: jest.fn().mockReturnThis(),
      where: jest.fn((_clause: string, params: { urls: string[] }) => {
        lookedUp = params.urls;
        return lookup;
      }),
      withDeleted: jest.fn().mockReturnThis(),
      getRawMany: jest.fn(() =>
        Promise.resolve(
          lookedUp
            .filter((url) => knownUrls.includes(url))
            .map((url) => ({ url })),
        ),
      ),
    };
    let pendingValues: { url: string }[] = [];
    const insert: Record<string, jest.Mock> = {
      insert: jest.fn().mockReturnThis(),
      into: jest.fn().mockReturnThis(),
      values: jest.fn((values: { url: string }[]) => {
        pendingValues = values;
        return insert;
      }),
      orIgnore: jest.fn().mockReturnThis(),
      execute: jest.fn(() => {
        if (failInsertFor && pendingValues[0].url.includes(failInsertFor)) {
          return Promise.reject(new Error('db down'));
        }
        insertedBatches.push(pendingValues);
        return Promise.resolve({
          identifiers: pendingValues.map(() => ({ uuid: 'x' })),
        });
      }),
    };
    const repository = {
      // A lookup passes an alias; an insert passes nothing.
      createQueryBuilder: jest.fn((alias?: string) =>
        alias ? lookup : insert,
      ),
    };

    service = new ArticleScraperService(
      repository as unknown as Repository<ArticlesEntity>,
    );
  });

  afterEach(() => jest.restoreAllMocks());

  const inserted = () => insertedBatches.flat().map((row) => row.url);

  it('fetches at most 3 feeds at a time', async () => {
    const sources = ['a', 'b', 'c', 'd', 'e'].map(catalogSource);
    loadSourceCatalogMock.mockReturnValue(sources);
    const pending = sources.map(() => deferred<FeedItem[]>());
    let inFlight = 0;
    let maxInFlight = 0;
    fetchFeedMock.mockImplementation((source: { name: string }) => {
      const index = sources.findIndex((s) => s.name === source.name);
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      return pending[index].promise.finally(() => inFlight--);
    });

    const run = service.scrape();
    await new Promise((resolve) => setImmediate(resolve));
    expect(fetchFeedMock).toHaveBeenCalledTimes(3);

    for (let i = 0; i < pending.length; i++) {
      pending[i].resolve([]);
      await new Promise((resolve) => setImmediate(resolve));
    }
    const summary = await run;

    expect(fetchFeedMock).toHaveBeenCalledTimes(5);
    expect(maxInFlight).toBe(3);
    expect(summary.sources).toBe(5);
  });

  it('stores a feed before a slower feed has loaded', async () => {
    loadSourceCatalogMock.mockReturnValue([
      catalogSource('fast'),
      catalogSource('slow'),
    ]);
    const slow = deferred<FeedItem[]>();
    fetchFeedMock.mockImplementation((source: { name: string }) =>
      source.name === 'fast'
        ? Promise.resolve([item('fast', 'one')])
        : slow.promise,
    );

    const run = service.scrape();
    await new Promise((resolve) => setImmediate(resolve));

    expect(inserted()).toEqual(['https://fast.example/one']);

    slow.resolve([item('slow', 'two')]);
    await run;
    expect(inserted()).toEqual([
      'https://fast.example/one',
      'https://slow.example/two',
    ]);
  });

  it('sums the summary per feed', async () => {
    loadSourceCatalogMock.mockReturnValue([
      catalogSource('a'),
      catalogSource('b'),
      catalogSource('broken'),
    ]);
    knownUrls = ['https://a.example/known'];
    isLinkWorkingMock.mockImplementation((url: string) =>
      Promise.resolve(!url.endsWith('/dead')),
    );
    fetchFeedMock.mockImplementation((source: { name: string }) => {
      if (source.name === 'broken') return Promise.reject(new Error('boom'));
      if (source.name === 'a') {
        return Promise.resolve([
          item('a', 'fresh'),
          item('a', 'fresh'), // duplicate URL in the same feed
          item('a', 'old', new Date(Date.now() - 3 * DAY_MS)),
          item('a', 'known'),
          item('a', 'undated', undefined),
        ]);
      }
      return Promise.resolve([item('b', 'ok'), item('b', 'dead')]);
    });

    const summary = await service.scrape();

    expect(summary).toEqual({
      sources: 3,
      failedFeeds: 1,
      items: 7,
      // a: fresh, known, undated; b: ok, dead
      candidates: 5,
      // a: fresh, undated; b: ok, dead
      newUrls: 4,
      deadLinks: 1,
      inserted: 3,
    });
    expect(inserted().sort()).toEqual([
      'https://a.example/fresh',
      'https://a.example/undated',
      'https://b.example/ok',
    ]);
    expect(logWarn).toHaveBeenCalledWith('Feed "broken" failed: boom');
  });

  it('counts a feed that cannot be stored as failed and keeps going', async () => {
    loadSourceCatalogMock.mockReturnValue([
      catalogSource('a'),
      catalogSource('b'),
    ]);
    fetchFeedMock.mockImplementation((source: { name: string }) =>
      Promise.resolve([item(source.name, 'x')]),
    );
    failInsertFor = 'a.example';

    const summary = await service.scrape();

    expect(summary.failedFeeds).toBe(1);
    expect(summary.inserted).toBe(1);
    expect(logError).toHaveBeenCalledWith(
      expect.stringContaining('could not be stored: db down'),
    );
  });
});
