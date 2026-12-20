import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { NewsletterEnum } from '@readfyi/shared';
import {
  AuthenticationError,
  PermissionDeniedError,
  TypeSafeClient,
} from '@typesafe-ai/sdk';
import { Repository } from 'typeorm';
import { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import { mapWithConcurrency } from '../common/concurrency';
import { ArticleScoresEntity } from './article-scores.entity';
import {
  buildScoringQuestions,
  buildScoringState,
  clickAppealQuestionId,
  JEV_MODEL,
  relevanceQuestionId,
  SCORING_CONTENT_MAX_CHARS,
  toClickAppeal,
  toRelevance,
  toValue,
  valueQuestionId,
} from './article-scoring';
import { ArticlesEntity } from './articles.entity';

export interface ScoringRunSummary {
  /** Articles missing a score for at least one newsletter. */
  articles: number;
  /** Articles that got at least one new score. */
  scored: number;
  /** New score rows. */
  scores: number;
  /** Articles whose request failed; they are retried on the next run. */
  failed: number;
  /** True when an authentication error stopped the run. */
  stopped: boolean;
}

export interface ScoreOptions {
  /** Score at most this many articles (newest first). */
  limit?: number;
}

const SCORE_CONCURRENCY = 5;
/** Articles whose content is loaded at once. */
const SCORE_PAGE_SIZE = 50;
const REQUEST_TIMEOUT_MS = 30_000;
// The SDK's retry policy backs off on 408, 429 and 5xx (incl. 529) and on
// connection errors and timeouts.
const MAX_RETRIES = 3;

interface UnscoredArticle {
  uuid: string;
  url: string;
  title: string;
  source: string;
  content: string;
  scored: NewsletterEnum[];
}

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

const chunk = <T>(items: readonly T[], size: number): T[][] => {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
};

@Injectable()
export class ArticleScoringService {
  private readonly logger = new Logger(ArticleScoringService.name);
  private running = false;

  constructor(
    private readonly config: ConfigService,
    @InjectRepository(ArticlesEntity)
    private readonly articles: Repository<ArticlesEntity>,
    @InjectRepository(ArticleScoresEntity)
    private readonly scores: Repository<ArticleScoresEntity>,
  ) {}

  /**
   * Scores every article that lacks a score for some newsletter: one Jev
   * request per article, with one Score question per missing newsletter.
   * Failed articles stay unscored and are retried on the next run.
   *
   * Memory stays bounded: the run first lists the uuids of the unscored
   * articles (a small, fixed list, so every article is tried at most once per
   * run and failing articles can't loop), then loads them SCORE_PAGE_SIZE at a
   * time with only the part of the content the scorer sends.
   * The Score step of the Prepare pipeline (see PreparePipelineService).
   */
  async scoreUnscoredArticles(
    options: ScoreOptions = {},
  ): Promise<ScoringRunSummary> {
    const summary: ScoringRunSummary = {
      articles: 0,
      scored: 0,
      scores: 0,
      failed: 0,
      stopped: false,
    };
    if (this.running) {
      this.logger.warn('Previous scoring run is still in progress; skipping.');
      return summary;
    }

    this.running = true;
    try {
      // The client constructor throws without a key, so check it first.
      const apiKey = this.config.get<string>('JEV_API_KEY');
      if (!apiKey) {
        this.logger.error('Scoring skipped: JEV_API_KEY is not set.');
        return summary;
      }
      const client = new TypeSafeClient({
        apiKey,
        defaultModel: JEV_MODEL,
        timeout: REQUEST_TIMEOUT_MS,
        retry: { maxRetries: MAX_RETRIES },
        logLevel: 'warn',
      });

      const active = Object.values(NewsletterEnum);
      const uuids = await this.findUnscoredUuids(active, options.limit);
      summary.articles = uuids.length;

      for (const pageUuids of chunk(uuids, SCORE_PAGE_SIZE)) {
        if (summary.stopped) break;
        const page = await this.findUnscoredPage(active, pageUuids);
        await mapWithConcurrency(page, SCORE_CONCURRENCY, async (article) => {
          if (summary.stopped) return;
          const missing = active.filter((n) => !article.scored.includes(n));
          try {
            const inserted = await this.scoreArticle(client, article, missing);
            if (inserted > 0) {
              summary.scored++;
              summary.scores += inserted;
            }
          } catch (error) {
            if (
              error instanceof AuthenticationError ||
              error instanceof PermissionDeniedError
            ) {
              if (!summary.stopped) {
                summary.stopped = true;
                this.logger.error(
                  `Scoring stopped: Jev rejected the API key (${error.message}).`,
                );
              }
              return;
            }
            summary.failed++;
            this.logger.warn(
              `Scoring failed for ${article.url}: ${errorMessage(error)}`,
            );
          }
        });
      }

      this.logger.log(
        `Scoring finished: ${summary.articles} articles, ${summary.scored} scored (${summary.scores} scores), ${summary.failed} failed${summary.stopped ? ', run stopped' : ''}.`,
      );
      return summary;
    } finally {
      this.running = false;
    }
  }

  /** Query for articles with fewer score rows than there are newsletters. */
  private unscoredQuery(active: NewsletterEnum[]) {
    return this.articles
      .createQueryBuilder('article')
      .leftJoin(
        ArticleScoresEntity,
        'score',
        'score.articleUuid = article.uuid AND score.newsletter IN (:...active)',
        { active },
      )
      .groupBy('article.uuid')
      .having('COUNT(score.uuid) < :total', { total: active.length })
      .orderBy('article.scrapedAt', 'DESC')
      .addOrderBy('article.uuid', 'DESC');
  }

  /** Uuids of the unscored articles, newest first (no content is loaded). */
  private async findUnscoredUuids(
    active: NewsletterEnum[],
    limit?: number,
  ): Promise<string[]> {
    const query = this.unscoredQuery(active).select('article.uuid', 'uuid');
    if (limit) query.limit(limit);
    const rows = await query.getRawMany<{ uuid: string }>();
    return rows.map((row) => row.uuid);
  }

  /**
   * One page of unscored articles. Only the first SCORING_CONTENT_MAX_CHARS + 1
   * characters of the content are selected: that is all the scorer sends (the
   * extra character tells it to add the ellipsis).
   */
  private async findUnscoredPage(
    active: NewsletterEnum[],
    uuids: string[],
  ): Promise<UnscoredArticle[]> {
    const rows = await this.unscoredQuery(active)
      .select('article.uuid', 'uuid')
      .addSelect('article.url', 'url')
      .addSelect('article.title', 'title')
      .addSelect('article.source', 'source')
      .addSelect(
        `LEFT(article.content, ${SCORING_CONTENT_MAX_CHARS + 1})`,
        'content',
      )
      .addSelect(
        'COALESCE(ARRAY_AGG(score.newsletter) FILTER (WHERE score.newsletter IS NOT NULL), ARRAY[]::varchar[])',
        'scored',
      )
      .where('article.uuid IN (:...uuids)', { uuids })
      .getRawMany<UnscoredArticle>();
    return rows.map((row) => ({ ...row, content: row.content ?? '' }));
  }

  /** Scores one article for the missing newsletters; returns the rows stored. */
  private async scoreArticle(
    client: TypeSafeClient,
    article: UnscoredArticle,
    missing: NewsletterEnum[],
  ): Promise<number> {
    const result = await client.systemOne({
      model: JEV_MODEL,
      state: buildScoringState(article),
      questions: buildScoringQuestions(missing),
    });

    const scoredAt = new Date();
    const rows: QueryDeepPartialEntity<ArticleScoresEntity>[] = [];
    const scoreAnswer = (id: string) => {
      const answer = result.answers[id] as
        | (typeof result.answers)[string]
        | undefined;
      return answer?.type === 'score' && Number.isFinite(answer.score)
        ? answer
        : undefined;
    };
    for (const newsletter of missing) {
      // A new row always has all three scores: store all or none, and a
      // missing one is retried on the next run.
      const relevance = scoreAnswer(relevanceQuestionId(newsletter));
      const value = scoreAnswer(valueQuestionId(newsletter));
      const clickAppeal = scoreAnswer(clickAppealQuestionId(newsletter));
      if (!relevance || !value || !clickAppeal) {
        this.logger.warn(
          `No valid "${newsletter}" relevance, value and click appeal returned for ${article.url}; leaving it unscored.`,
        );
        continue;
      }
      rows.push({
        articleUuid: article.uuid,
        newsletter,
        relevance: toRelevance(relevance.score),
        relevanceConfidence: relevance.confidence,
        relevanceProbabilities: { ...relevance.probabilities },
        value: toValue(value.score),
        valueConfidence: value.confidence,
        valueProbabilities: { ...value.probabilities },
        clickAppeal: toClickAppeal(clickAppeal.score),
        clickAppealConfidence: clickAppeal.confidence,
        clickAppealProbabilities: { ...clickAppeal.probabilities },
        model: result.model,
        scoredAt,
      });
    }
    if (rows.length === 0) return 0;

    const insert = await this.scores
      .createQueryBuilder()
      .insert()
      .into(ArticleScoresEntity)
      .values(rows)
      .orIgnore()
      .execute();
    return insert.identifiers.filter(Boolean).length;
  }
}
