---
phase: quick-261220-had
plan: 01
subsystem: api/pipeline
tags: [oom, scrape, score, catch-up, prepare, send, heap]
requires: [Prepare pipeline (quick 261219-m04), Draft step (quick 261219-oyi)]
provides:
  - Bounded-memory Scrape (3 feeds in flight, 5 MB body cap, 15 s timeout, per-feed storage)
  - Bounded-memory Score (50-article pages, LEFT(content, 4001), each article tried once per run)
  - draftIssues onlyMissing mode and a joinable Prepare run (prepareMissingDrafts)
  - Send fallback that runs Prepare once when an issue is missing
  - Startup catch-up (pure planCatchUp + background OnApplicationBootstrap hook)
  - npm run scrape:heap (peak heap of the real Scrape against a local DB)
affects: [article-scraper.service, feed-fetcher, article-scoring.service, issues.service, prepare-pipeline.service, newsletter-sender.service, newsletters.module, app.module, common/schedule, scripts/pipeline]
tech-stack:
  added: []
  patterns: [fetch + streamed byte cap + AbortSignal.timeout, per-item processing instead of collect-all, in-flight promise for joinable runs, pure decision function + thin Nest hook]
key-files:
  created:
    - packages/api/src/sources/feed-fetcher.spec.ts
    - packages/api/src/sources/article-scraper.service.spec.ts
    - packages/api/src/sources/article-scoring.service.spec.ts
    - packages/api/src/scripts/scrape-heap.ts
    - packages/api/src/pipeline/catch-up.ts
    - packages/api/src/pipeline/catch-up.spec.ts
    - packages/api/src/pipeline/catch-up.service.ts
    - packages/api/src/pipeline/catch-up.module.ts
  modified:
    - packages/api/src/sources/feed-fetcher.ts
    - packages/api/src/sources/article-scraper.service.ts
    - packages/api/src/sources/article-scoring.service.ts
    - packages/api/src/issues/issues.service.ts
    - packages/api/src/issues/issues.service.spec.ts
    - packages/api/src/pipeline/prepare-pipeline.service.ts
    - packages/api/src/pipeline/prepare-pipeline.service.spec.ts
    - packages/api/src/newsletters/newsletter-sender.service.ts
    - packages/api/src/newsletters/newsletter-sender.service.spec.ts
    - packages/api/src/newsletters/newsletters.module.ts
    - packages/api/src/common/schedule.ts
    - packages/api/src/app.module.ts
    - packages/api/src/scripts/pipeline.ts
    - packages/api/package.json
decisions:
  - "Scrape: fetch() with AbortSignal.timeout(15 s) covering the body, Content-Length and streamed 5 MB cap, then rss-parser parseString; FEED_CONCURRENCY 3"
  - "Each feed is fetched, filtered, deduplicated, link-checked and inserted on its own; a storage error counts as a failed feed and does not stop the others"
  - "Score lists the unscored uuids once (fixed at run start), then loads 50-article pages, so no article is attempted twice and failing articles cannot loop"
  - "prepare() stays parameterless for the scheduler; prepareMissingDrafts() is the separate entry for Send and catch-up and joins a run in flight"
  - "Startup catch-up lives in its own CatchUpModule to avoid a module cycle (NewslettersModule imports PipelineModule)"
  - "scrape:heap runs compiled JS under --max-old-space-size=259 (mirrors the 512 MB production container)"
metrics:
  tasks: 3
  completed: 2026-12-20
status: complete
---

# Quick 261220-had: Fix Prepare pipeline OOM and catch up missed Prepare/Send runs

Scrape now keeps at most 3 feeds in memory (5 MB body cap, 15 s timeout, per-feed storage) and Score pages 50 articles at a time with truncated content; a restart that misses 09:00 or 11:00 is made up on startup, and Send drafts a missing issue itself instead of skipping the newsletter.

## Commits

| Task | Commit | Message |
|------|--------|---------|
| 1 | 922d7bb | fix(api): bound Scrape memory (3 feeds in flight, 5 MB cap, per-feed storage) + scrape:heap script |
| 2 | 7f01c58 | fix(api): page Score content and add a joinable draft-only-missing Prepare run |
| 3 | 5054fa5 | feat(api): catch up missed Prepare/Send on startup and draft missing issues before sending |

Nothing was pushed and no PR was opened. All commits are on `fix/oom-prepare-pipeline`.

## Measured heap (real Scrape, real feed list, local Postgres, compiled JS, `--max-old-space-size=259`)

Measured with `NODE_ENV=development npm run scrape:heap`. heapUsed is sampled every 100 ms; the limit is 200 MB.

