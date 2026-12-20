/**
 * Measures the peak heap of the real Scrape step against a LOCAL database.
 *
 * Usage (from packages/api, with the local database running and migrated):
 *   NODE_ENV=development npm run scrape:heap
 *
 * The local .env sets NODE_ENV=production, so the shell must override it:
 * dotenv does not replace variables that are already set.
 *
 * It builds the app, then runs the compiled script with the same heap cap as
 * the production container (512 MB container, about 259 MB heap), so the
 * garbage collector behaves as it does there. Compiled JS is used on purpose:
 * ts-node would load the TypeScript compiler into the same heap.
 *
 * It fetches the real feed list over the network and writes the articles to
 * the local database. It runs Scrape only (no Score, Draft or Send), so it
 * calls no paid API and sends no email. It prints the baseline and peak heap
 * as JSON and exits 1 when the peak heapUsed is above 200 MB.
 *
 * It refuses to run when NODE_ENV is production, or against a database that is
 * not local.
 */
import { config } from 'dotenv';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { ArticleScraperService } from '../sources/article-scraper.service';

config();

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1', 'db'];
const LIMIT_MB = 200;
const SAMPLE_INTERVAL_MS = 100;
const MB = 1024 * 1024;

const toMB = (bytes: number) => Math.round((bytes / MB) * 10) / 10;

/** The database host the app would connect to, as app.module resolves it. */
function databaseHost(): string | undefined {
  const url = process.env.DATABASE_URL;
  if (url) {
    try {
      return new URL(url).hostname.replace(/^\[|\]$/g, '');
    } catch {
      return undefined;
    }
  }
  return process.env.POSTGRES_HOST;
}

/** True when NODE_ENV says production, however it is written. */
const isProduction = () =>
  process.env.NODE_ENV?.trim().toLowerCase() === 'production';

async function main(): Promise<number> {
  // Checked first, before anything else runs.
  if (isProduction()) {
    console.error(
      'Refusing to run: NODE_ENV is production. Run: NODE_ENV=development npm run scrape:heap',
    );
    return 1;
  }

  const host = databaseHost();
  if (!host || !LOCAL_HOSTS.includes(host)) {
    console.error(
      `Refusing to run: the database host is "${host ?? 'unknown'}", not a local one (${LOCAL_HOSTS.join(', ')}).`,
    );
    return 1;
  }

  // The startup catch-up must never fire from this script.
  process.env.PIPELINE_CATCH_UP = 'false';

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['log', 'warn', 'error'],
  });

  const baseline = process.memoryUsage();
  let peakHeap = baseline.heapUsed;
  let peakRss = baseline.rss;
  const sample = () => {
    const { heapUsed, rss } = process.memoryUsage();
    peakHeap = Math.max(peakHeap, heapUsed);
    peakRss = Math.max(peakRss, rss);
  };
  const timer = setInterval(sample, SAMPLE_INTERVAL_MS);

  const startedAt = Date.now();
  try {
    sample();
    const summary = await app.get(ArticleScraperService).scrape();
    sample();
    clearInterval(timer);

    const peakHeapUsedMB = toMB(peakHeap);
    console.log(
      JSON.stringify(
        {
          baselineHeapUsedMB: toMB(baseline.heapUsed),
          peakHeapUsedMB,
          peakRssMB: toMB(peakRss),
          limitMB: LIMIT_MB,
          durationSeconds: Math.round((Date.now() - startedAt) / 100) / 10,
          summary,
        },
        null,
        2,
      ),
    );
    return peakHeapUsedMB > LIMIT_MB ? 1 : 0;
  } finally {
    clearInterval(timer);
    await app.close();
  }
}

// Runs only as the command itself, never when imported. Exits explicitly:
// rss-parser/fetch can leave sockets open that would keep the process alive.
if (require.main === module) {
  main()
    .then((code) => process.exit(code))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
