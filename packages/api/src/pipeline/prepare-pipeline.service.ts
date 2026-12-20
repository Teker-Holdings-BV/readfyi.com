import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PIPELINE_TIME_ZONE, PREPARE_CRON } from '../common/schedule';
import { DraftIssueSummary, IssuesService } from '../issues/issues.service';
import {
  ArticleScoringService,
  ScoringRunSummary,
} from '../sources/article-scoring.service';
import {
  ArticleScraperService,
  ScrapeRunSummary,
} from '../sources/article-scraper.service';
import { ArticlesService } from '../sources/articles.service';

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
  draft?: StepResult<DraftIssueSummary[]>;
}

export interface PrepareOptions {
  /** Draft only newsletters without an issue today; keep existing drafts. */
  onlyMissingDrafts?: boolean;
}

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/**
 * The daily Prepare job: gets today's articles ready for the Send job.
 *
 * Runs four sub-pipelines in order, each starting when the previous one
 * finishes:
 *   1. Scrape   fetch the feeds and store new articles
 *   2. Cleanup  delete articles scraped more than 30 days ago
 *   3. Score    score unscored articles per newsletter with Jev
 *   4. Draft    write today's issue per newsletter (top articles as markdown)
 *               to `issues`; the Send job emails it
 *
 * The steps are independent: if one throws, the error is logged and the next
 * step still runs (e.g. scoring yesterday's leftovers when scraping failed).
 *
 * The 09:00 cron (`prepare`) re-drafts issues that are not sent yet. Send and
 * the startup catch-up use `prepareMissingDrafts` instead: it keeps existing
 * drafts, and joins a run that is already in flight rather than starting a
 * second one.
 */
@Injectable()
export class PreparePipelineService {
  private readonly logger = new Logger(PreparePipelineService.name);
  /** The run in progress, so callers can wait for it. */
  private inFlight: Promise<PrepareRunSummary> | null = null;

  constructor(
    private readonly scraper: ArticleScraperService,
    private readonly articles: ArticlesService,
    private readonly scoring: ArticleScoringService,
    private readonly issues: IssuesService,
  ) {}

  // The scheduler calls this with the cron library's arguments, so it takes
  // no parameters of its own; options go through prepareMissingDrafts.
  @Cron(PREPARE_CRON, { name: 'prepare', timeZone: PIPELINE_TIME_ZONE })
  prepare(): Promise<PrepareRunSummary> {
    if (this.inFlight) {
      this.logger.warn('Previous Prepare run is still in progress; skipping.');
      return Promise.resolve({ ran: false });
    }
    return this.start({ onlyMissingDrafts: false });
  }

  /**
   * Runs Prepare, drafting only the issues that don't exist yet. When a run is
   * already in flight, waits for that run and returns its result.
   */
  prepareMissingDrafts(): Promise<PrepareRunSummary> {
    if (this.inFlight) {
      this.logger.log('Prepare is already running; waiting for it to finish.');
      return this.inFlight;
    }
    return this.start({ onlyMissingDrafts: true });
  }

  private start(options: PrepareOptions): Promise<PrepareRunSummary> {
    // Set synchronously, so a second caller always sees this run.
    this.inFlight = this.run(options).finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  private async run(options: PrepareOptions): Promise<PrepareRunSummary> {
    this.logger.log(
      'Prepare started: scrape → cleanup → score → draft.' +
        (options.onlyMissingDrafts ? ' Drafting only missing issues.' : ''),
    );
    const scrape = await this.runStep('Scrape', () => this.scraper.scrape());
    const cleanup = await this.runStep('Cleanup', async () => ({
      deleted: await this.articles.deleteExpiredArticles(),
    }));
    const score = await this.runStep('Score', () =>
      this.scoring.scoreUnscoredArticles(),
    );
    const draft = await this.runStep('Draft', () =>
      this.issues.draftIssues(new Date(), {
        onlyMissing: options.onlyMissingDrafts === true,
      }),
    );

    const steps: [string, StepResult<unknown>][] = [
      ['Scrape', scrape],
      ['Cleanup', cleanup],
      ['Score', score],
      ['Draft', draft],
    ];
    const failed = steps
      .filter(([, result]) => !result.ok)
      .map(([name]) => name);
    const total = steps.reduce((sum, [, r]) => sum + r.durationMs, 0);
    this.logger.log(
      `Prepare finished in ${Math.round(total / 1000)}s` +
        (failed.length ? `; failed steps: ${failed.join(', ')}.` : '.'),
    );
    return { ran: true, scrape, cleanup, score, draft };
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