| Run | Baseline heapUsed | Peak heapUsed | Peak rss (info only) | Duration | Exit |
|-----|-------------------|---------------|----------------------|----------|------|
| Task 1 (after the Scrape fix, empty local DB) | 44.1 MB | **110.9 MB** | 367.3 MB | 24.7 s | 0 |
| Task 3 (all code in place, `articles` truncated first) | 44.2 MB | **116.8 MB** | 392.8 MB | 21.6 s | 0 |

Scrape summary of both runs (about the same feeds): 172 sources, 4 failed, about 8,600 items, 248 candidates, 248 new URLs, 1 dead link, 247 inserted.

The 4 failed feeds in the Task 1 run (all caught and logged, none fatal):
- "Deep (Learning) Focus" and "The SaaS Podcast": `Feed body is over the 5 MB limit`. These are exactly the kind of feed that triggers the OOM, so the cap works on real data.
- "Acquire.com Blog": `fetch failed`.
- "e27": `Status code 403`.

Other checks of the heap script:
- With `NODE_ENV=production` in the shell it printed the refusal and exited 1 without booting the app.
- The second run printed `Startup catch-up is off (PIPELINE_CATCH_UP=false).` and no `Prepare started` line. The app context booted with the new modules, so there is no DI/module cycle.

The Score SQL was also checked against the real local Postgres (calling only the two private query methods, never Jev): 247 unscored uuids, `limit 7` gave 7, a page gave 50 rows, and content was cut to 4001 characters.

## Verification

All run from `packages/api`.

- `npx tsc --noEmit -p tsconfig.json`: clean.
- `npx jest`: 22 suites, 257 tests, all pass (new specs: feed-fetcher, article-scraper.service, article-scoring.service, catch-up; extended: issues.service, prepare-pipeline.service, newsletter-sender.service).
- `npx eslint` on every file changed or created by this plan: clean.
- `npx eslint "src/**/*.ts"` as a whole is NOT clean, and was not before this work: 89 errors in 9 files that this plan never touched (`common/base.entity.ts`, `db/migrations/1771341191144-migration.ts`, `1795809975000-migration.ts`, `1795881053000-migration.ts`, `ip/ip.controller.ts`, `main.ts`, `subscribers/client-locale.ts`, `subscriptions/subscriptions.controller.ts`, `typeorm.config.ts`; prettier tab/quote style and unsafe-any). Evidence they predate the change: none of the 9 appears in `git diff --name-only 87162a6 HEAD` or the working tree diff. They were left alone (scope boundary).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Prettier reformatted an unrelated file**
- **Found during:** Task 3 (`npx prettier --write src/common ...`)
- **Issue:** Running prettier on the `src/common` directory also rewrote `src/common/base.entity.ts`, which already had pre-existing style errors.
- **Fix:** Reverted that file with `git checkout -- src/common/base.entity.ts` before committing; it is not in any commit.

### Process deviations

**2. Tracer feedback gate was satisfied by the real run, not a human checkpoint**
- Task 1 is `type="tracer"`. There is no `.planning/config.json`, so auto mode is off, and the gate would normally stop with a `checkpoint:human-verify` after the tracer commit. The orchestrator asked for all three tasks in one run, and the tracer's own `<verify>` (a real end-to-end `scrape:heap` run against the local DB, exit 0, 110.9 MB peak) had already passed, so the run continued to Task 2 and 3. The result is reported here instead.

**3. Local DB was started and truncated for measurement**
- Started `readfyi_db` with `npm run start:dev:db`, ran `npm run build && npm run migration:run` against it (empty tmpfs DB, all migrations ran from scratch), and ran `TRUNCATE articles CASCADE` once inside that container before the second heap run so it measured a full insert load. The container was stopped afterwards (`docker stop readfyi_db`).

No other deviations: the plan was executed as written.

## Known Stubs

None.

## Threat Flags

None beyond the plan's threat model. New attack surface is the startup hook that can send email; it is the planned T-261220-03 / T-261220-05 item.

## Notes for the user

- **Add `PIPELINE_CATCH_UP=false` to your local `packages/api/.env`** (I did not read or edit `.env`). The startup catch-up is on by default as decided, so a local `npm run start:dev` after 11:00 UTC with a seeded database and real SES credentials would email the seeded subscribers (threat T-261220-05).
- Out of scope items were left untouched as agreed: no logging changes (EmailService params, tracking access_token console.log, subscriber/subscription logs, stray console.log) and nothing in `~/Git/personal/vps-iac`.
- Known and accepted (from the plan): if Prepare could not draft a newsletter that has subscribers, Send's own fallback runs Prepare once more in draft-only-missing mode.

## Self-Check: PASSED

- Commits 922d7bb, 7f01c58, 5054fa5 exist on `fix/oom-prepare-pipeline` (`git log` checked).
- All files listed under `key-files.created` exist.
- `git status` shows no tracked or untracked changes besides this task directory.
