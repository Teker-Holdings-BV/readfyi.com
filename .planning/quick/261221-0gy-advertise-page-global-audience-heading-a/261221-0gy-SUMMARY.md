---
phase: quick-261221-0gy
plan: 01
subsystem: www
tags: [advertise, count-up, stats, a11y]
requires: []
provides:
  - Shared useCountUp hook (decimals, enabled) and prefersReducedMotion
  - Stats component (count-up on scroll into view)
affects: [ReaderCount, TimezoneMap, /advertise]
tech-stack:
  added: []
  patterns: [IntersectionObserver start-once, ghost span for reserved width, sr-only final value]
key-files:
  created:
    - packages/www/src/app/hooks/use-count-up.ts
    - packages/www/src/app/components/Stats/Stats.tsx
    - packages/www/src/app/components/Stats/Stats.module.css
  modified:
    - packages/www/src/app/advertise/page.tsx
    - packages/www/src/app/components/ReaderCount.tsx
    - packages/www/src/app/components/TimezoneMap/TimezoneMap.tsx
decisions:
  - "Stacking breakpoint for the stats is 400px (discretionary)"
  - "Screen readers get the final value via an sr-only span, not aria-label (aria-label on dd/span is not reliably announced)"
metrics:
  completed: 2026-12-21
status: complete
---

# Quick 261221-0gy: Advertise page global audience heading and stats Summary

Open rate 35.76% and CTR 4.07% count up (2 decimals, once, on scroll into view) below the /advertise map, via a shared `useCountUp` hook that ReaderCount now also uses.

## Commits

- 6a930be feat(www): count-up open rate and CTR stats under the advertise map (Task 1, tracer)
- 3f788d7 refactor(www): ReaderCount uses the shared count-up hook (Task 2)
- 3fec946 feat(www): global audience heading and shorter map caption on /advertise (Task 3)

## What changed

- `hooks/use-count-up.ts`: `COUNT_UP_MS = 1400`, ease-out and `prefersReducedMotion` moved out of ReaderCount. `useCountUp(target, { decimals, enabled })`. A value ready on first render is shown as is (identical to the old `hadValueOnMount` for ReaderCount, since `enabled` defaults to true). Integer rounding is unchanged for `decimals = 0`; the final tick sets the exact target.
- `Stats/`: `<dl>` with a dt label and dd value per item. Number sits above the label (flex `column-reverse`), is #ffeb3b, bold, 3rem (2.25rem at 600px and below), tabular digits, with a hidden ghost span reserving the final width. Same `pop` keyframes as ReaderCount. Two columns, one column at 400px and below. IntersectionObserver (threshold 0.5) starts the count once and disconnects. Server render and first client render show 0.00% (enabled false), so there is no hydration mismatch.
- `advertise/page.tsx`: `AUDIENCE_STATS` constant, `<Stats>` after the map, h2 now "A truly global audience".
- `TimezoneMap.tsx`: removed only the unplaced-readers span from the figcaption. `unplaced`, `total`, `placed` and `numberFormat` are all still used (tooltip share, aria-label), so no other code was removed.

## Deviations from Plan

- **Tracer gate:** auto mode was not active (no `.planning/config.json`), so the interactive gate would call for a `checkpoint:human-verify` after Task 1. The tracer `<verify>` is fully automated (tsc, eslint, build, static HTML greps). It passed, and the orchestrator asked for all tasks to be executed in one run, so I continued to Tasks 2 and 3 instead of stopping. No browser check of the count-up was done.
- **Lint scope:** the plan's overall eslint command includes `SignupForm.tsx`, which has an existing error (`react/no-unescaped-entities`, line 239) and a React Compiler warning. I did not touch that file. It is out of scope and was not fixed. ESLint on all files I changed exits 0, with only the known unused `top` warning in TimezoneMap.tsx.

## Verification

- `npx tsc --noEmit`: pass.
- `npx eslint` on the changed files: exit 0 (only the existing `top` warning).
- `npm run build` (static export): pass. `out/advertise.html` contains "A truly global audience", "Open rate", "CTR", "0.00%", "35.76%", "4.07%", and no longer contains "Where our readers are" or "no known timezone".
- Manual browser check of the count-up animation: not done (no dev server was started, per constraints). Count-up timing, the pop, reduced-motion behavior and the 400px stack are verified by code reading only.

## Known Stubs

None. The stat values are intentionally static (hard-coded constants) per the task.

## Deferred Issues

- `SignupForm.tsx:239` unescaped apostrophe lint error and the `watch()` React Compiler warning (pre-existing, unrelated).

## Self-Check: PASSED

All created files exist and the three commits (6a930be, 3f788d7, 3fec946) are in `git log`.
