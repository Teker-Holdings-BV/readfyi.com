import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { mapWithConcurrency } from '../common/concurrency';
import { ArticlesEntity, contentCharsLength } from './articles.entity';
import { FeedItem, fetchFeed, isLinkWorking } from './feed-fetcher';
import { loadSourceCatalog } from './source-catalog';

export interface ScrapeRunSummary {
  /** Sources that are enabled and free to read. */
  sources: number;
  /** Feeds that could not be fetched, parsed or stored. */
  failedFeeds: number;
  /** Items in the feeds that loaded. All counts are summed per feed. */
  items: number;
  /** Items from the last 2 days or without a date, deduplicated by URL. */
  candidates: number;
  /** Candidates whose URL isn't stored yet. */
  newUrls: number;
  deadLinks: number;
  inserted: number;
}

/** Only items published in this window are saved. */
const MAX_ITEM_AGE_MS = 2 * 24 * 60 * 60 * 1000;
/** Feeds in memory at once: each one is fetched, stored and released. */
const FEED_CONCURRENCY = 3;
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
  ) {}

  /**
   * Reads the source CSV, fetches every enabled free source and stores new,
   * working-link articles from the last 2 days (plus undated ones).
   * The Scrape step of the Prepare pipeline (see PreparePipelineService).
   */
  async scrape(): Promise<ScrapeRunSummary> {
    const summary: ScrapeRunSummary = {
      sources: 0,
      failedFeeds: 0,
      items: 0,
      candidates: 0,
      newUrls: 0,
      deadLinks: 0,
      inserted: 0,
    };
    if (this.running) {
      this.logger.warn('Previous scrape run is still in progress; skipping.');
      return summary;
    }

    this.running = true;
    try {
      const startedAt = new Date();
      const cutoff = startedAt.getTime() - MAX_ITEM_AGE_MS;
      const sources = loadSourceCatalog().filter(
        (source) => source.enabled && source.paywall === 'none',
      );
      summary.sources = sources.length;

      // Each feed is fetched, stored and released on its own, so only
      // FEED_CONCURRENCY feeds' items are in memory at any time.
      await mapWithConcurrency(sources, FEED_CONCURRENCY, async (source) => {
        this.logger.log(`Scraping feed "${source.name}".`);
        let items: FeedItem[];
        try {
          items = await fetchFeed(source);
        } catch (error) {
          summary.failedFeeds++;
          this.logger.warn(
            `Feed "${source.name}" failed: ${errorMessage(error)}`,
          );
          return;
        }
        summary.items += items.length;

        try {
          const stored = await this.storeFeedItems(items, cutoff, startedAt);
          summary.candidates += stored.candidates;
          summary.newUrls += stored.newUrls;
          summary.deadLinks += stored.deadLinks;
          summary.inserted += stored.inserted;
          this.logger.log(
            `Feed "${source.name}" finished: ${items.length} items, ${stored.candidates} candidates, ${stored.inserted} inserted.`,
          );
        } catch (error) {
          summary.failedFeeds++;
          this.logger.error(
            `Feed "${source.name}" could not be stored: ${errorMessage(error)}`,
          );
        }
      });

      this.logger.log(
        `Scrape finished: ${summary.sources} sources (${summary.failedFeeds} failed), ${summary.items} items, ${summary.candidates} candidates, ${summary.newUrls} new, ${summary.deadLinks} dead links, ${summary.inserted} inserted.`,
      );
      return summary;
    } finally {
      this.running = false;
    }
  }

  /**
   * Stores one feed's new, working-link items. Duplicate URLs across feeds are
   * caught by the lookup here and by the unique url constraint (orIgnore).
   */
  private async storeFeedItems(
    items: readonly FeedItem[],
    cutoff: number,
    startedAt: Date,
  ) {
    const counts = { candidates: 0, newUrls: 0, deadLinks: 0, inserted: 0 };

    // Recent items, plus undated ones (saved only when their URL is new).
    const candidates = new Map<string, FeedItem>();
    for (const item of items) {
      if (item.publishedAt && item.publishedAt.getTime() < cutoff) continue;
      if (!candidates.has(item.url)) candidates.set(item.url, item);
    }
    counts.candidates = candidates.size;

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
    counts.newUrls = fresh.length;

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
        counts.deadLinks++;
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
            contentCharsLength: contentCharsLength(item.content),
            source: item.source,
            feedUrl: item.feedUrl,
            author: item.author ?? null,
            publishedAt: item.publishedAt ?? null,
            scrapedAt: startedAt,
          })),
        )
        .orIgnore()
        .execute();
      counts.inserted += result.identifiers.filter(Boolean).length;
    }
    return counts;
  }
}
