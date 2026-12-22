/**
 * Bounded stale-while-revalidate and stale-on-error on top of the Cache API,
 * which ignores both directives and drops expired entries. So each copy is
 * stored for a week and its age is checked here.
 */

// A page served from the edge is at most 55 minutes old and a browser keeps it
// for 5 more: a correction is visible within 1 hour while the API is up.
export const FRESH_MS = 25 * 60_000;
export const MAX_STALE_MS = 55 * 60_000;
export const BROWSER_MAX_AGE_SECONDS = 5 * 60;

/** How long an old copy survives to cover an API outage. */
const STORE_SECONDS = 7 * 24 * 60 * 60;
const CACHED_AT = "x-fyi-cached-at";

export interface Page {
  body: string;
  contentType: string;
}

export interface ServedPage extends Page {
  etag: string;
  status: "HIT" | "STALE" | "STALE-ERROR" | "MISS";
}

export interface PageCache {
  match(key: string): Promise<Response | undefined>;
  put(key: string, response: Response): Promise<unknown>;
  delete(key: string): Promise<unknown>;
}

interface Options {
  cache: PageCache;
  key: string;
  now: number;
  waitUntil: (promise: Promise<unknown>) => void;
  /** Null means "not found"; a failure must throw. */
  render: () => Promise<Page | null>;
}

const etagFor = async (body: string): Promise<string> => {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(body),
  );
  const hex = Array.from(new Uint8Array(hash, 0, 16), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return `W/"${hex}"`;
};

/** If-None-Match uses the weak comparison: the W/ prefix is ignored. */
export const matchesEtag = (header: string | null, etag: string): boolean => {
  const opaque = (value: string) => value.trim().replace(/^W\//, "");
  return (
    header !== null &&
    header
      .split(",")
      .some((value) => value.trim() === "*" || opaque(value) === opaque(etag))
  );
};

/** A broken cache must never break a page. */
const ignoreCacheError = async <T>(
  operation: () => Promise<T>,
): Promise<T | undefined> => {
  try {
    return await operation();
  } catch (error) {
    console.error("Cache error", error);
    return undefined;
  }
};

const read = (cache: PageCache, key: string) =>
  ignoreCacheError(async () => {
    const response = await cache.match(key);
    if (!response) return undefined;
    const cachedAt = Number(response.headers.get(CACHED_AT));
    const etag = response.headers.get("etag");
    const contentType = response.headers.get("content-type");
    if (!cachedAt || !etag || !contentType) return undefined;
    return { body: await response.text(), contentType, etag, cachedAt };
  });

/** The page for `key`, or null when it does not exist. */
export const servePage = async ({
  cache,
  key,
  now,
  waitUntil,
  render,
}: Options): Promise<ServedPage | null> => {
  const refresh = async (): Promise<ServedPage | null> => {
    const page = await render();
    if (!page) {
      // Not found is never stored: today's issue appears later the same day.
      await ignoreCacheError(() => cache.delete(key));
      return null;
    }
    const etag = await etagFor(page.body);
    const copy = new Response(page.body, {
      headers: {
        "Content-Type": page.contentType,
        "Cache-Control": `public, max-age=${STORE_SECONDS}`,
        ETag: etag,
        [CACHED_AT]: String(now),
      },
    });
    waitUntil(ignoreCacheError(() => cache.put(key, copy)));
    return { ...page, etag, status: "MISS" };
  };

  const cached = await read(cache, key);
  if (!cached) return refresh();

  const { cachedAt, ...copy } = cached;
  const age = now - cachedAt;
  if (age < FRESH_MS) return { ...copy, status: "HIT" };

  const logFailure = (error: unknown) =>
    console.error(`Could not render ${key}`, error);

  if (age < MAX_STALE_MS) {
    waitUntil(refresh().catch(logFailure));
    return { ...copy, status: "STALE" };
  }
  try {
    return await refresh();
  } catch (error) {
    logFailure(error);
    return { ...copy, status: "STALE-ERROR" };
  }
};
