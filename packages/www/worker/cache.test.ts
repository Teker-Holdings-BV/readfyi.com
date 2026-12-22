import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import {
  BROWSER_MAX_AGE_SECONDS,
  FRESH_MS,
  matchesEtag,
  MAX_STALE_MS,
  servePage,
  type Page,
  type PageCache,
} from "./cache.ts";

const KEY = "https://readfyi.com/x?v=1";
const START = Date.parse("2026-12-22T12:00:00Z");
const MINUTE = 60_000;

let stored: Map<string, Response>;
let cache: PageCache;
let pending: Promise<unknown>[];
let renders: number;
let result: () => Promise<Page | null>;

const page = (body: string): Page => ({ body, contentType: "text/html" });

beforeEach((t) => {
  stored = new Map();
  cache = {
    match: async (key) => stored.get(key)?.clone(),
    put: async (key, response) => void stored.set(key, response),
    delete: async (key) => stored.delete(key),
  };
  pending = [];
  renders = 0;
  result = async () => page("one");
  (t as { mock: typeof import("node:test").mock }).mock.method(
    console,
    "error",
    () => {},
  );
});

const serve = (minutes: number) =>
  servePage({
    cache,
    key: KEY,
    now: START + minutes * MINUTE,
    waitUntil: (promise) => void pending.push(promise),
    render: () => {
      renders++;
      return result();
    },
  });

const settle = async () => {
  while (pending.length) await pending.shift();
};

test("keeps a page at most an hour old while the API is up", () => {
  assert.equal(FRESH_MS, 25 * MINUTE);
  assert.equal(MAX_STALE_MS, 55 * MINUTE);
  assert.equal(MAX_STALE_MS + BROWSER_MAX_AGE_SECONDS * 1000, 60 * MINUTE);
});

test("renders and stores a page that is not cached", async () => {
  const served = await serve(0);
  await settle();

  assert.equal(served?.status, "MISS");
  assert.equal(served?.body, "one");
  assert.match(served!.etag, /^W\/"[0-9a-f]{32}"$/);
  assert.equal(stored.get(KEY)?.headers.get("cache-control"), "public, max-age=604800");
});

test("serves a fresh copy without rendering", async () => {
  await serve(0);
  await settle();
  const served = await serve(24.9);

  assert.equal(served?.status, "HIT");
  assert.equal(served?.body, "one");
  assert.equal(served?.contentType, "text/html");
  assert.equal(renders, 1);
});

test("serves a stale copy and renders once in the background", async () => {
  await serve(0);
  await settle();
  result = async () => page("two");

  const served = await serve(25);
  assert.equal(served?.status, "STALE");
  assert.equal(served?.body, "one");
  await settle();
  assert.equal(renders, 2);

  const after = await serve(26);
  assert.equal(after?.status, "HIT");
  assert.equal(after?.body, "two");
});

test("renders before answering once the copy is over the limit", async () => {
  await serve(0);
  await settle();
  result = async () => page("two");

  const served = await serve(55);

  assert.equal(served?.status, "MISS");
  assert.equal(served?.body, "two");
});

test("serves the old copy at any age when rendering fails", async () => {
  await serve(0);
  await settle();
  result = async () => {
    throw new Error("API down");
  };

  assert.equal((await serve(30))?.status, "STALE");
  await settle();
  for (const minutes of [55, 60 * 24 * 3]) {
    const served = await serve(minutes);
    assert.equal(served?.status, "STALE-ERROR");
    assert.equal(served?.body, "one");
  }
  assert.equal(stored.size, 1);
});

test("throws when rendering fails and there is no copy", async () => {
  result = async () => {
    throw new Error("API down");
  };

  await assert.rejects(serve(0), /API down/);
  assert.equal(stored.size, 0);
});

test("never stores a page that is not found, and deletes the old copy", async () => {
  result = async () => null;
  assert.equal(await serve(0), null);
  await settle();
  assert.equal(stored.size, 0);

  for (const age of [30, 60]) {
    result = async () => page("one");
    await serve(0);
    await settle();
    result = async () => null;
    const served = await serve(age);
    await settle();
    assert.equal(served?.body ?? null, age === 30 ? "one" : null);
    assert.equal(stored.size, 0);
  }
});

test("treats a broken cache as a miss", async () => {
  const broken = async () => {
    throw new Error("cache down");
  };
  cache = { match: broken, put: broken, delete: broken };

  const served = await serve(0);
  await settle();

  assert.equal(served?.status, "MISS");
  assert.equal(served?.body, "one");
});

test("matches ETags weakly", () => {
  assert.equal(matchesEtag('W/"a"', 'W/"a"'), true);
  assert.equal(matchesEtag('"b", "a"', 'W/"a"'), true);
  assert.equal(matchesEtag("*", 'W/"a"'), true);
  assert.equal(matchesEtag('W/"b"', 'W/"a"'), false);
  assert.equal(matchesEtag(null, 'W/"a"'), false);
});
