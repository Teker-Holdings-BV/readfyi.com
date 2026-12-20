import Parser from 'rss-parser';
import { CatalogSource } from './source-catalog';

export interface FeedItem {
  source: string;
  feedUrl: string;
  author?: string;
  title: string;
  url: string;
  publishedAt?: Date;
  /** Plain text of the full feed content, or the snippet as a fallback. */
  content: string;
}

const FETCH_TIMEOUT_MS = 15_000;
/** Feeds with a larger body are skipped, so one huge feed can't exhaust memory. */
export const MAX_FEED_BYTES = 5 * 1024 * 1024;
const LINK_CHECK_TIMEOUT_MS = 10_000;

// Some sites reject requests without a browser-like user agent.
const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

const FEED_ACCEPT =
  'application/rss+xml, application/atom+xml, application/xml, text/xml, */*';

// rss-parser parses content:encoded by default, but its Item type doesn't
// declare the field. The body is downloaded by fetchFeedText (with a size cap
// and timeout), so the parser only parses text.
const parser = new Parser<
  Record<string, never>,
  { 'content:encoded'?: string; 'content:encodedSnippet'?: string }
>();

// Statuses that bot protection (Cloudflare etc.) returns for pages that do
// exist in a browser, so they don't mean the link is broken.
const BOT_BLOCK_STATUSES = new Set([401, 403, 429]);

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
};

function decodeEntities(text: string): string {
  return text.replace(
    /&(?:#(\d+)|#[xX]([0-9a-fA-F]+)|([a-zA-Z]+));/g,
    (match, dec?: string, hex?: string, name?: string) => {
      if (name) return NAMED_ENTITIES[name] ?? match;
      const code = dec ? parseInt(dec, 10) : parseInt(hex ?? '', 16);
      try {
        return String.fromCodePoint(code);
      } catch {
        return match;
      }
    },
  );
}

/** Converts feed HTML to plain text, keeping paragraph and line breaks. */
export function htmlToText(html: string): string {
  const withBreaks = html
    .replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|blockquote|tr|pre)\s*>/gi, '\n');
  return decodeEntities(withBreaks.replace(/<[^>]*>/g, ''))
    .replace(/[ \t]+/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function isHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

const limitError = (maxBytes: number) =>
  new Error(
    `Feed body is over the ${Math.round(maxBytes / (1024 * 1024))} MB limit`,
  );

/** Decodes bytes with the charset of the Content-Type header, else UTF-8. */
function decodeBody(bytes: Uint8Array, contentType: string | null): string {
  const charset = /charset\s*=\s*"?([^";\s]+)/i.exec(contentType ?? '')?.[1];
  if (charset) {
    try {
      return new TextDecoder(charset).decode(bytes);
    } catch {
      // Unknown label: fall back to UTF-8 below.
    }
  }
  return new TextDecoder('utf-8').decode(bytes);
}

/**
 * Downloads a feed as text. Aborts after FETCH_TIMEOUT_MS (the body read
 * included) and rejects feeds over `maxBytes`, judged by Content-Length and by
 * the bytes actually streamed, so the body is never held in full beyond the cap.
 */
export async function fetchFeedText(
  url: string,
  maxBytes = MAX_FEED_BYTES,
): Promise<string> {
  const res = await fetch(url, {
    redirect: 'follow',
    headers: { 'User-Agent': USER_AGENT, Accept: FEED_ACCEPT },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error(`Status code ${res.status}`);
  }
  const declared = Number(res.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel();
    throw limitError(maxBytes);
  }
  if (!res.body) return '';

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw limitError(maxBytes);
    }
    chunks.push(value);
  }
  return decodeBody(Buffer.concat(chunks), res.headers.get('content-type'));
}

/** Parses feed XML into items with plain-text content. */
export async function parseFeed(
  source: Pick<CatalogSource, 'name' | 'feedUrl'>,
  xml: string,
): Promise<FeedItem[]> {
  const feed = await parser.parseString(xml);

  return feed.items
    .filter((item) => item.title?.trim() && item.link && isHttpUrl(item.link))
    .map((item) => {
      const date = item.isoDate ?? item.pubDate;
      const parsed = date ? new Date(date) : undefined;
      const html =
        [item['content:encoded'], item.content, item.summary].find(
          (value) => typeof value === 'string' && value.trim(),
        ) ?? '';
      const content =
        htmlToText(html) ||
        (item.contentSnippet ?? item['content:encodedSnippet'] ?? '').trim();
      return {
        source: source.name,
        feedUrl: source.feedUrl,
        // Some feeds give the author as an object (e.g. Atom <author><name>),
        // so only use it when it is plain text.
        author: typeof item.creator === 'string' ? item.creator : undefined,
        // Some feeds double-encode entities in titles (e.g. &#x27;).
        title: decodeEntities(item.title!).replace(/\s+/g, ' ').trim(),
        url: item.link!,
        publishedAt: parsed && !isNaN(parsed.getTime()) ? parsed : undefined,
        content,
      };
    });
}

/** Fetches a feed and returns its items with plain-text content. */
export async function fetchFeed(
  source: Pick<CatalogSource, 'name' | 'feedUrl'>,
): Promise<FeedItem[]> {
  return parseFeed(source, await fetchFeedText(source.feedUrl));
}

async function requestStatus(url: string, method: 'HEAD' | 'GET') {
  const res = await fetch(url, {
    method,
    redirect: 'follow',
    headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,*/*' },
    signal: AbortSignal.timeout(LINK_CHECK_TIMEOUT_MS),
  });
  // Only the status is needed; don't download the page.
  await res.body?.cancel();
  return res.status;
}

/**
 * Whether the URL loads (after redirects). 404s, 5xx errors, timeouts and
 * network errors count as broken. Bot-protection responses (401/403/429)
 * count as working, because the page exists for a human reader.
 */
export async function isLinkWorking(url: string): Promise<boolean> {
  let status: number | undefined;
  try {
    status = await requestStatus(url, 'HEAD');
  } catch {
    // Some servers drop HEAD requests; retry with GET below.
  }
  // Some servers don't support HEAD or answer it wrongly; confirm with GET.
  if (status === undefined || status >= 400) {
    try {
      status = await requestStatus(url, 'GET');
    } catch {
      return false;
    }
  }
  return status < 400 || BOT_BLOCK_STATUSES.has(status);
}
