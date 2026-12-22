/**
 * Renders the issue pages, the archive pages and the sitemap in front of the
 * static export. Only the paths in wrangler.jsonc `run_worker_first` reach
 * this Worker.
 */

import { fetchIssue, fetchIssueList } from "./api.ts";
import {
  BROWSER_MAX_AGE_SECONDS,
  matchesEtag,
  servePage,
  type Page,
  type ServedPage,
} from "./cache.ts";
import { SITE_URL } from "./html.ts";
import { findNewsletter, newsletterIds } from "./newsletters.ts";
import {
  renderArchivePage,
  renderIssuePage,
  renderUnavailablePage,
} from "./pages.ts";
import { matchRoute, type Route } from "./routes.ts";
import { buildSitemap } from "./sitemap.ts";

const HTML = "text/html; charset=utf-8";

// JSON-LD is data, not script, so script-src does not block it.
const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy":
    "script-src 'self' https://*.posthog.com; worker-src 'self' blob:; object-src 'none'; base-uri 'none'",
};

/**
 * The exported sitemap stays the list of static URLs. One failing list fails
 * the whole render, so an incomplete sitemap is never cached.
 */
const renderSitemap = async (env: Env): Promise<Page> => {
  const [file, ...lists] = await Promise.all([
    env.ASSETS.fetch(new Request(`${SITE_URL}/sitemap.xml`)),
    ...newsletterIds.map(async (newsletter) => ({
      newsletter,
      issues: await fetchIssueList(env.NEXT_PUBLIC_API_HOST, newsletter),
    })),
  ]);
  if (file.status !== 200) {
    throw new Error(`The static sitemap answered ${file.status}`);
  }
  return {
    body: buildSitemap(await file.text(), lists),
    contentType: "application/xml",
  };
};

/** Null when the issue does not exist; throws when the API fails. */
const render = async (route: Route, env: Env): Promise<Page | null> => {
  if (route.kind === "sitemap") return renderSitemap(env);

  const { newsletter } = route;
  if (route.kind === "archive") {
    const issues = await fetchIssueList(env.NEXT_PUBLIC_API_HOST, newsletter.id);
    return { body: renderArchivePage(newsletter, issues), contentType: HTML };
  }
  const issue = await fetchIssue(
    env.NEXT_PUBLIC_API_HOST,
    newsletter.id,
    route.date,
  );
  return issue && { body: renderIssuePage(newsletter, issue), contentType: HTML };
};

const respond = (request: Request, page: ServedPage): Response => {
  const headers = {
    ...SECURITY_HEADERS,
    "Content-Type": page.contentType,
    "Cache-Control":
      page.status === "STALE-ERROR"
        ? "public, max-age=0, must-revalidate"
        : `public, max-age=${BROWSER_MAX_AGE_SECONDS}`,
    ETag: page.etag,
    "X-FYI-Cache": page.status,
  };
  if (matchesEtag(request.headers.get("If-None-Match"), page.etag)) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(request.method === "HEAD" ? null : page.body, {
    headers,
  });
};

const unavailable = (request: Request): Response =>
  new Response(request.method === "HEAD" ? null : renderUnavailablePage(), {
    status: 503,
    headers: {
      ...SECURITY_HEADERS,
      "Content-Type": HTML,
      "Cache-Control": "no-store",
      "Retry-After": "300",
    },
  });

const worker = {
  async fetch(
    request: Request,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<Response> {
    const url = new URL(request.url);
    const route = matchRoute(url.pathname, findNewsletter);
    // Everything else, invalid issue paths included, is the static site's:
    // its own 404 page and status.
    if (!route) return env.ASSETS.fetch(request);

    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
    }
    if (route.trailingSlash) {
      return new Response(null, {
        status: 301,
        headers: { Location: url.pathname.slice(0, -1) + url.search },
      });
    }

    try {
      const page = await servePage({
        cache: caches.default,
        // Only the validated path and the deployed version: the query (utm)
        // and the headers never change a page, and a deploy starts afresh.
        key: `${SITE_URL}${url.pathname}?v=${env.CF_VERSION_METADATA.id}`,
        now: Date.now(),
        waitUntil: (promise) => ctx.waitUntil(promise),
        render: () => render(route, env),
      });
      if (page) return respond(request, page);
    } catch (error) {
      console.error(`Could not render ${url.pathname}`, error);
      return unavailable(request);
    }
    // Not found. Only the method is copied, so a conditional header cannot
    // turn the 404 into a 304.
    return env.ASSETS.fetch(
      new Request(request.url, { method: request.method }),
    );
  },
};

export default worker;
