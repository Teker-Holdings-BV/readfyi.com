---
phase: quick-261220-had
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - packages/api/src/sources/feed-fetcher.ts
  - packages/api/src/sources/feed-fetcher.spec.ts
  - packages/api/src/sources/article-scraper.service.ts
  - packages/api/src/sources/article-scraper.service.spec.ts
  - packages/api/src/scripts/scrape-heap.ts
  - packages/api/package.json
  - packages/api/src/sources/article-scoring.service.ts
  - packages/api/src/sources/article-scoring.service.spec.ts
  - packages/api/src/issues/issues.service.ts
  - packages/api/src/issues/issues.service.spec.ts
  - packages/api/src/pipeline/prepare-pipeline.service.ts
  - packages/api/src/pipeline/prepare-pipeline.service.spec.ts
  - packages/api/src/newsletters/newsletter-sender.service.ts
  - packages/api/src/newsletters/newsletter-sender.service.spec.ts
  - packages/api/src/newsletters/newsletters.module.ts
  - packages/api/src/common/schedule.ts
  - packages/api/src/pipeline/catch-up.ts
  - packages/api/src/pipeline/catch-up.spec.ts
  - packages/api/src/pipeline/catch-up.service.ts
  - packages/api/src/pipeline/catch-up.module.ts
  - packages/api/src/app.module.ts
  - packages/api/src/scripts/pipeline.ts
autonomous: true
requirements: [QUICK-261220-had]

must_haves:
  truths:
    - "Scrape fetches at most 3 feeds at a time; a feed whose body is over 5 MB (Content-Length or streamed byte count) or that takes over 15 s is aborted, logged as a warning and counted in failedFeeds"
    - "Each feed is parsed, filtered to the last 2 days (plus undated), deduplicated against the DB and stored as soon as it loads; no array of all feeds' items exists; ScrapeRunSummary keeps its fields, summed per feed; stored content is the full text"
    - "A real Scrape (real feed list, local Postgres, compiled JS, 259 MB heap cap) peaks below 200 MB heapUsed, measured by NODE_ENV=development npm run scrape:heap"
    - "Score reads unscored article content 50 at a time as LEFT(content, SCORING_CONTENT_MAX_CHARS + 1), tries each unscored article at most once per run, and keeps limit, stopped, retries and failed-stay-unscored behavior"
    - "Draft only missing never touches an existing issue (draft or sent); the 09:00 cron Prepare still re-drafts unsent issues and still skips while a run is in flight"
    - "Send (cron, catch-up or fallback) that needs Prepare while one is in flight awaits that run; if newsletters with subscribers lack today's issue at the start of Send, Prepare runs once in draft-only-missing mode; an issue still missing is logged as an error and skipped"
    - "On startup, unless PIPELINE_CATCH_UP=false, a background catch-up does: nothing before 09:00 UTC; Prepare (draft only missing) after 09:00 when an issue is missing; Send between 11:00 and 18:00 UTC when today has unsent drafted issues; a warning and no Send after 18:00. It never blocks or fails startup"
    - "scripts/pipeline.ts and scripts/scrape-heap.ts never trigger the startup catch-up"
    - "npx tsc --noEmit -p tsconfig.json, npx eslint \"src/**/*.ts\" and npx jest all pass in packages/api"
  artifacts:
    - path: "packages/api/src/sources/feed-fetcher.ts"
      provides: "fetchFeedText (fetch + 15 s timeout + streamed 5 MB cap), parseFeed (parseString + unchanged item mapping), fetchFeed, MAX_FEED_BYTES"
    - path: "packages/api/src/sources/article-scraper.service.ts"
      provides: "Per-feed scrape at FEED_CONCURRENCY 3 with per-feed start/end logs and storage"
    - path: "packages/api/src/sources/article-scoring.service.ts"
      provides: "Paged scoring: unscored uuid list, then 50-article pages with truncated content"
    - path: "packages/api/src/pipeline/prepare-pipeline.service.ts"
      provides: "In-flight promise, prepareMissingDrafts() that joins a running Prepare"
    - path: "packages/api/src/pipeline/catch-up.ts"
      provides: "Pure planCatchUp(now, issues) decision"
    - path: "packages/api/src/pipeline/catch-up.service.ts"
      provides: "PipelineCatchUpService (OnApplicationBootstrap, background, PIPELINE_CATCH_UP switch)"
    - path: "packages/api/src/scripts/scrape-heap.ts"
      provides: "Heap measurement of the real Scrape; local-DB and non-production guards; exit 1 above 200 MB"
  key_links:
    - from: "packages/api/src/sources/article-scraper.service.ts"
      to: "fetchFeed + storeFeedItems per feed"
      via: "mapWithConcurrency(sources, FEED_CONCURRENCY) with per-feed processing inside the worker"
      pattern: "FEED_CONCURRENCY = 3"
    - from: "packages/api/src/sources/feed-fetcher.ts"
      to: "rss-parser"
      via: "parser.parseString(text) after the capped fetch"
      pattern: "parseString"
    - from: "packages/api/src/sources/article-scoring.service.ts"
      to: "articles.content"
      via: "LEFT(article.content, SCORING_CONTENT_MAX_CHARS + 1) in the page query"
      pattern: "LEFT\\(article\\.content"
    - from: "packages/api/src/newsletters/newsletter-sender.service.ts"
      to: "PreparePipelineService.prepareMissingDrafts"
      via: "constructor injection; NewslettersModule imports PipelineModule"
      pattern: "prepareMissingDrafts"
    - from: "packages/api/src/app.module.ts"
      to: "CatchUpModule -> PipelineCatchUpService.onApplicationBootstrap"
      via: "CatchUpModule imports PipelineModule, NewslettersModule, IssuesModule"
      pattern: "CatchUpModule"
