/**
 * Fills a LOCAL database with fake subscribers and their subscriptions.
 *
 * Never runs on its own: nothing imports it, and importing it does nothing.
 *
 * Usage (from packages/api, with the database running and migrated):
 *   npm run seed                                 1000 subscribers, seed 1
 *   npm run seed -- --count 250 --seed 7
 *
 * Every run first removes the rows of earlier runs (subscribers on the
 * reserved example.* domains, and their subscriptions by cascade), so it can
 * be run again. Real signups can't use those domains: they have no mail server.
 *
 * It refuses to run when NODE_ENV is production (from the shell or .env), and
 * against anything but a local database. Seeded subscribers
 * are verified, so the send pipeline would mail them: don't run
 * `pipeline:send` against a seeded database with real mail credentials.
 */
import { config } from 'dotenv';
import { DataSource } from 'typeorm';
import {
  buildSeedData,
  SEED_EMAIL_DOMAINS,
  SeedSubscriber,
  SeedSubscription,
} from './subscriber-seed';

config();

const USAGE = 'Usage: seed-subscribers [--count N] [--seed N]';
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1', 'db'];
const CHUNK = 500;

/** Returns undefined when the arguments are not valid. */
function parseArgs(
  argv: string[],
): { count: number; seed: number } | undefined {
  const options = { count: 1000, seed: 1 };
  for (let i = 0; i < argv.length; i += 2) {
    const [flag, raw] = [argv[i], argv[i + 1]];
    const value = Number(raw);
    if (!Number.isInteger(value) || value < 0) return undefined;
    if (flag === '--count') options.count = value;
    else if (flag === '--seed') options.seed = value;
    else return undefined;
  }
  return options;
}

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

async function insertChunks<T>(
  run: (sql: string, params: unknown[]) => Promise<unknown>,
  table: string,
  columns: (keyof T & string)[],
  rows: T[],
) {
  for (let start = 0; start < rows.length; start += CHUNK) {
    const chunk = rows.slice(start, start + CHUNK);
    const params: unknown[] = [];
    const values = chunk.map((row) => {
      const placeholders = columns.map((column) => {
        params.push(row[column]);
        return `$${params.length}`;
      });
      return `(${placeholders.join(', ')})`;
    });
    const names = columns.map((c) => `"${c}"`).join(', ');
    await run(
      `INSERT INTO "${table}" (${names}) VALUES ${values.join(', ')}`,
      params,
    );
  }
}

/** True when NODE_ENV says production, however it is written. */
const isProduction = () =>
  process.env.NODE_ENV?.trim().toLowerCase() === 'production';

async function main() {
  // Checked first, before anything else runs. No flag turns this off.
  if (isProduction()) {
    console.error('Refusing to seed: NODE_ENV is production.');
    process.exit(1);
  }

  const options = parseArgs(process.argv.slice(2));
  if (!options) {
    console.error(USAGE);
    process.exit(1);
  }

  const host = databaseHost();
  if (!host || !LOCAL_HOSTS.includes(host)) {
    console.error(
      `Refusing to seed: the database host is "${host ?? 'unknown'}", not a local one (${LOCAL_HOSTS.join(', ')}).`,
    );
    process.exit(1);
  }

  const { subscribers, subscriptions } = buildSeedData({
    ...options,
    now: new Date(),
  });

  const dataSource = new DataSource({
    type: 'postgres',
    url: process.env.DATABASE_URL || undefined,
    host: process.env.POSTGRES_HOST,
    port: Number(process.env.POSTGRES_PORT) || 5432,
    database: process.env.POSTGRES_DB,
    username: process.env.POSTGRES_USER,
    password: process.env.POSTGRES_PASSWORD,
  });
  await dataSource.initialize();

  try {
    const removed = await dataSource.transaction(async (manager) => {
      const run = (sql: string, params: unknown[]) =>
        manager.query(sql, params);

      // Subscriptions go with their subscriber (ON DELETE CASCADE).
      const [, removedCount] = (await run(
        `DELETE FROM "subscribers" WHERE ${SEED_EMAIL_DOMAINS.map(
          (_, i) => `"email" LIKE $${i + 1}`,
        ).join(' OR ')}`,
        SEED_EMAIL_DOMAINS.map((domain) => `%@${domain}`),
      )) as [unknown, number];

      await insertChunks<SeedSubscriber>(
        run,
        'subscribers',
        [
          'uuid',
          'email',
          'createdAt',
          'updatedAt',
          'verifiedAt',
          'timezone',
          'language',
          'fbc',
          'fbp',
        ],
        subscribers,
      );
      await insertChunks<SeedSubscription>(
        run,
        'subscriptions',
        [
          'uuid',
          'subscriberUuid',
          'newsletter',
          'createdAt',
          'updatedAt',
          'deletedAt',
        ],
        subscriptions,
      );
      return removedCount;
    });

    const verified = subscribers.filter((s) => s.verifiedAt).length;
    const active = subscriptions.filter((s) => !s.deletedAt).length;
    console.log(
      JSON.stringify(
        {
          removedFromEarlierRuns: removed,
          subscribers: subscribers.length,
          verified,
          unverified: subscribers.length - verified,
          subscriptions: subscriptions.length,
          activeSubscriptions: active,
          unsubscribed: subscriptions.length - active,
        },
        null,
        2,
      ),
    );
  } finally {
    await dataSource.destroy();
  }
}

// Seeds only when run as the command itself (npm run seed),
// never when imported by other code.
if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
