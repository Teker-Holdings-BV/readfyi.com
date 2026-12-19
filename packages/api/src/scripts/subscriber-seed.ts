/**
 * Builds fake subscribers and subscriptions for a local database. Pure: the
 * same seed and "now" give the same rows, so the runner (seed-subscribers.ts)
 * is the only part that touches the database.
 *
 * The rows follow the app's real rules:
 * - Signups fall between the day the subscribers table was created and now,
 *   more of them recently (the list grows over time).
 * - timezone and language are set only for signups after they were tracked,
 *   and fbc / fbp only for signups after the Meta IDs were tracked.
 * - verifiedAt, when set, is a little after signup and never in the future.
 *   Most signups confirm; some never do, and the newest may not have yet.
 * - Every subscriber has 1 to all newsletters. Some add one later.
 * - Only verified subscribers unsubscribe (the link is in the issues they
 *   get), after both their confirmation and the subscription itself.
 */
import { NewsletterEnum } from '@readfyi/shared';

/** Seeded addresses use these reserved domains (RFC 2606): never deliverable. */
export const SEED_EMAIL_DOMAINS = ['example.com', 'example.org', 'example.net'];

/** Migration 1771341191144 created the subscribers table. */
export const SIGNUPS_SINCE = new Date('2026-02-17T15:13:11Z');
/** Migration 1795809975000 added fbc / fbp. */
export const META_IDS_SINCE = new Date('2026-11-27T20:06:15Z');
/** Migration 1795881053000 added timezone / language. */
export const LOCALE_SINCE = new Date('2026-11-28T15:50:53Z');

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export interface SeedSubscriber {
  uuid: string;
  email: string;
  createdAt: Date;
  updatedAt: Date;
  verifiedAt: Date | null;
  timezone: string | null;
  language: string | null;
  fbc: string | null;
  fbp: string | null;
}

export interface SeedSubscription {
  uuid: string;
  subscriberUuid: string;
  newsletter: NewsletterEnum;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export interface SeedData {
  subscribers: SeedSubscriber[];
  subscriptions: SeedSubscription[];
}

/** Small seeded PRNG (mulberry32), so a seed always gives the same data. */
export const createRandom = (seed: number) => {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number) =>
    min + Math.floor(next() * (max - min + 1));
  const chance = (p: number) => next() < p;
  const pick = <T>(items: readonly T[]) => items[int(0, items.length - 1)];
  const weighted = <T>(items: readonly (readonly [T, number])[]): T => {
    const total = items.reduce((sum, [, w]) => sum + w, 0);
    let roll = next() * total;
    for (const [item, weight] of items) {
      roll -= weight;
      if (roll < 0) return item;
    }
    return items[items.length - 1][0];
  };
  const shuffle = <T>(items: readonly T[]) => {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = int(0, i);
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };
  /** A version 4 UUID drawn from this generator, so ids repeat per seed. */
  const uuid = () => {
    const hex = Array.from({ length: 32 }, () => int(0, 15).toString(16));
    hex[12] = '4';
    hex[16] = (8 + int(0, 3)).toString(16);
    const s = hex.join('');
    return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
  };
  return { next, int, chance, pick, weighted, shuffle, uuid };
};

type Random = ReturnType<typeof createRandom>;

/** Timezone with the languages its readers' browsers report, by weight. */
const LOCALES: readonly (readonly [
  readonly [string, readonly string[]],
  number,
])[] = [
  [['Europe/Amsterdam', ['nl-NL', 'en-US', 'en-GB']], 14],
  [['America/New_York', ['en-US']], 14],
  [['America/Los_Angeles', ['en-US', 'es-US']], 9],
  [['America/Chicago', ['en-US']], 6],
  [['Europe/London', ['en-GB']], 10],
  [['Europe/Berlin', ['de-DE', 'en-US']], 8],
  [['Europe/Istanbul', ['tr-TR', 'en-US']], 6],
  [['Europe/Paris', ['fr-FR', 'en-US']], 5],
  [['Europe/Madrid', ['es-ES']], 3],
  [['America/Toronto', ['en-CA', 'fr-CA']], 4],
  [['America/Sao_Paulo', ['pt-BR']], 3],
  [['Asia/Kolkata', ['en-IN', 'en-US']], 6],
  [['Asia/Singapore', ['en-SG', 'en-US']], 3],
  [['Asia/Tokyo', ['ja-JP']], 2],
  [['Australia/Sydney', ['en-AU']], 4],
  [['Africa/Lagos', ['en-NG', 'en-US']], 2],
  [['Asia/Dubai', ['en-US', 'ar-AE']], 1],
];

