---
phase: quick-261222-w6t
plan: 01
subsystem: ui
tags: [cloudflare-workers, cache-api, seo, sitemap, nestjs, marked, posthog]

requires:
  - phase: quick-261219-oyi
    provides: stored issue markdown format and title
provides:
  - "GET /newsletters/:newsletter/issues (sent issues only) and previous/next on the issue endpoint"
  - "Worker-rendered issue and archive pages with a bounded stale-while-revalidate edge cache"
  - "Sitemap with every archive and issue URL, without a site deploy"
  - "Deferred PostHog on issue and archive pages, counting signup clicks"
affects: [www deploy, api deploy, newsletter pages]

tech-stack:
  added: ["marked ^15.0.12 in packages/www (already locked for the API)"]
  patterns: ["Worker in front of the static export via assets.run_worker_first", "Cache API with own age check"]

key-files:
  created:
    - packages/www/worker/ (index, routes, newsletters, api, cache, html, markdown, pages, sitemap, e2e.mjs, tests)
    - packages/www/src/lib/issue-analytics.ts
    - packages/www/src/app/issue-analytics.js/route.ts
    - packages/www/public/_headers
    - packages/www/public/fonts/roboto-condensed-latin.woff2
    - packages/www/public/img/fyi-share.png
  modified:
    - packages/api/src/issues/issues.controller.ts
    - packages/api/src/issues/issues.service.ts
    - packages/www/wrangler.jsonc
    - FLOW.md
    - packages/www/README.md

key-decisions:
  - "Cache API with own age check, not Workers Caching (not emulated by wrangler dev, may make static requests billable)"
  - "Fresh 25 min, served stale up to 55 min, browser 5 min: a correction is visible within 1 hour"
  - "No archive pagination: one short row per day"

requirements-completed: [QUICK-261222-w6t]

duration: 15min
completed: 2026-12-22
status: complete
---

# Quick Task 261222-w6t: Public newsletter issue pages Summary

**Every sent issue has an indexable page rendered by a Cloudflare Worker in front of the unchanged static export, with an archive per newsletter, a live sitemap and deferred PostHog. Nothing was deployed or pushed.**

## Performance

- **Duration:** about 15 min (22:23 to 22:37 UTC)
- **Tasks:** 3 of 3
- **Files:** 36 changed against c946fc6

## Task Commits

1. **Task 1: API list and previous/next** - `f906dbc`
2. **Task 2: Worker pages, cache, errors, safe rendering** - `e065ce2`
3. **Task 3: Sitemap, PostHog, docs** - `d1a7b11`

## Verification

| Check | Result |
|---|---|
| Task 1: jest src/issues + src/email | 165 passed (87 in src/issues) |
| Task 1: jest src/newsletters | 25 passed, 1 skipped (the spec broken by the unrelated edit) |
| Task 1: tsc, eslint, `uuid: true` count, unchanged-file checks | pass (count 3), `API_OK` |
| Task 2 and 3: unit tests | 36 after Task 2, 44 after Task 3, all pass |
| Task 2 and 3: typecheck:worker, eslint on new files | pass |
| Task 2 and 3: e2e | 9/9 after Task 2, 12/12 after Task 3 |
| wrangler deploy --dry-run | pass: ASSETS, CF_VERSION_METADATA, NEXT_PUBLIC_API_HOST; 94.40 KiB |
| package-lock.json diff | 1 line |
| Whole-package www eslint | baseline unchanged (1 error, 2 warnings, pre-existing) |

Extra, not in the plan: the real posthog-js 1.451.3 loader was run in headless Chrome under the page CSP against a local server. It loaded after the page and sent `$pageview`, then `newsletter_issue_signup_clicked` with newsletter and issue_date; the click still navigated.

Screenshots (scratchpad, may be cleared): `/private/tmp/claude-502/s/172618561232/scratchpad/shots/`. No horizontal scrolling at 1280 or 390 px; the web font loaded; outside requests were blocked.

## Deviations from Plan

**1. [Rule 2 - Security] `text` and `checkbox` renderers added to markdown.ts**
marked 15 leaves text unescaped after an inline `<code>`, `<pre>` or `<script>` tag, so the planned renderers would have let `<img src=x onerror=...>` through. Unit tests cover it. Commit `e065ce2`.

**2. [Rule 1 - Bug] articleTitles takes bold and listed links, not the first http(s) links**
The sign-off link "Halil" appeared in the meta description of short issues. Without titles the description has no trailing colon. Commit `e065ce2`.

**3. [Rule 3] worker/package.json with `"type": "module"`** (not in the plan's file list) to stop Node's module-type warnings in the tests.

**4. Small choices:** `matchRoute(pathname, findNewsletter)` takes the lookup so route tests need no `@readfyi/shared`; Task 3 also touched `newsletters.ts`, `routes.test.ts` and `pages.test.ts`; e2e check 12 also asserts the CSP allows the analytics loader host; dry-run output and TMPDIR went to the scratchpad.

## Only Tested With Mocks or Locally

- `listPublished` and `findNeighbours` were tested with mocks only: Docker was not running.
- The 1-hour timing and STALE-ERROR are shown by unit tests with a fake clock.
- Cloudflare behaviour (Cache API, run_worker_first, version metadata) was checked in `wrangler dev` only.
- The Worker's fetch to https://api.readfyi.com was never made.
- Production build variables are unknown; `.env` was not read (deny rule). The local build produced a non-empty analytics script that passes the CSP check.
- No Safari, Firefox or real phone; no Rich Results test; share links not opened.

## Deferred Issues (pre-existing, outside this task)

- `isIssueDate` in `issue-content.ts` throws `RangeError` for an impossible month such as `2026-13-01`, so the API endpoint would answer 500 instead of 400 (reproduced on the function, not over HTTP). The Worker rejects such dates first.
- The email renderer `renderIssueHtml` has the same marked gap as deviation 1. Generated issues escape `<`, so only hand-edited markdown reaches it. Email output was left unchanged.

## Open Points for the User

- **Deploy order:** API first (check `GET /newsletters/ai/issues` is 200), then the website. Reverse to roll back.
- **Build for production** with `NEXT_PUBLIC_POSTHOG_KEY` and `NEXT_PUBLIC_POSTHOG_HOST` (a `posthog.com` host, or extend the CSP).
- **Existing pages do not link to the archives**; only the sitemap and issue pages do.
- The uncommitted edit in `newsletter-sender.service.ts` is still there and still breaks one spec.

## Self-Check: PASSED

Commits `f906dbc`, `e065ce2`, `d1a7b11` are on feature/issues-pages; key files exist; no wrangler, workerd, Chrome or stub process is running.
