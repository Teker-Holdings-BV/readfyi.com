import { NewsletterEnum } from '@readfyi/shared';
import {
  buildSeedData,
  LOCALE_SINCE,
  META_IDS_SINCE,
  SEED_EMAIL_DOMAINS,
  SIGNUPS_SINCE,
} from './subscriber-seed';

const now = new Date('2026-12-19T12:00:00Z');
const data = buildSeedData({ count: 1000, seed: 1, now });
const allNewsletters = Object.values(NewsletterEnum);

const subscriptionsOf = (uuid: string) =>
  data.subscriptions.filter((s) => s.subscriberUuid === uuid);

describe('buildSeedData', () => {
  it('builds the same rows for the same seed', () => {
    expect(buildSeedData({ count: 1000, seed: 1, now })).toEqual(data);
    expect(buildSeedData({ count: 1000, seed: 2, now })).not.toEqual(data);
  });

  it('builds unique subscribers on reserved domains', () => {
    expect(data.subscribers).toHaveLength(1000);
    const emails = data.subscribers.map((s) => s.email);
    expect(new Set(emails).size).toBe(emails.length);
    for (const email of emails) {
      expect(SEED_EMAIL_DOMAINS).toContain(email.split('@')[1]);
    }
    const uuids = [...data.subscribers, ...data.subscriptions].map(
      (r) => r.uuid,
    );
    expect(new Set(uuids).size).toBe(uuids.length);
    for (const uuid of uuids) {
      expect(uuid).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
    }
  });

  it('signs up within the app lifetime and verifies after signup', () => {
    for (const s of data.subscribers) {
      expect(+s.createdAt).toBeGreaterThanOrEqual(+SIGNUPS_SINCE);
      expect(+s.createdAt).toBeLessThanOrEqual(+now);
      if (s.verifiedAt) {
        expect(+s.verifiedAt).toBeGreaterThan(+s.createdAt);
        expect(+s.verifiedAt).toBeLessThanOrEqual(+now);
      }
      expect(+s.updatedAt).toBe(+(s.verifiedAt ?? s.createdAt));
    }
  });

  it('mixes verified and unverified subscribers', () => {
    const verified = data.subscribers.filter((s) => s.verifiedAt).length;
    expect(verified).toBeGreaterThan(650);
    expect(verified).toBeLessThan(900);
  });

  it('sets locale and Meta ids only once they were tracked', () => {
    for (const s of data.subscribers) {
      const hasLocale = s.createdAt >= LOCALE_SINCE;
      expect(s.timezone !== null).toBe(hasLocale);
      expect(s.language !== null).toBe(hasLocale);
      if (s.createdAt < META_IDS_SINCE) {
        expect(s.fbc).toBeNull();
        expect(s.fbp).toBeNull();
      }
      if (s.fbc) expect(s.fbp).not.toBeNull();
    }
    expect(data.subscribers.some((s) => s.timezone)).toBe(true);
    expect(data.subscribers.some((s) => s.fbc)).toBe(true);
  });

  it('gives every subscriber one to all newsletters, each at most once', () => {
    const counts = new Map<number, number>();
    for (const s of data.subscribers) {
      const newsletters = subscriptionsOf(s.uuid).map((x) => x.newsletter);
      expect(new Set(newsletters).size).toBe(newsletters.length);
      expect(newsletters.length).toBeGreaterThanOrEqual(1);
      counts.set(newsletters.length, (counts.get(newsletters.length) ?? 0) + 1);
    }
    for (let n = 1; n <= allNewsletters.length; n++) {
      expect(counts.get(n) ?? 0).toBeGreaterThan(100);
    }
  });

  it('subscribes no earlier than signup', () => {
    const byUuid = new Map(data.subscribers.map((s) => [s.uuid, s]));
    for (const sub of data.subscriptions) {
      const subscriber = byUuid.get(sub.subscriberUuid)!;
      expect(+sub.createdAt).toBeGreaterThanOrEqual(+subscriber.createdAt);
      expect(+sub.createdAt).toBeLessThanOrEqual(+now);
      // Newsletters added later can only come from the manage page.
      if (+sub.createdAt > +subscriber.createdAt) {
        expect(subscriber.verifiedAt).not.toBeNull();
        expect(+sub.createdAt).toBeGreaterThan(+subscriber.verifiedAt!);
      }
    }
  });

  it('unsubscribes only verified readers, after they started getting issues', () => {
    const byUuid = new Map(data.subscribers.map((s) => [s.uuid, s]));
    const unsubscribed = data.subscriptions.filter((s) => s.deletedAt);
    expect(unsubscribed.length).toBeGreaterThan(0);
    for (const sub of unsubscribed) {
      const subscriber = byUuid.get(sub.subscriberUuid)!;
      expect(subscriber.verifiedAt).not.toBeNull();
      expect(+sub.deletedAt!).toBeGreaterThan(+subscriber.verifiedAt!);
      expect(+sub.deletedAt!).toBeGreaterThan(+sub.createdAt);
      expect(+sub.deletedAt!).toBeLessThanOrEqual(+now);
      expect(+sub.updatedAt).toBe(+sub.deletedAt!);
    }
  });
});