/** How many newsletters a subscriber starts with, by weight. */
const NEWSLETTER_COUNT_WEIGHTS = [
  [1, 50],
  [2, 30],
  [3, 20],
] as const;

/** Some audiences are bigger than others. */
const NEWSLETTER_WEIGHTS = [
  [NewsletterEnum.AI, 45],
  [NewsletterEnum.Founder, 30],
  [NewsletterEnum.Marketer, 25],
] as const;

const FIRST_NAMES = [
  'emma',
  'liam',
  'olivia',
  'noah',
  'sophie',
  'lucas',
  'mila',
  'daan',
  'sarah',
  'james',
  'anna',
  'mehmet',
  'elif',
  'ayse',
  'can',
  'jan',
  'lisa',
  'max',
  'julia',
  'david',
  'maria',
  'carlos',
  'priya',
  'arjun',
  'yuki',
  'chen',
  'fatima',
  'omar',
  'grace',
  'ethan',
  'chloe',
  'leo',
  'nina',
  'tom',
  'eva',
  'ben',
  'zoe',
  'sam',
  'lena',
  'felix',
];
const LAST_NAMES = [
  'devries',
  'jansen',
  'smith',
  'johnson',
  'brown',
  'muller',
  'schmidt',
  'yilmaz',
  'kaya',
  'demir',
  'martin',
  'bernard',
  'garcia',
  'lopez',
  'silva',
  'santos',
  'patel',
  'sharma',
  'tanaka',
  'wang',
  'li',
  'kim',
  'nguyen',
  'wilson',
  'taylor',
  'evans',
  'bakker',
  'visser',
  'meyer',
  'rossi',
];

/** Picks a unique, realistic-looking address on a reserved domain. */
const makeEmail = (random: Random, used: Set<string>): string => {
  for (;;) {
    const first = random.pick(FIRST_NAMES);
    const last = random.pick(LAST_NAMES);
    const local = random.weighted([
      [`${first}.${last}`, 5],
      [`${first}${last}`, 2],
      [`${first[0]}${last}`, 2],
      [`${first}.${last}${random.int(1, 99)}`, 3],
      [`${first}${random.int(1970, 2006)}`, 2],
    ] as const);
    const email = `${local}@${random.pick(SEED_EMAIL_DOMAINS)}`;
    if (!used.has(email)) {
      used.add(email);
      return email;
    }
  }
};

/** A signup time between `from` and `to`, more of them near `to`. */
const signupTime = (random: Random, from: Date, to: Date): Date => {
  // sqrt skews toward 1: the list grows, so recent days get more signups.
  const share = Math.sqrt(random.next());
  return new Date(from.getTime() + share * (to.getTime() - from.getTime()));
};

/** Confirmation time, or null when the signup never confirmed (yet). */
const verificationTime = (
  random: Random,
  createdAt: Date,
  now: Date,
): Date | null => {
  // About a fifth never click the confirmation link.
  if (random.chance(0.2)) return null;
  const delay = random.weighted([
    [random.int(1, 15) * MINUTE, 60], // straight from the inbox
    [random.int(15, 180) * MINUTE, 25],
    [random.int(3, 48) * HOUR, 15], // found it later, or in spam
  ] as const);
  const verifiedAt = new Date(createdAt.getTime() + delay);
  // The newest signups may simply not have confirmed yet.
  return verifiedAt <= now ? verifiedAt : null;
};

