# Quick Task 261222-w6t: Public newsletter issue pages with edge-cached Worker, archive and sitemap - Context

**Gathered:** 2026-12-22
**Status:** Ready for planning

<domain>
## Task Boundary

The API exposes sent issues at `GET {API}/newsletters/{newsletter}/issues/{YYYY-MM-DD}`
(`{ newsletter, issueDate, title, markdown, sentAt }`). The website must host each issue at the
same path, `https://readfyi.com/newsletters/{newsletter}/issues/{YYYY-MM-DD}`, consuming that endpoint.
The h1 and the document title are the `title` prop; the markdown becomes the HTML body.
Optimize for speed/performance and SEO.

Out of scope: any change to emails or the send pipeline; deploying; pushing; opening a PR.
</domain>

<decisions>
## Implementation Decisions (locked by the user)

### Rendering
- Cloudflare Worker + edge cache, in front of the existing static assets (packages/www, wrangler.jsonc).
  Full HTML on first request, then served from cache. The rest of the site stays a static Next.js export.
- Corrections to a sent issue show up within 1 hour; serve the stale copy while refreshing where possible.

### Discovery
- Archive page per newsletter at `/newsletters/{newsletter}/issues`.
- Sitemap that always includes new issues (without a site deploy) as well as the existing static URLs.
- Needs a new public API endpoint that lists sent issues only (never drafts).

### Issue page content
- h1 = title. Document title = exact issue title, no suffix. FYI goes in og:site_name.
- Newsletter and date line near the title, e.g. "FYI: Marketer · December 22, 2026" (UTC day).
- FYI header with home link, matching the site's look.
- Body: article titles become h2 elements containing their link (stored markdown has bold links). Emails unchanged.
- Previous/next issue links (needs API support).
- Share links: plain LinkedIn and X links, no third-party scripts.
- Signup: one button below the issue linking to `/newsletters/{newsletter}`.
- Source links: open in a new tab, `rel="noopener"`, NOT nofollow.

### SEO
- Issue and archive pages are indexable: canonical URL, meta description, Open Graph/Twitter tags, structured data.
- Issues with the fallback format (date title, no summaries) are treated like any other: shown, indexed, in the sitemap.
- One static branded FYI share image for all issues (PNG/JPG, not SVG).

### Tracking
- PostHog only, loaded deferred after the content; measure page views and signup clicks. No Meta Pixel, no Contentsquare.

### Claude's Discretion
- Worker file layout, template approach, tests, markdown library reuse (`marked` is already used by the API),
  archive pagination if needed, exact cache mechanism, 404 and error page look.
</decisions>

<specifics>
## Specific Ideas and constraints to respect

- Titles and markdown derive from scraped third-party feeds and an LLM: treat as untrusted. Escape the title
  everywhere (HTML, attributes, JSON-LD including `</script>`), escape raw HTML in markdown, allow only http(s) links, no images.
- Invalid newsletter, invalid date, draft or missing issue: real HTTP 404. Never cache a 404 long: today's issue
  appears later the same day. API down: serve stale if available, else 503 with no-store, never a cached error or a 404.
- Role landing pages (`/newsletters/media-buyer` etc.) are not newsletters: `/newsletters/media-buyer/issues/...` is a 404.
- Check against current Cloudflare docs rather than assuming: how `run_worker_first` route patterns interact with
  `not_found_handling: "404-page"` for browser navigation requests (Sec-Fetch-Mode: navigate), and what the Cache API
  does and does not support (stale-while-revalidate, custom domain vs workers.dev). Do not run the Worker for unrelated
  static paths. Existing pages must behave exactly as before.
- The Next export currently emits a static /sitemap.xml; exactly one sitemap must win and robots.txt must point to it.
- The site uses a dark theme (#000 background, #ededed text, #ffeb3b links, Roboto Condensed); see globals.css and ClientLayout.tsx.
- `EmailService` and `renderIssueHtml` output for emails must not change.
- Document the API-before-website deploy order and any new environment variables. Update FLOW.md where it describes the public endpoint.
</specifics>

<canonical_refs>
## Canonical References

- packages/api/src/issues/issues.controller.ts, issues.service.ts, issue-content.ts
- packages/www/wrangler.jsonc, next.config.ts, src/app/sitemap.ts, src/app/robots.ts, src/app/ClientLayout.tsx, src/app/globals.css, instrumentation-client.ts
- FLOW.md
</canonical_refs>