---

<objective>
Fix the out-of-memory crash in the daily Prepare job (it died inside Scrape on 2026-12-20 on a 512 MB container, heap cap about 259 MB). Then make sure a missed Prepare or Send run is caught up: on startup, and when Send finds an issue missing.

Purpose: a crash or restart must not cost a day's newsletter, and Scrape/Score must stay within a bounded amount of memory however large the feeds are.

Output: a bounded-memory Scrape (3 feeds in flight, 5 MB body cap, per-feed storage) and Score (50-article pages with truncated content); a Prepare run that callers can join, with a draft-only-missing mode; a Send fallback; a startup catch-up driven by a pure, tested decision function; and a heap-measuring script with a measured peak. Three atomic commits on branch fix/oom-prepare-pipeline (no push, no PR).
</objective>

<execution_context>
@$HOME/.claude/gsd-core/workflows/execute-plan.md
@$HOME/.claude/gsd-core/templates/summary.md
</execution_context>

<context>
@.planning/STATE.md
@.planning/quick/261220-had-fix-prepare-pipeline-oom-and-catch-up-mi/261220-had-CONTEXT.md
@packages/api/src/sources/feed-fetcher.ts
@packages/api/src/sources/article-scraper.service.ts
@packages/api/src/sources/article-scoring.service.ts
@packages/api/src/sources/article-scoring.ts
@packages/api/src/pipeline/prepare-pipeline.service.ts
@packages/api/src/pipeline/prepare-pipeline.service.spec.ts
@packages/api/src/issues/issues.service.ts
@packages/api/src/newsletters/newsletter-sender.service.ts
@packages/api/src/newsletters/newsletters.module.ts
@packages/api/src/common/schedule.ts
@packages/api/src/common/concurrency.ts
@packages/api/src/scripts/pipeline.ts
@packages/api/src/scripts/seed-subscribers.ts

Facts the executor needs (checked during planning):
- All commands run from /Users/halil.teker/Git/personal/readfyi.com/packages/api. Jest rootDir is src, so `npx jest <pattern>` matches file paths. Specs live next to their source files and build services directly with `as unknown as` mocks, silencing Logger with jest.spyOn(Logger.prototype, ...). Follow that style.
- @nestjs/schedule calls @Cron methods with the cron library's arguments (schedule.explorer.js: methodRef.call(instance, ...args)). Keep prepare() and sendNewsletters() parameterless, and add separate methods for new options.
- Module graph: PipelineModule imports SourcesModule and IssuesModule. NewslettersModule imports SubscriptionsModule, EmailModule and IssuesModule. NewslettersModule can therefore import PipelineModule without a cycle. The catch-up needs both PreparePipelineService and NewsletterSenderService, so it cannot live in PipelineModule; it gets its own CatchUpModule.
- buildScoringState (article-scoring.ts) cuts content to SCORING_CONTENT_MAX_CHARS (4000) and adds "…" when it is longer. Selecting LEFT(content, SCORING_CONTENT_MAX_CHARS + 1) gives the scorer exactly what it sends today; ArticlesService.findTopForNewsletter already does the same.
- The existing newsletter-sender spec checks that findForDay is called 3 times in a normal run and is not called for a newsletter without subscribers. The Send restructure below keeps both checks true.
- nest build deletes dist (deleteOutDir), and migration:run uses dist/typeorm.config.js. Build before running migrations.
- Do not read or print packages/api/.env (it holds secrets, and reads are denied). It sets NODE_ENV=production, so local scripts run with NODE_ENV=development set in the shell; dotenv and ConfigModule do not override variables that are already set.
- OUT OF SCOPE (user decision): no logging changes to EmailService params logging, the tracking access_token console.log, the "Creating subscriber"/"Creating subscription" logs or the stray console.log. No infra changes (do not touch ~/Git/personal/vps-iac). No push, no PR.
</context>

