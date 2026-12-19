/**
 * Runs a daily job, or one sub-pipeline of the Prepare job, by hand.
 *
 * Usage (from packages/api):
 *   npm run pipeline:prepare                 the whole Prepare job:
 *                                            scrape → cleanup → score → draft
 *   npm run pipeline:scrape                  Prepare step 1: fetch the feeds
 *                                            and store new articles
 *   npm run pipeline:cleanup                 Prepare step 2: delete articles
 *                                            scraped more than 30 days ago
 *   npm run pipeline:score [-- --limit N]    Prepare step 3: score unscored
 *                                            articles with Jev
 *                                            (--limit scores only the N newest)
 *   npm run pipeline:draft                   Prepare step 4: draft today's issue
 *                                            per newsletter
 *   npm run pipeline:send -- --dry-run       print each newsletter's ranked top
 *                                            10 without sending anything
 *   npm run pipeline:send                    SENDS REAL EMAILS to subscribers
 *
 * Each step boots the Nest application context (so it needs the same env as
 * the API, including the database), calls the same service method the cron
 * job calls, prints the summary as JSON and exits.
 *
 * Inside the production image there is no ts-node; run the compiled script:
 *   node dist/scripts/pipeline.js <step>
 */
import { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NewsletterEnum } from '@readfyi/shared';
import { AppModule } from '../app.module';
import {
  ARTICLES_PER_ISSUE,
  NewsletterSenderService,
} from '../newsletters/newsletter-sender.service';
import { ArticleScoringService } from '../sources/article-scoring.service';
import { ArticleScraperService } from '../sources/article-scraper.service';
import { ArticlesService } from '../sources/articles.service';
import { PreparePipelineService } from '../pipeline/prepare-pipeline.service';
import { IssuesService } from '../issues/issues.service';

const USAGE =
  'Usage: pipeline <prepare | scrape | cleanup | score [--limit N] | draft | send [--dry-run]>';

type Command =
  | { step: 'prepare' }
  | { step: 'scrape' }
  | { step: 'cleanup' }
  | { step: 'score'; limit?: number }
  | { step: 'draft' }
  | { step: 'send'; dryRun: boolean };

/** Returns undefined when the arguments are not valid. */
function parseArgs(argv: string[]): Command | undefined {
  const [step, ...flags] = argv;
  if (
    step === 'prepare' ||
    step === 'scrape' ||
    step === 'cleanup' ||
    step === 'draft'
  ) {
    return flags.length === 0 ? { step } : undefined;
  }
  if (step === 'score') {
    if (flags.length === 0) return { step };
    const limit = Number(flags[1]);
    return flags.length === 2 &&
      flags[0] === '--limit' &&
      Number.isInteger(limit) &&
      limit > 0
      ? { step, limit }
      : undefined;
  }
  if (step === 'send') {
    if (flags.length === 0) return { step, dryRun: false };
    return flags.length === 1 && flags[0] === '--dry-run'
      ? { step, dryRun: true }
      : undefined;
  }
  return undefined;
}

/** Prints what the sender would pick for each newsletter. Sends nothing. */
async function previewSend(app: INestApplicationContext) {
  const articles = app.get(ArticlesService);
  const preview: Record<string, unknown[]> = {};
  for (const newsletter of Object.values(NewsletterEnum)) {
    const top = await articles.findTopForNewsletter(
      newsletter,
      ARTICLES_PER_ISSUE,
    );
    preview[newsletter] = top.map((a) => ({
      rank: Number(a.rank.toFixed(2)),
      relevance: Number(a.relevance.toFixed(2)),
      value: Number(a.value.toFixed(2)),
      ageHours: Number((a.ageMinutes / 60).toFixed(1)),
      source: a.source,
      title: a.title,
      url: a.url,
    }));
  }
  return preview;
}

async function run(app: INestApplicationContext, command: Command) {
  switch (command.step) {
    case 'prepare':
      return app.get(PreparePipelineService).prepare();
    case 'scrape':
      return app.get(ArticleScraperService).scrape();
    case 'cleanup':
      return {
        deleted: await app.get(ArticlesService).deleteExpiredArticles(),
      };
    case 'score':
      return app
        .get(ArticleScoringService)
        .scoreUnscoredArticles({ limit: command.limit });
    case 'draft':
      return app.get(IssuesService).draftIssues();
    case 'send':
      if (command.dryRun) return previewSend(app);
      console.error(
        'WARNING: sending the real newsletters to all active subscribers.',
      );
      return app.get(NewsletterSenderService).sendNewsletters();
  }
}

async function main(argv: string[]): Promise<number> {
  const command = parseArgs(argv);
  if (!command) {
    console.error(USAGE);
    return 2;
  }

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['log', 'warn', 'error'],
  });
  try {
    console.log(JSON.stringify(await run(app, command), null, 2));
    return 0;
  } finally {
    await app.close();
  }
}

// rss-parser can leave sockets open, which would keep the process alive, so
// exit explicitly.
main(process.argv.slice(2))
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
