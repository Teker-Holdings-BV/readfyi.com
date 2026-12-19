import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { mapWithConcurrency } from '../common/concurrency';
import { PIPELINE_TIME_ZONE, SCRAPE_CRON } from '../common/schedule';
import { ArticlesEntity } from './articles.entity';
import { ArticlesService } from './articles.service';
import { FeedItem, fetchFeed, isLinkWorking } from './feed-fetcher';
import { loadSourceCatalog } from './source-catalog';

export interface ScrapeRunSummary {
  /** Sources that are enabled and free to read. */
  sources: number;
  failedFeeds: number;
  /** Items in the feeds that loaded. */
  items: number;
  /** Items from the last 2 days or without a date, deduplicated by URL. */
  candidates: number;
  /** Candidates whose URL isn't stored yet. */
  newUrls: number;
  deadLinks: number;
  inserted: number;
  /** Articles deleted by the cleanup after scraping; null if it failed. */
  deleted: number | null;
}

/** Only items published in this window are saved. */
const MAX_ITEM_AGE_MS = 2 * 24 * 60 * 60 * 1000;
const FEED_CONCURRENCY = 20;
const LINK_CHECK_CONCURRENCY = 10;
const LOOKUP_CHUNK_SIZE = 500;
const INSERT_CHUNK_SIZE = 100;

const chunk = <T>(items: readonly T[], size: number): T[][] => {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
};

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

@Injectable()
export class ArticleScraperService {
  private readonly logger = new Logger(ArticleScraperService.name);
  private running = false;

  constructor(
    @InjectRepository(ArticlesEntity)
    private readonly articles: Repository<ArticlesEntity>,
    private readonly articlesService: ArticlesService,
  ) {}

  /**
   * Reads the source CSV, fetches every enabled free source and stores new,
   * working-link articles from the last 2 days (plus undated ones). When all
   * scraping is done, deletes articles scraped more than 30 days ago.
   */
  @Cron(SCRAPE_CRON, { name: 'articles-scrape', timeZone: PIPELINE_TIME_ZONE })
  async scrape(): Promise<ScrapeRunSummary> {
    const summary: ScrapeRunSummary = {
      sources: 0,
      failedFeeds: 0,
      items: 0,
      candidates: 0,
      newUrls: 0,
      deadLinks: 0,
      inserted: 0,
      deleted: null,
    };
    if (this.running) {
      this.logger.warn('Previous scrape run is still in progress; skipping.');
      return summary;
    }

    this.running = true;
    try {
      const startedAt = new Date();
      const sources = loadSourceCatalog().filter(
        (source) => source.enabled && source.paywall === 'none',
      );
      summary.sources = sources.length;

      const feeds = await mapWithConcurrency(
        sources,
        FEED_CONCURRENCY,
        fetchFeed,
      );
      const items: FeedItem[] = [];
      feeds.forEach((result, i) => {
        if (result.status === 'rejected') {
          summary.failedFeeds++;
          this.logger.warn(
            `Feed "${sources[i].name}" failed: ${errorMessage(result.reason)}`,
          );
          return;
        }
        items.push(...result.value);
      });
      summary.items = items.length;

      // Recent items, plus undated ones (saved only when their URL is new).
      const cutoff = startedAt.getTime() - MAX_ITEM_AGE_MS;
      const candidates = new Map<string, FeedItem>();
      for (const item of items) {
        if (item.publishedAt && item.publishedAt.getTime() < cutoff) continue;
        if (!candidates.has(item.url)) candidates.set(item.url, item);
      }
      summary.candidates = candidates.size;

      const known = new Set<string>();
      for (const urls of chunk([...candidates.keys()], LOOKUP_CHUNK_SIZE)) {
        const rows = await this.articles
          .createQueryBuilder('article')
          .select('article.url', 'url')
          .where('article.url IN (:...urls)', { urls })
          .withDeleted()
          .getRawMany<{ url: string }>();
        rows.forEach((row) => known.add(row.url));
      }
      const fresh = [...candidates.values()].filter(
        (item) => !known.has(item.url),
      );
      summary.newUrls = fresh.length;

      const checks = await mapWithConcurrency(
        fresh,
        LINK_CHECK_CONCURRENCY,
        (item) => isLinkWorking(item.url),
      );
      const working: FeedItem[] = [];
      checks.forEach((check, i) => {
        if (check.status === 'fulfilled' && check.value) {
          working.push(fresh[i]);
        } else {
          summary.deadLinks++;
          this.logger.warn(
            `Dropped broken link from "${fresh[i].source}": ${fresh[i].url}`,
          );
        }
      });

      for (const batch of chunk(working, INSERT_CHUNK_SIZE)) {
        const result = await this.articles
          .createQueryBuilder()
          .insert()
          .into(ArticlesEntity)
          .values(
            batch.map((item) => ({
              url: item.url,
              title: item.title,
              content: item.content,
              source: item.source,
              feedUrl: item.feedUrl,
              author: item.author ?? null,
              publishedAt: item.publishedAt ?? null,
              scrapedAt: startedAt,
            })),
          )
          .orIgnore()
          .execute();
        summary.inserted += result.identifiers.filter(Boolean).length;
      }

      // Cleanup runs only after all scraping is done. A failure here doesn't
      // undo the scrape; it is retried on the next run.
      try {
        summary.deleted = await this.articlesService.deleteExpiredArticles();
      } catch (error) {
        this.logger.error(`Cleanup failed: ${errorMessage(error)}`);
      }

      this.logger.log(
        `Scrape finished: ${summary.sources} sources (${summary.failedFeeds} failed), ${summary.items} items, ${summary.candidates} candidates, ${summary.newUrls} new, ${summary.deadLinks} dead links, ${summary.inserted} inserted, ${summary.deleted === null ? 'cleanup failed' : `${summary.deleted} expired deleted`}.`,
      );
      return summary;
    } finally {
      this.running = false;
    }
  }
}