<coverage_audit>
| Source item | Covered by |
|---|---|
| GOAL: Prepare no longer OOMs (Scrape bounded) | Task 1 |
| CONTEXT Scrape: concurrency 3, fetch + 15 s + streamed 5 MB cap, parseString, per-feed processing, summary per feed, per-feed logs, full content kept | Task 1 |
| CONTEXT Verification: heap script (scrape:heap, local-DB and production guards, 100 ms sampling, exit non-zero above 200 MB, NODE_ENV=development, catch-up off) | Task 1 (script), Task 3 (re-run with catch-up present) |
| CONTEXT Score: pages of 50, LEFT(content, MAX+1), keep concurrency/limit/stopped/retries, no endless loop | Task 2 |
| CONTEXT Overlap: in-flight promise; Send awaits a running Prepare | Task 2 (Prepare), Task 3 (Send uses it) |
| CONTEXT: draft only missing, never overwrite existing drafts; 09:00 cron keeps re-drafting | Task 2 |
| CONTEXT Send fallback: check all newsletters first, Prepare once, still missing → error + skip | Task 3 |
| CONTEXT Catch-up: background bootstrap, times derived from crons, 18:00 named constant, pure decision fn + tests | Task 3 |
| CONTEXT: avoid module cycle | Task 3 (NewslettersModule → PipelineModule; CatchUpModule) |
| CONTEXT Verification: lint, typecheck, all jest | Task 3 |
| OUT OF SCOPE: logging changes, infra, push/PR | Excluded (no task touches them) |
</coverage_audit>

<tasks>