/** Meta cookie values in the pixel's format: fb.1.<ms>.<id>. */
const metaIds = (random: Random, createdAt: Date) => {
  const fromAd = random.chance(0.25);
  const hasPixel = fromAd || random.chance(0.7);
  // The _fbp cookie was set on an earlier visit, up to a few weeks back.
  const firstVisit = createdAt.getTime() - random.int(0, 21) * DAY;
  const fbp = hasPixel
    ? `fb.1.${firstVisit}.${random.int(1_000_000_000, 2_147_483_647)}`
    : null;
  const clickId = Array.from({ length: 40 }, () =>
    random.pick(
      'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-'.split(
        '',
      ),
    ),
  ).join('');
  const fbc = fromAd
    ? `fb.1.${createdAt.getTime() - random.int(5, 120) * 1000}.IwAR${clickId}`
    : null;
  return { fbc, fbp };
};

const maxDate = (...dates: (Date | null)[]) =>
  new Date(Math.max(...dates.filter((d): d is Date => d !== null).map(Number)));

/** A time between `from` and `now`, or null when nothing fits. */
const timeBetween = (random: Random, from: Date, now: Date): Date | null => {
  const span = now.getTime() - from.getTime();
  if (span < HOUR) return null;
  return new Date(from.getTime() + HOUR + random.next() * (span - HOUR));
};

export const buildSeedData = (options: {
  count: number;
  seed: number;
  now: Date;
}): SeedData => {
  const { count, seed, now } = options;
  const random = createRandom(seed);
  const usedEmails = new Set<string>();
  const subscribers: SeedSubscriber[] = [];
  const subscriptions: SeedSubscription[] = [];
  const allNewsletters = Object.values(NewsletterEnum);

  for (let i = 0; i < count; i++) {
    const createdAt = signupTime(random, SIGNUPS_SINCE, now);
    const verifiedAt = verificationTime(random, createdAt, now);

    let timezone: string | null = null;
    let language: string | null = null;
    if (createdAt >= LOCALE_SINCE) {
      const [zone, languages] = random.weighted(LOCALES);
      timezone = zone;
      language = random.pick(languages);
    }

    const { fbc, fbp } =
      createdAt >= META_IDS_SINCE
        ? metaIds(random, createdAt)
        : { fbc: null, fbp: null };

    const subscriber: SeedSubscriber = {
      uuid: random.uuid(),
      email: makeEmail(random, usedEmails),
      createdAt,
      updatedAt: verifiedAt ?? createdAt,
      verifiedAt,
      timezone,
      language,
      fbc,
      fbp,
    };
    subscribers.push(subscriber);

    // The newsletters picked on the signup form, weighted by audience size.
    const startCount = random.weighted(NEWSLETTER_COUNT_WEIGHTS);
    const picked: NewsletterEnum[] = [];
    while (picked.length < startCount) {
      const newsletter = random.weighted(NEWSLETTER_WEIGHTS);
      if (!picked.includes(newsletter)) picked.push(newsletter);
    }
    const rows = picked.map((newsletter) => ({ newsletter, createdAt }));

    // Verified readers sometimes add a newsletter later on the manage page.
    if (verifiedAt && random.chance(0.15)) {
      const missing = random.shuffle(
        allNewsletters.filter((n) => !picked.includes(n)),
      );
      const addedAt = timeBetween(random, verifiedAt, now);
      if (missing.length > 0 && addedAt) {
        rows.push({ newsletter: missing[0], createdAt: addedAt });
      }
    }

    for (const row of rows) {
      // Only readers who get issues unsubscribe, after they started getting
      // them. Each newsletter is a separate choice, so some leave them all.
      const unsubscribedAt =
        verifiedAt && random.chance(0.12)
          ? timeBetween(random, maxDate(verifiedAt, row.createdAt), now)
          : null;
      subscriptions.push({
        uuid: random.uuid(),
        subscriberUuid: subscriber.uuid,
        newsletter: row.newsletter,
        createdAt: row.createdAt,
        updatedAt: unsubscribedAt ?? row.createdAt,
        deletedAt: unsubscribedAt,
      });
    }
  }

  return { subscribers, subscriptions };
};
