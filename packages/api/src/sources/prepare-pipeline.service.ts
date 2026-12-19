import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PIPELINE_TIME_ZONE, PREPARE_CRON } from '../common/schedule';
import {
  ArticleScoringService,
  ScoringRunSummary,
} from './article-scoring.service';
import {
  ArticleScraperService,
  ScrapeRunSummary,
} from './article-scraper.service';
import { ArticlesService } from './articles.service';

/** Outcome of one sub-pipeline: its summary, or the error that stopped it. */
export type StepResult<T> =
  | { ok: true; durationMs: number; summary: T }
  | { ok: false; durationMs: number; error: string };

export interface PrepareRunSummary {
  /** False when a previous Prepare run was still in progress. */
  ran: boolean;
  scrape?: StepResult<ScrapeRunSummary>;
  cleanup?: StepResult<{ deleted: number }>;
  score?: StepResult<ScoringRunSummary>;
}

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/**
 * The daily Prepare job: gets today's articles ready for the Send job.
 *
 * Runs three sub-pipelines in order, each starting when the previous one
 * finishes:
 *   1. Scrape   fetch the feeds and store new articles
 *   2. Cleanup  delete articles scraped more than 30 days ago
 *   3. Score    score unscored articles per newsletter with Jev
 *
 * The steps are independent: if one throws, the error is logged and the next
 * step still runs (e.g. scoring yesterday's leftovers when scraping failed).
 */
@Injectable()
export class PreparePipelineService {
  private readonly logger = new Logger(PreparePipelineService.name);
  private running = false;

  constructor(
    private readonly scraper: ArticleScraperService,
    private readonly articles: ArticlesService,
    private readonly scoring: ArticleScoringService,
  ) {}

  @Cron(PREPARE_CRON, { name: 'prepare', timeZone: PIPELINE_TIME_ZONE })
  async prepare(): Promise<PrepareRunSummary> {
    if (this.running) {
      this.logger.warn('Previous Prepare run is still in progress; skipping.');
      return { ran: false };
    }

    this.running = true;
    try {
      this.logger.log('Prepare started: scrape → cleanup → score.');
      const scrape = await this.runStep('Scrape', () => this.scraper.scrape());
      const cleanup = await this.runStep('Cleanup', async () => ({
        deleted: await this.articles.deleteExpiredArticles(),
      }));
      const score = await this.runStep('Score', () =>
        this.scoring.scoreUnscoredArticles(),
      );

      const steps: [string, StepResult<unknown>][] = [
        ['Scrape', scrape],
        ['Cleanup', cleanup],
        ['Score', score],
      ];
      const failed = steps
        .filter(([, result]) => !result.ok)
        .map(([name]) => name);
      const total = steps.reduce((sum, [, r]) => sum + r.durationMs, 0);
      this.logger.log(
        `Prepare finished in ${Math.round(total / 1000)}s` +
          (failed.length ? `; failed steps: ${failed.join(', ')}.` : '.'),
      );
      return { ran: true, scrape, cleanup, score };
    } finally {
      this.running = false;
    }
  }

  private async runStep<T>(
    name: string,
    step: () => Promise<T>,
  ): Promise<StepResult<T>> {
    const startedAt = Date.now();
    try {
      const summary = await step();
      return { ok: true, durationMs: Date.now() - startedAt, summary };
    } catch (error) {
      this.logger.error(`${name} step failed: ${errorMessage(error)}`);
      return {
        ok: false,
        durationMs: Date.now() - startedAt,
        error: errorMessage(error),
      };
    }
  }
}