<task type="tracer" tdd="true">
  <name>Task 1: Bounded-memory Scrape (3 feeds in flight, 5 MB cap, per-feed storage), measured with scrape:heap</name>
  <files>packages/api/src/sources/feed-fetcher.ts, packages/api/src/sources/feed-fetcher.spec.ts, packages/api/src/sources/article-scraper.service.ts, packages/api/src/sources/article-scraper.service.spec.ts, packages/api/src/scripts/scrape-heap.ts, packages/api/package.json</files>
  <behavior>
    feed-fetcher.spec.ts (new; mock globalThis.fetch with jest.spyOn returning real Response objects):
    - A small RSS body parses into FeedItems with the same mapping as today: plain-text content from content:encoded via htmlToText, an entity-decoded title with collapsed whitespace, publishedAt from isoDate/pubDate (undefined when invalid), a string-only author, and items without a title or http(s) link dropped. fetch receives the browser User-Agent, the feed Accept header and an AbortSignal.
    - A streamed body with no Content-Length that grows past MAX_FEED_BYTES rejects with an error that mentions the 5 MB limit, and the stream stops being read (the pull counter of a ReadableStream that yields 1 MB chunks stays well below its total).
    - A Content-Length above MAX_FEED_BYTES rejects before the body is read.
    - A 404 response rejects with "Status code 404".
    article-scraper.service.spec.ts (new; jest.mock './feed-fetcher' (fetchFeed, isLinkWorking) and './source-catalog' (loadSourceCatalog); fake repository whose createQueryBuilder returns a chainable stub for the lookup and the insert):
    - No more than 3 fetchFeed calls are pending at once (5 sources with deferred promises).
    - A feed's articles are inserted before a slower feed's fetch resolves (per-feed processing).
    - Summary is summed per feed: a rejected feed is counted in failedFeeds; an item older than 2 days is dropped; an undated item is kept; a URL returned by the lookup is not inserted; a link where isLinkWorking is false counts as deadLinks; inserted counts the non-empty identifiers.
    - A storage error in one feed (insert rejects) is logged with logger.error and counted in failedFeeds; other feeds are still stored and scrape() resolves.
  </behavior>
  <action>
    Scope: CONTEXT › Scrape, and the heap script from CONTEXT › Verification. This is the tracer: it proves the OOM fix on the real path (real feeds → parse → local Postgres) before anything else is built.

    feed-fetcher.ts:
    (1) Export MAX_FEED_BYTES = 5 * 1024 * 1024. Keep FETCH_TIMEOUT_MS = 15_000, USER_AGENT, BOT_BLOCK_STATUSES, decodeEntities, htmlToText, isHttpUrl, requestStatus and isLinkWorking unchanged.
    (2) Add an exported async fetchFeedText(url, maxBytes = MAX_FEED_BYTES). It calls global fetch with redirect 'follow', the same User-Agent and Accept header the parser options use today ('application/rss+xml, application/atom+xml, application/xml, text/xml, */*'), and signal AbortSignal.timeout(FETCH_TIMEOUT_MS). The signal also covers reading the body.
       - On a status that is not ok, cancel the body and throw Error(`Status code ${status}`) (the message rss-parser gave).
       - If the Content-Length header is a number above maxBytes, cancel the body and throw an error that names the limit in MB.
       - Otherwise read res.body with getReader(), keep the Uint8Array chunks and add up byteLength. Once the total passes maxBytes, await reader.cancel() and throw the same kind of limit error.
       - Decode the joined bytes with TextDecoder, using the charset from the Content-Type header when TextDecoder accepts the label, and utf-8 otherwise (catch the RangeError).
    (3) Replace the parser construction with one that has no fetch options: timeout and headers moved to fetchFeedText. Keep the generic Item type for content:encoded.
    (4) Export an async parseFeed(source, xml) that runs parser.parseString(xml) and returns the items with exactly today's filter and map. Move the current mapping body into it unchanged.
    (5) fetchFeed(source) becomes parseFeed(source, await fetchFeedText(source.feedUrl)). The signature and return type stay the same.

    article-scraper.service.ts:
    (1) FEED_CONCURRENCY = 3. Keep the running guard, LINK_CHECK_CONCURRENCY, LOOKUP_CHUNK_SIZE, INSERT_CHUNK_SIZE, chunk() and errorMessage.
    (2) In scrape(): compute startedAt and the cutoff (startedAt minus MAX_ITEM_AGE_MS) once, then call mapWithConcurrency(sources, FEED_CONCURRENCY, worker). Each worker does the following, so nothing collects all feeds' items:
       - Log `Scraping feed "${name}".`
       - Await fetchFeed(source) inside try/catch. On failure, increment failedFeeds and warn `Feed "${name}" failed: ${message}` (today's wording), then return.
       - Add items.length to summary.items.
       - Call a new private storeFeedItems(items, cutoff, startedAt). It returns the candidates, newUrls, deadLinks and inserted counts of this one feed, using today's logic scoped to that feed: a Map dedupe by URL of recent or undated items; the SQL lookup in chunks of LOOKUP_CHUNK_SIZE with withDeleted; link checks with mapWithConcurrency at LINK_CHECK_CONCURRENCY and today's dead-link warning; batched inserts of INSERT_CHUNK_SIZE with orIgnore, scrapedAt = startedAt and contentCharsLength(item.content) on the full content (no cap).
       - Add the four counts to the summary and log `Feed "${name}" finished: ${items} items, ${candidates} candidates, ${inserted} inserted.`
       - If storeFeedItems throws (a DB error), log an error `Feed "${name}" could not be stored: ${message}`, increment failedFeeds and return, so the other feeds continue.
       - Each worker drops its references when it returns. Duplicate URLs across feeds are handled by the per-feed lookup plus the unique url constraint with orIgnore.
    (3) Update the ScrapeRunSummary jsdoc: failedFeeds now counts feeds that could not be fetched, parsed or stored, and the counts are summed per feed. Keep the final "Scrape finished" log line as it is.

    scrape-heap.ts (new; header doc modeled on seed-subscribers.ts):
    (1) Usage, from packages/api with the local DB running and migrated: NODE_ENV=development npm run scrape:heap. Explain that the local .env sets NODE_ENV=production, so the shell must override it.
    (2) Call dotenv config() at the top. In main, check first that NODE_ENV is not production (trimmed, lowercased), and refuse with exit 1 if it is.
    (3) Check that the database host is in the local list ['localhost', '127.0.0.1', '::1', 'db'], resolved the same way as seed-subscribers.ts: the hostname of DATABASE_URL if set, else POSTGRES_HOST. Copy the small helpers; do not modify seed-subscribers.ts. Refuse with exit 1 otherwise.
    (4) Set process.env.PIPELINE_CATCH_UP = 'false' before booting. The startup catch-up added in Task 3 reads it, and it must never fire from this script.
    (5) Boot NestFactory.createApplicationContext(AppModule) with logger ['log', 'warn', 'error'], like pipeline.ts. Record the baseline heapUsed.
    (6) Sample process.memoryUsage() every 100 ms with setInterval, keeping peak heapUsed and, for information only, peak rss. Also sample once just before and just after the scrape.
    (7) Run app.get(ArticleScraperService).scrape(), then clear the interval and close the app.
    (8) Print JSON with baselineHeapUsedMB, peakHeapUsedMB, peakRssMB, limitMB 200, durationSeconds and the scrape summary.
    (9) Exit 1 when peakHeapUsedMB is above 200 and 0 otherwise, always with an explicit process.exit. Run main only when require.main === module.
    package.json: add the script "scrape:heap": "nest build && node --max-old-space-size=259 dist/scripts/scrape-heap.js". Compiled JS is used because ts-node would load the TypeScript compiler into the same heap and inflate heapUsed. The 259 MB cap mirrors the production heap (512 MB container), so the garbage collector behaves as it does in production.

    Then run the heap check (see verify):
    (a) If docker ps shows no readfyi_db container, start npm run start:dev:db as a background process (it runs in the foreground and uses tmpfs, so the DB starts empty), and wait until docker exec readfyi_db pg_isready succeeds.
    (b) Run npm run build && npm run migration:run.
    (c) Run NODE_ENV=development npm run scrape:heap. It does real network requests, and the link checks on an empty DB can take several minutes, so allow up to 10 minutes.
    (d) Record baseline and peak for the SUMMARY.
    If the peak is above 200 MB, find what holds memory and fix it in this task. Do not raise the threshold. If Docker or the network is not available, stop and report it as a blocker; never mark the heap check as passed without a real run.
    Commit: fix(api): bound Scrape memory (3 feeds in flight, 5 MB cap, per-feed storage) + scrape:heap script.
  </action>
  <verify>
    <automated>cd /Users/halil.teker/Git/personal/readfyi.com/packages/api && npx jest feed-fetcher article-scraper && npx tsc --noEmit -p tsconfig.json && grep -q "FEED_CONCURRENCY = 3" src/sources/article-scraper.service.ts && grep -q "parseString" src/sources/feed-fetcher.ts && grep -q '"scrape:heap"' package.json</automated>
    <automated>cd /Users/halil.teker/Git/personal/readfyi.com/packages/api && npm run build && npm run migration:run && NODE_ENV=development npm run scrape:heap   (requires readfyi_db running; exit code 0 means the peak heapUsed is at most 200 MB; the printed JSON has the peak)</automated>
  </verify>
  <done>Both new specs pass and tsc is clean. A real scrape:heap run against the local Postgres exits 0, and its printed peakHeapUsedMB (at most 200) and baseline are recorded for the SUMMARY. Running scrape:heap with NODE_ENV=production in the shell exits 1 with the refusal message and does not boot the app. One commit on fix/oom-prepare-pipeline.</done>
</task>

<task type="auto" tdd="true">
  <name>Task 2: Paged Score, draft-only-missing Draft, and a Prepare run that callers can join</name>
  <files>packages/api/src/sources/article-scoring.service.ts, packages/api/src/sources/article-scoring.service.spec.ts, packages/api/src/issues/issues.service.ts, packages/api/src/issues/issues.service.spec.ts, packages/api/src/pipeline/prepare-pipeline.service.ts, packages/api/src/pipeline/prepare-pipeline.service.spec.ts</files>
  <behavior>
    article-scoring.service.spec.ts (new): jest.mock '@typesafe-ai/sdk' spreading jest.requireActual and replacing only TypeSafeClient with a jest.fn whose instances expose a mocked systemOne. ConfigService.get returns a JEV_API_KEY. The fake articles repository gives a chainable query builder whose getRawMany returns the uuid list first and then the page rows; its addSelect and where calls are recorded.
    - 120 unscored uuids are loaded in pages of 50, 50 and 20. The page query selects LEFT(article.content, 4001), never the whole content column, and filters on the page's uuids.
    - When every systemOne call rejects with a plain Error, each article is tried exactly once: systemOne is called 120 times, the summary has failed 120 and articles 120, and the run ends.
    - limit: 10 is passed to the uuid query's limit.
    - An AuthenticationError (built per its declaration in /Users/halil.teker/Git/personal/readfyi.com/node_modules/@typesafe-ai/sdk/dist/index.d.cts, class APIError) sets stopped to true, and no further page is queried.
    issues.service.spec.ts (extend):
    - draftIssues(now, { onlyMissing: true }) with an existing unsent issue returns status 'skipped-existing' and calls no findTopForNewsletter, update or insert.
    - With no existing issue, it inserts as usual.
    - With a sent issue, it still returns 'skipped-already-sent'.
    prepare-pipeline.service.spec.ts (extend; existing tests keep passing, including "skips a run while the previous one is still in progress" returning { ran: false }):
    - prepare() calls draftIssues with { onlyMissing: false }.
    - prepareMissingDrafts() runs all four steps and calls draftIssues with { onlyMissing: true }.
    - prepareMissingDrafts() while prepare() is in flight resolves to the same result object, and scrape is called once.
    - Two concurrent prepareMissingDrafts() calls share one run.
    - After a run finishes, the next call starts a new run.
  </behavior>
  <action>
    Scope: CONTEXT › Score and CONTEXT › Overlap / idempotency (Prepare side), plus the draft-only-missing option.

    article-scoring.service.ts:
    Replace findUnscored with two queries, so content is never loaded all at once.
    (1) A private findUnscoredUuids(active, limit?) with the same leftJoin, groupBy article.uuid and HAVING COUNT(score.uuid) < total. It selects only article.uuid, ordered by article.scrapedAt DESC and then article.uuid DESC, and applies limit when given. It returns string[]. This list is small, and because it is fixed at the start of the run, no article is attempted twice and the paging cannot loop forever on articles that always fail.
    (2) A private findUnscoredPage(active, uuids) with the same join, group and having, plus WHERE article.uuid IN (:...uuids) and the same ordering. It selects uuid, url, title, source, LEFT(article.content, ${SCORING_CONTENT_MAX_CHARS + 1}) AS content (import SCORING_CONTENT_MAX_CHARS from './article-scoring'; this matches what buildScoringState sends, including the "…" check) and the scored ARRAY_AGG, and maps a null content to ''.
    (3) In scoreUnscoredArticles: summary.articles = uuids.length. Then, for each chunk of SCORE_PAGE_SIZE = 50 uuids, break if summary.stopped, load the page and run today's mapWithConcurrency(page, SCORE_CONCURRENCY, ...) body unchanged.
    Keep SCORE_CONCURRENCY, REQUEST_TIMEOUT_MS, MAX_RETRIES, the JEV_API_KEY check, the running guard, scoreArticle, the error handling and the final log line. Update the jsdoc to describe the paging.

    issues.service.ts:
    (1) Export interface DraftOptions with onlyMissing?: boolean, documented as: draft only newsletters without an issue for the day, and never touch an existing draft, which may have been edited before Send.
    (2) Add 'skipped-existing' to DraftStatus. Change the signature to draftIssues(now = new Date(), options: DraftOptions = {}) and pass options to draftIssue.
    (3) In draftIssue, right after the existing sentAt check (which stays first and keeps 'skipped-already-sent'): when existing && options.onlyMissing, log `Issue "${newsletter}" ${issueDate} is already drafted; leaving the draft untouched.` and return summary('skipped-existing') before ranking.
    The default path (overwrite unsent, atomic sentAt IS NULL update, insert, unique newsletter+issueDate) stays unchanged. Update the draftIssues jsdoc.

    prepare-pipeline.service.ts:
    (1) Replace the running boolean with private inFlight: Promise<PrepareRunSummary> | null = null. Export interface PrepareOptions with onlyMissingDrafts?: boolean.
    (2) The @Cron prepare() stays parameterless (the scheduler passes the cron library's arguments). If inFlight is set, it warns 'Previous Prepare run is still in progress; skipping.' and returns { ran: false } as today. Otherwise it returns this.start({ onlyMissingDrafts: false }).
    (3) Add public prepareMissingDrafts(): Promise<PrepareRunSummary>. If inFlight is set, log 'Prepare is already running; waiting for it to finish.' and return inFlight (join it, do not start a second run). Otherwise return this.start({ onlyMissingDrafts: true }).
    (4) A private start(options) sets this.inFlight synchronously to this.run(options).finally(() => { this.inFlight = null; }) and returns it.
    (5) A private async run(options) holds today's step sequence. Its start log adds ' Drafting only missing issues.' in draft-only-missing mode. The Draft step calls this.issues.draftIssues(new Date(), { onlyMissing: options.onlyMissingDrafts === true }).
    Update the class jsdoc: the 09:00 cron re-drafts unsent issues; Send and the startup catch-up use prepareMissingDrafts.
    Commit: fix(api): page Score content and add a joinable draft-only-missing Prepare run.
  </action>
  <verify>
    <automated>cd /Users/halil.teker/Git/personal/readfyi.com/packages/api && npx jest article-scoring issues.service prepare-pipeline && npx tsc --noEmit -p tsconfig.json && grep -q "LEFT(article.content" src/sources/article-scoring.service.ts && grep -q "prepareMissingDrafts" src/pipeline/prepare-pipeline.service.ts</automated>
  </verify>
  <done>Scoring never selects whole article content and tries each unscored article at most once per run. draftIssues with onlyMissing never touches an existing issue. A Prepare run in flight is shared by prepareMissingDrafts() callers, while the cron prepare() still skips. All listed specs pass and tsc is clean. One commit.</done>
</task>

<task type="auto" tdd="true">
  <name>Task 3: Send fallback, startup catch-up (pure decision + background hook), scripts opt-out, full verification</name>
  <files>packages/api/src/newsletters/newsletter-sender.service.ts, packages/api/src/newsletters/newsletter-sender.service.spec.ts, packages/api/src/newsletters/newsletters.module.ts, packages/api/src/common/schedule.ts, packages/api/src/pipeline/catch-up.ts, packages/api/src/pipeline/catch-up.spec.ts, packages/api/src/pipeline/catch-up.service.ts, packages/api/src/pipeline/catch-up.module.ts, packages/api/src/app.module.ts, packages/api/src/scripts/pipeline.ts</files>
  <behavior>
    newsletter-sender.service.spec.ts (extend; pass a 5th constructor argument { prepareMissingDrafts } as unknown as PreparePipelineService, default mockResolvedValue({ ran: true }); all existing tests keep passing unchanged, including findForDay called 3 times, no issue lookup without subscribers, and the stop and summaries-length tests):
    - When all issues exist, prepareMissingDrafts is not called.
    - When AI and Founder (both with subscribers) have no issue on the first lookup but do after Prepare, prepareMissingDrafts is called exactly once, before any email, and all three newsletters are sent.
    - When an issue is still missing after Prepare, the "No issue was drafted" error is logged, its summary has skipped 'no-issue', the others are sent, and prepareMissingDrafts is called once.
    - A missing issue for a newsletter without subscribers does not trigger Prepare.
    - When prepareMissingDrafts rejects, the error is logged and the newsletters that have issues are still sent.
    catch-up.spec.ts (new; pure function, then the service with mocks):
    - dailyCronTime(PREPARE_CRON) is { hour: 9, minute: 0 } and dailyCronTime(SEND_CRON) is { hour: 11, minute: 0 }; a cron that is not daily throws; PIPELINE_TIME_ZONE is 'UTC'.
    - planCatchUp at 08:59 UTC with no issues does nothing.
    - At 09:30 with no issues: prepare, with all newsletters missing.
    - At 09:30 with partial drafts: prepare, with only the undrafted newsletters missing.
    - At 10:30 with everything drafted: nothing.
    - At 14:00 with everything drafted and some unsent: send, no prepare.
    - At 14:00 with everything sent: nothing.
    - At 18:30 with unsent drafts: no send, tooLateToSend.
    - Exactly 09:00:00 and 11:00:00 count as past.
    - Service: with PIPELINE_CATCH_UP 'false', onApplicationBootstrap calls nothing.
    - Service: onApplicationBootstrap returns at once while prepareMissingDrafts is still pending (it does not await it).
    - Service: a rejecting prepareMissingDrafts is logged with logger.error and nothing is thrown.
    - Service: at 12:00 (fake timers) with no issues, it calls prepareMissingDrafts, re-reads the issues (now drafted and unsent) and then calls sendNewsletters.
    - Service: at 19:00 with missing issues, it prepares, warns and does not call sendNewsletters.
  </behavior>
  <action>
    Scope: CONTEXT › Send fallback, CONTEXT › Catch-up on restart, CONTEXT › Overlap (Send side, avoiding a module cycle), CONTEXT › Verification (lint, typecheck, all tests).

    newsletter-sender.service.ts:
    (1) Inject PreparePipelineService (import from 'src/pipeline/prepare-pipeline.service') as the 5th constructor parameter, prepare.
    (2) Keep sendNewsletters() parameterless with @Cron, and keep the running flag and the API_HOST/WWW_HOST check. Inside the try, it runs in two passes so all newsletters are checked at the start of the run:
       (a) Lookup pass: for each NewsletterEnum in order, recipients = await findActiveRecipients(n). Only when there are recipients, issue = await findForDay(n, issueDate); otherwise issue is null. Collect { newsletter, recipients, issue }.
       (b) missing = the newsletters with recipients and no issue. If any are missing, warn `No issue drafted for ${list} on ${issueDate}; running Prepare once to draft the missing issues.` and await this.prepare.prepareMissingDrafts() inside try/catch (on failure, log an error `Prepare before sending failed: ${message}` and continue). This joins an in-flight Prepare instead of starting a second one. Then re-run findForDay only for the missing newsletters.
       (c) Send pass: in order, call sendNewsletter(newsletter, issueDate, recipients, issue, apiHost, wwwHost), push the summary, and break on stopped, as today.
    (3) sendNewsletter receives recipients and issue instead of looking them up. Keep its no-subscribers, no-issue (same error text, skipped 'no-issue'), already-sent, rendering, rate limit, account-level stop and markSent logic exactly.
    newsletters.module.ts: add PipelineModule (from 'src/pipeline/pipeline.module') to imports, and add exports: [NewsletterSenderService] for the catch-up. There is no cycle, because PipelineModule does not import NewslettersModule.

    schedule.ts:
    (1) Add an exported dailyCronTime(cron): { hour, minute }. It parses a 'm h * * *' expression with integer minute and hour, and throws `Not a daily cron: ${cron}` otherwise. This derives 09:00 and 11:00 from PREPARE_CRON and SEND_CRON, so they are not hard-coded twice.
    (2) Next to the crons, add an exported CATCH_UP_SEND_CUTOFF_HOUR = 18 with a jsdoc: the UTC hour after which the startup catch-up no longer sends.
    (3) Extend the header comment with the startup catch-up.

    catch-up.ts (new, pure, no Nest):
    (1) Export interface DayIssue { newsletter: NewsletterEnum; sentAt: Date | null } and interface CatchUpPlan { prepare: boolean; missing: NewsletterEnum[]; send: boolean; tooLateToSend: boolean }.
    (2) Export planCatchUp(now, issues, newsletters = Object.values(NewsletterEnum)), working in UTC minutes of the day; add a comment that PIPELINE_TIME_ZONE is UTC. Rules:
       - Before the PREPARE_CRON time: everything false and missing [].
       - Otherwise, missing = the newsletters without an issue, and prepare = missing.length > 0.
       - Before the SEND_CRON time: no send.
       - At or after the send time: unsent = any issue with sentAt null; send = unsent and the time is before CATCH_UP_SEND_CUTOFF_HOUR; tooLateToSend = unsent and the time is at or after the cutoff.

    catch-up.service.ts (new): PipelineCatchUpService implements OnApplicationBootstrap and injects ConfigService, PreparePipelineService, NewsletterSenderService and IssuesService.
    (1) onApplicationBootstrap(): void. If config.get('PIPELINE_CATCH_UP') === 'false', log 'Startup catch-up is off (PIPELINE_CATCH_UP=false).' and return. Otherwise start void this.catchUp().catch(...), logging `Startup catch-up failed: ${message}` with logger.error. It never awaits, so startup is never blocked or failed.
    (2) public async catchUp(): read today's issues with issues.findForDay for each newsletter and issueDateFor(new Date()), mapped to DayIssue, and evaluate planCatchUp(new Date(), issues).
       - If plan.prepare: warn `Startup catch-up: no issue yet for ${missing} on ${date}; running Prepare for the missing issues.`, await prepare.prepareMissingDrafts(), then re-read the issues and evaluate planCatchUp again with a fresh new Date(). Use only the second plan's send and tooLateToSend.
       - If send: warn 'Startup catch-up: today\'s issues are not sent yet; running Send.' and await sender.sendNewsletters(). Send skips issues that were already sent and has its own fallback.
       - Else if tooLateToSend: warn that it is past 18:00 UTC, so it is not sending.
       - Else log 'Startup catch-up: nothing to do.'
       Known and accepted: if Prepare could not draft a newsletter that has subscribers, Send's own fallback runs Prepare once more (draft only missing).
    catch-up.module.ts (new): CatchUpModule imports PipelineModule, NewslettersModule and IssuesModule, and provides PipelineCatchUpService. app.module.ts: add CatchUpModule to imports.

    scripts/pipeline.ts: at the start of main(), before NestFactory.createApplicationContext, set process.env.PIPELINE_CATCH_UP = 'false', with a comment: a manual run must never start a background catch-up that process.exit would cut off mid-send. Add one line to the header doc saying so. Nothing else changes.

    Final verification:
    - Run npx prettier --write on the changed files if eslint reports prettier/prettier, then run the full typecheck, lint and jest.
    - Re-run NODE_ENV=development npm run scrape:heap (the DB from Task 1 is still running; if not, repeat Task 1's DB steps). Check that the output contains 'Startup catch-up is off' and no 'Prepare started' line, and that it exits 0. Record the second peak for the SUMMARY.
    Commit: feat(api): catch up missed Prepare/Send on startup and draft missing issues before sending.
  </action>
  <verify>
    <automated>cd /Users/halil.teker/Git/personal/readfyi.com/packages/api && npx tsc --noEmit -p tsconfig.json && npx eslint "src/**/*.ts" && npx jest</automated>
    <automated>cd /Users/halil.teker/Git/personal/readfyi.com/packages/api && set -o pipefail && NODE_ENV=development npm run scrape:heap 2>&1 | grep -E "Startup catch-up is off|peakHeapUsedMB"   (both lines must appear; exit 0)</automated>
  </verify>
  <done>Send runs Prepare at most once per run, and only when a newsletter with subscribers lacks today's issue. Startup catch-up follows planCatchUp in the background and is off when PIPELINE_CATCH_UP=false; both scripts set that. No module cycle: the app context boots in scrape:heap. tsc, eslint and the full jest suite pass. One commit. The SUMMARY records both measured heap peaks.</done>
</task>

</tasks>

<threat_model>
## Trust Boundaries

| Boundary | Description |
|----------|-------------|
| Feed servers → Scrape | Untrusted third-party HTTP bodies (size, slowness, malformed XML) |
| Process restart → Send | A startup hook can send real email to subscribers |
| Local scripts → database | The heap script writes articles; it must never reach the production DB |
| Local dev server → SES | Startup catch-up runs on every local start unless switched off |

## STRIDE Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation Plan |
|-----------|----------|-----------|----------|-------------|-----------------|
| T-261220-01 | Denial of Service | feed-fetcher.fetchFeedText | high | mitigate | 5 MB cap from Content-Length and streamed byte count with reader.cancel(); 15 s AbortSignal.timeout covering the body; FEED_CONCURRENCY 3; per-feed processing so references are released (Task 1) |
| T-261220-02 | Denial of Service | ArticleScoringService | medium | mitigate | 50-article pages with LEFT(content, 4001); uuid list fixed at run start, so there is no endless loop (Task 2) |
| T-261220-03 | Tampering / Repudiation | Startup catch-up + Send fallback (duplicate or partial sends) | high | mitigate | Keep Send's running flag, sentAt checks and the atomic update with sentAt IS NULL; draft only missing never overwrites existing issues; a joined in-flight Prepare instead of a second run; no send after 18:00 UTC; scripts set PIPELINE_CATCH_UP=false so process.exit cannot cut off a background send (Tasks 2-3) |
| T-261220-04 | Elevation of Privilege | scrape-heap.ts against a non-local DB | high | mitigate | Refuse when NODE_ENV is production and when the DB host is not in the local list (copy of the seed-subscribers.ts guards), before booting (Task 1) |
| T-261220-05 | Information Disclosure / Spoofing | Local `start:dev` with a seeded DB and real SES credentials: catch-up may email seeded addresses after 11:00 | medium | transfer | Catch-up is on by default as decided. The user should add PIPELINE_CATCH_UP=false to the local packages/api/.env (the planner and executor do not read or edit .env) |
| T-261220-06 | Information Disclosure | Logging | low | accept | No changes to existing sensitive logs (out of scope by user decision); new log lines contain feed names, URLs and counts only |
</threat_model>

<verification>
From /Users/halil.teker/Git/personal/readfyi.com/packages/api:
- npx tsc --noEmit -p tsconfig.json
- npx eslint "src/**/*.ts"
- npx jest (all suites, including the new feed-fetcher, article-scraper.service, article-scoring.service and catch-up specs)
- NODE_ENV=development npm run scrape:heap against the local migrated Postgres: exit 0 with peakHeapUsedMB at most 200, and 'Startup catch-up is off' in the output
- git log shows 3 new commits on fix/oom-prepare-pipeline; nothing pushed
</verification>

<success_criteria>
- Scrape keeps at most 3 feeds in memory, skips feeds over 5 MB or 15 s, and stores per feed. The measured real-run peak heapUsed is at most 200 MB under a 259 MB cap.
- Score never loads whole article content and terminates even when every article fails.
- A missed 09:00 Prepare is caught up on startup (draft only missing). A missed 11:00 Send is caught up between 11:00 and 18:00 UTC. Send drafts missing issues itself (one Prepare per run, joining any run in flight).
- No changes to the out-of-scope logging, no infra changes, no push or PR.
</success_criteria>

<output>
Create `.planning/quick/261220-had-fix-prepare-pipeline-oom-and-catch-up-mi/261220-had-SUMMARY.md` when done. Include both measured heap peaks (baseline and peak heapUsed, peak rss) and the scrape summary from the heap run.
</output>
