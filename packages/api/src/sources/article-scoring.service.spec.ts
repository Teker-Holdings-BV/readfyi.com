import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthenticationError } from '@typesafe-ai/sdk';
import { Repository } from 'typeorm';
import { ArticleScoresEntity } from './article-scores.entity';
import { ArticlesEntity } from './articles.entity';
import { ArticleScoringService } from './article-scoring.service';

const systemOne = jest.fn();

jest.mock('@typesafe-ai/sdk', () => ({
  ...jest.requireActual<typeof import('@typesafe-ai/sdk')>('@typesafe-ai/sdk'),
  TypeSafeClient: jest.fn().mockImplementation(() => ({ systemOne })),
}));

const uuids = (count: number) =>
  Array.from({ length: count }, (_, i) => `uuid-${i}`);

describe('ArticleScoringService', () => {
  let uuidRows: { uuid: string }[];
  let pageQueries: { uuids: string[]; selects: string[] }[];
  let limitCalls: number[];
  let service: ArticleScoringService;

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    systemOne.mockReset();
    uuidRows = [];
    pageQueries = [];
    limitCalls = [];

    // A chainable query builder: the first getRawMany returns the uuid list,
    // the next ones return the page rows for the uuids in the where clause.
    const createQueryBuilder = () => {
      const selects: string[] = [];
      let pageUuids: string[] | undefined;
      const query: Record<string, jest.Mock> = {
        leftJoin: jest.fn(() => query),
        select: jest.fn((expression: string) => {
          selects.push(expression);
          return query;
        }),
        addSelect: jest.fn((expression: string) => {
          selects.push(expression);
          return query;
        }),
        where: jest.fn((_clause: string, params: { uuids: string[] }) => {
          pageUuids = params.uuids;
          return query;
        }),
        groupBy: jest.fn(() => query),
        having: jest.fn(() => query),
        orderBy: jest.fn(() => query),
        addOrderBy: jest.fn(() => query),
        limit: jest.fn((limit: number) => {
          limitCalls.push(limit);
          return query;
        }),
        getRawMany: jest.fn(() => {
          if (!pageUuids) return Promise.resolve(uuidRows);
          pageQueries.push({ uuids: pageUuids, selects });
          return Promise.resolve(
            pageUuids.map((uuid) => ({
              uuid,
              url: `https://example.com/${uuid}`,
              title: `Title ${uuid}`,
              source: 'Example',
              content: null,
              scored: [],
            })),
          );
        }),
      };
      return query;
    };

    service = new ArticleScoringService(
      {
        get: jest.fn().mockReturnValue('jev-key'),
      } as unknown as ConfigService,
      { createQueryBuilder } as unknown as Repository<ArticlesEntity>,
      {} as unknown as Repository<ArticleScoresEntity>,
    );
  });

  afterEach(() => jest.restoreAllMocks());

  it('loads 120 unscored articles in pages of 50, 50 and 20', async () => {
    uuidRows = uuids(120).map((uuid) => ({ uuid }));
    systemOne.mockRejectedValue(new Error('jev down'));

    await service.scoreUnscoredArticles();

    expect(pageQueries.map((page) => page.uuids.length)).toEqual([50, 50, 20]);
    expect(pageQueries[0].uuids).toEqual(uuids(50));
    for (const page of pageQueries) {
      expect(page.selects).toContain('LEFT(article.content, 4001)');
      expect(page.selects).not.toContain('article.content');
    }
  });

  it('tries each article exactly once when every request fails', async () => {
    uuidRows = uuids(120).map((uuid) => ({ uuid }));
    systemOne.mockRejectedValue(new Error('jev down'));

    const summary = await service.scoreUnscoredArticles();

    expect(systemOne).toHaveBeenCalledTimes(120);
    expect(summary).toEqual({
      articles: 120,
      scored: 0,
      scores: 0,
      failed: 120,
      stopped: false,
    });
  });

  it('passes the limit to the uuid query', async () => {
    uuidRows = uuids(10).map((uuid) => ({ uuid }));
    systemOne.mockRejectedValue(new Error('jev down'));

    await service.scoreUnscoredArticles({ limit: 10 });

    expect(limitCalls).toEqual([10]);
  });

  it('stops without querying another page after an authentication error', async () => {
    uuidRows = uuids(120).map((uuid) => ({ uuid }));
    systemOne.mockRejectedValue(
      new AuthenticationError(401, 'bad key', new Headers()),
    );

    const summary = await service.scoreUnscoredArticles();

    expect(summary.stopped).toBe(true);
    expect(pageQueries).toHaveLength(1);
    expect(systemOne.mock.calls.length).toBeLessThanOrEqual(5);
  });
});
