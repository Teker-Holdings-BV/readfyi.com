import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { NewsletterEnum } from '@readfyi/shared';
import { Repository } from 'typeorm';
import { CLEANUP_CRON, PIPELINE_TIME_ZONE } from '../common/schedule';
import {
  CANDIDATE_MAX_AGE_MINUTES,
  RankCandidate,
  rankArticles,
  RankedArticle,
} from './article-ranking';
import { ArticleScoresEntity } from './article-scores.entity';
import { ArticlesEntity } from './articles.entity';

/** Articles are deleted this many days after they were scraped. */
const RETENTION_DAYS = 30;

interface CandidateRow {
  uuid: string;
  url: string;
  title: string;
  source: string;
  relevance: number;
  publishedAt: Date | null;
  scrapedAt: Date;
}

@Injectable()
export class ArticlesService {
  private readonly logger = new Logger(ArticlesService.name);

  constructor(
    @InjectRepository(ArticlesEntity)
    private readonly articles: Repository<ArticlesEntity>,
    @InjectRepository(ArticleScoresEntity)
    private readonly scores: Repository<ArticleScoresEntity>,
  ) {}

  /**
   * The `count` best scored articles for a newsletter: scored for it and at
   * most 48 hours old, ranked by relevance with recency decay. Returns fewer
   * (or none) when there aren't enough. Never falls back to unscored or
   * random articles.
   */
  async findTopForNewsletter(
    newsletter: NewsletterEnum,
    count: number,
    now = new Date(),
  ): Promise<RankedArticle[]> {
    const cutoff = new Date(now.getTime() - CANDIDATE_MAX_AGE_MINUTES * 60_000);
    const rows = await this.scores
      .createQueryBuilder('score')
      .innerJoin('score.article', 'article')
      .select('article.uuid', 'uuid')
      .addSelect('article.url', 'url')
      .addSelect('article.title', 'title')
      .addSelect('article.source', 'source')
      .addSelect('score.relevance', 'relevance')
      .addSelect('article.publishedAt', 'publishedAt')
      .addSelect('article.scrapedAt', 'scrapedAt')
      .where('score.newsletter = :newsletter', { newsletter })
      .andWhere('COALESCE(article.publishedAt, article.scrapedAt) >= :cutoff', {
        cutoff,
      })
      .getRawMany<CandidateRow>();

    const candidates: RankCandidate[] = rows.map((row) => ({
      ...row,
      relevance: Number(row.relevance),
    }));
    const top = rankArticles(candidates, now).slice(0, count);
    this.logger.log(
      `Found ${candidates.length} scored candidates for "${newsletter}"; returning ${top.length}.`,
    );
    return top;
  }

  /** Deletes articles scraped more than 30 days ago; their scores cascade. */
  @Cron(CLEANUP_CRON, {
    name: 'articles-cleanup',
    timeZone: PIPELINE_TIME_ZONE,
  })
  async deleteExpiredArticles(): Promise<number> {
    const cutoff = new Date(Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000);
    const result = await this.articles
      .createQueryBuilder()
      .delete()
      .from(ArticlesEntity)
      .where('"scrapedAt" < :cutoff', { cutoff })
      .execute();
    const deleted = result.affected ?? 0;
    this.logger.log(
      `Deleted ${deleted} articles scraped more than ${RETENTION_DAYS} days ago.`,
    );
    return deleted;
  }
}
