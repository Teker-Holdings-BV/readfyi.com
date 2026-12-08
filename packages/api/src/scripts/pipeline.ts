/**
 * Runs one step of the daily article pipeline by hand.
 *
 * Usage (from packages/api):
 *   npm run pipeline:scrape   fetch the feeds and store new articles
 *
 * Each step boots the Nest application context (so it needs the same env as
 * the API, including the database), calls the same service method the cron
 * job calls, prints the summary as JSON and exits.
 *
 * Inside the production image there is no ts-node; run the compiled script:
 *   node dist/scripts/pipeline.js <step>
 */
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { ArticleScraperService } from '../sources/article-scraper.service';

const USAGE = 'Usage: pipeline <scrape>';

async function main(argv: string[]): Promise<number> {
  const step = argv[0];
  if (step !== 'scrape') {
    console.error(USAGE);
    return 2;
  }

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['log', 'warn', 'error'],
  });
  try {
    const summary = await app.get(ArticleScraperService).scrape();
    console.log(JSON.stringify(summary, null, 2));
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
