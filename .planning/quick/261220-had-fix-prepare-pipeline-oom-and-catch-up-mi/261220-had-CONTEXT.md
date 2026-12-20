# Quick Task 261220-had: Fix Prepare pipeline OOM and catch up missed Prepare/Send runs - Context

**Gathered:** 2026-12-20
**Status:** Ready for planning

<domain>
## Task Boundary

The daily Prepare job (09:00 UTC: scrape → cleanup → score → draft) crashed the
API with a JS heap OOM on 2026-12-20 (production, container memory 512 MB, so
Node's heap cap is ~259 MB). It died inside Scrape (ArticleScraperService.scrape)
6 s after starting. Docker restarted the container, the in-memory @Cron missed
the 09:00 slot, and the 11:00 Send found no drafted issues
("No issue was drafted for ai/founder/marketer on 2026-12-20; not sending").

Scope (all in packages/api):
1. Bounded-memory Scrape.
2. Bounded-memory Score (Draft is already bounded; see below).
3. Catch-up on application bootstrap.
4. Send-time fallback when an issue is missing.

OUT OF SCOPE (user decided, do NOT do):
- No logging changes at all: leave EmailService params logging, the
  @teker-holdings-bv/tracking access_token console.log, "Creating subscriber"
  / "Creating subscription" logs and the stray console.log untouched.
- No infra changes (do not touch ~/Git/personal/vps-iac).
- No push, no PR.

</domain>

<decisions>
## Implementation Decisions

### Root cause found in code (for the planner)
- src/sources/article-scraper.service.ts: FEED_CONCURRENCY = 20; all items of
  all feeds (incl. old ones, with full plain-text content) are collected into one
  `items` array before the 2-day filter.
- src/sources/feed-fetcher.ts: rss-parser `parser.parseURL()` downloads the whole
  body with no size cap and builds an xml2js tree of the full feed.
- Already OK (keep): URL dedupe is SQL per chunk of 500 (`url IN (...)`, withDeleted),
  inserts are batched with `.orIgnore()` (articles.url is unique).
- src/sources/article-scoring.service.ts findUnscored(): loads ALL unscored
  articles with full `article.content` at once.
- IssuesService.draftIssues → ArticlesService.findTopForNewsletter already
  selects `LEFT(content, SCORING_CONTENT_MAX_CHARS + 1)` only for a 1-day window:
  bounded; no change needed beyond the "draft only missing" option below.

### Scrape
- Feed concurrency: 3 (was 20).
- Fetch each feed with fetch() + AbortSignal timeout 15 s, stream the body and
  count bytes; abort and skip the feed (warn, counts as failed feed) above 5 MB.
  Then parse with `parser.parseString(text)` (keep rss-parser and today's
  item mapping / htmlToText / decodeEntities behavior and headers/User-Agent).
- Process per feed as it finishes: parse → keep only items from the last 2 days
  (or undated) → SQL dedupe of that feed's URLs → link check → insert, then drop
  references. Memory stays at ~3 feeds in flight. Cross-feed duplicate URLs are
  handled by the DB unique constraint + orIgnore (and the per-feed SQL lookup).
- Keep ScrapeRunSummary fields and meaning (sources, failedFeeds, items,
  candidates, newUrls, deadLinks, inserted) — summed per feed.
- Log a line per feed: start, and end with item count / candidates / inserted
  (so the next failure shows where it stopped).
- No cap on stored article content (keep full text; contentCharsLength = real length).

### Score
- Page through unscored articles 50 at a time, selecting only
  LEFT(content, SCORING_CONTENT_MAX_CHARS + 1) (all the scorer sends anyway —
  verify what the scorer truncates to and match it).
- Keep SCORE_CONCURRENCY, the `limit` option (cap total across pages),
  `stopped` behavior, retries, and that failed articles stay unscored. Paging
  must not loop forever on articles that fail every time (e.g. keyset paging by
  scrapedAt/uuid or exclude already-attempted uuids within the run).

### Catch-up on restart (OnApplicationBootstrap) — user confirmed: KEEP
- On bootstrap, in the background (never block or fail startup):
  - If now (UTC, PIPELINE_TIME_ZONE) is past today's PREPARE_CRON time (09:00)
    and not every newsletter has an issue for issueDateFor(now): run Prepare in
    "draft only missing" mode (Scrape/Cleanup/Score as normal, then draft only
    newsletters without an issue today; never overwrite existing drafts —
    they may have been edited between 09:00 and 11:00).
  - Then, if past SEND_CRON (11:00) AND before 18:00 UTC AND today has drafted
    issues without sentAt: run sendNewsletters(). After 18:00 UTC: do not send,
    log a warning.
  - Before 09:00 UTC: do nothing.
  - All issues drafted (and, if past 11:00, all sent): do nothing.
- Derive the 09:00 / 11:00 times from PREPARE_CRON / SEND_CRON (src/common/schedule.ts),
  don't hard-code them twice. Put the 18:00 cutoff next to them as a named constant.
- Make the decision a pure, unit-testable function (inputs: now, which
  newsletters have issues today, which are sent) separate from the Nest hook.

### Send fallback (NewsletterSenderService)
- At the start of a Send run, check all newsletters; if any (with subscribers)
  lack today's issue, run Prepare ONCE for the run in "draft only missing" mode
  (full Scrape/Cleanup/Score, then draft only the missing ones), then send each.
  Not once per newsletter.
- If an issue is still missing after that, log the error and skip that
  newsletter (as today).
- Normal 09:00 Prepare keeps today's behavior (re-drafts unsent issues).

### Overlap / idempotency
- If Send (cron, catch-up or fallback) needs Prepare while a Prepare run is
  already in flight, AWAIT that in-flight run (share its promise) instead of
  skipping or starting a second one. Replace/extend the `running` boolean in
  PreparePipelineService with an in-flight promise so callers can await it.
- Keep Send's running flag, sentAt / already-sent checks and the atomic
  `update ... where sentAt IS NULL` overwrite guard. draftIssues must never
  create duplicates (unique newsletter+issueDate already; keep it).
- Beware circular DI: NewsletterSenderService (NewslettersModule) will need
  PreparePipelineService (PipelineModule, which imports SourcesModule +
  IssuesModule). Check NewslettersModule's imports and avoid a module cycle.

### Verification
- Unit tests (jest, existing *.spec.ts style) for the catch-up decision:
  after 09:00 with no issues → runs Prepare; before 09:00 → nothing;
  all drafted (before 11:00) → nothing; drafted but unsent between 11:00 and
  18:00 → send; after 18:00 → no send; all sent → nothing; partial drafts →
  Prepare drafting only the missing ones.
- Unit tests for the Send fallback (missing issue → Prepare once → send;
  still missing → skip) and for in-flight Prepare sharing.
- Unit tests for the scraper's size cap (body > 5 MB aborts/skips) and per-feed
  processing; update existing scraper/feed-fetcher/scoring specs as needed.
- Heap script: an npm script in packages/api (e.g. `npm run scrape:heap`,
  src/scripts/) that boots the app context like pipeline.ts, runs the real
  ArticleScraperService.scrape() against the real feed list and the LOCAL
  Postgres, samples process.memoryUsage().heapUsed every 100 ms, prints the
  peak and exits non-zero above 200 MB. It must refuse to run unless the DB
  host is local (reuse the seed-subscribers.ts approach) and when NODE_ENV is
  production — NOTE the local .env has NODE_ENV=production, so document running
  it as `NODE_ENV=development npm run scrape:heap`. Booting the app context
  registers the crons; that's fine for a short run, but the bootstrap catch-up
  must not fire from this script (e.g. the script should not trigger catch-up —
  give the catch-up a way to be disabled, such as an env var
  PIPELINE_CATCH_UP=false that the script sets, or run only the needed module).
- Lint (eslint), typecheck (tsc --noEmit) and all existing jest tests pass.

### Claude's Discretion
- Exact helper names / file layout (e.g. a small `fetchWithLimit` in feed-fetcher.ts,
  a `catch-up.ts` pure module in src/pipeline/).
- How "draft only missing" is passed (e.g. `draftIssues(now, { onlyMissing: true })`
  and `prepare({ onlyMissingDrafts: true })`).

</decisions>

<specifics>
## Specific Ideas

- Existing patterns: src/common/concurrency.ts mapWithConcurrency; src/scripts/pipeline.ts
  boots the app context for manual runs; src/scripts/seed-subscribers.ts has the
  local-DB + NODE_ENV=production guards.
- Commit atomically on the current branch fix/oom-prepare-pipeline. No push/PR.

</specifics>

<canonical_refs>
## Canonical References

No external specs — requirements fully captured in decisions above.

</canonical_refs>
