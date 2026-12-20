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
 *   npm run pipeline:send -- --dry-run       print today's drafted issues
 *                                            without sending anything
 *   npm run pipeline:send                    SENDS REAL EMAILS to subscribers
 *
 * Each step boots the Nest application context (so it needs the same env as
 * the API, including the database), calls the same service method the cron
 * job calls, prints the summary as JSON and exits.
 *
 * It never starts the startup catch-up (PIPELINE_CATCH_UP=false): a background
 * Prepare/Send would be cut off by the explicit exit below.
 *
 * Inside the production image there is no ts-node; run the compiled script:
 *   node dist/scripts/pipeline.js <step>
 */
import { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NewsletterEnum } from '@readfyi/shared';
import { AppModule } from '../app.module';
import { NewsletterSenderService } from '../newsletters/newsletter-sender.service';
import { ArticleScoringService } from '../sources/article-scoring.service';
import { ArticleScraperService } from '../sources/article-scraper.service';
import { ArticlesService } from '../sources/articles.service';
import { PreparePipelineService } from '../pipeline/prepare-pipeline.service';
import { issueDateFor } from '../issues/issue-content';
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

/** Prints today's drafted issue for each newsletter. Sends nothing. */
async function previewSend(app: INestApplicationContext) {
  const issues = app.get(IssuesService);
  const issueDate = issueDateFor(new Date());
  const preview: Record<string, unknown> = {};
  for (const newsletter of Object.values(NewsletterEnum)) {
    const issue = await issues.findForDay(newsletter, issueDate);
    preview[newsletter] = issue
      ? {
          issueDate,
          title: issue.title,
          sentAt: issue.sentAt,
          markdown: issue.markdown,
        }
      : 'no issue';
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

  // A manual run must never start a background catch-up that process.exit
  // would cut off mid-send.
  process.env.PIPELINE_CATCH_UP = 'false';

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
