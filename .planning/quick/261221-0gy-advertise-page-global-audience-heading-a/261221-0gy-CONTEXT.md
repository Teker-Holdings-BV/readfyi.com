# Quick Task 261221-0gy: /advertise page — global audience heading and open rate / CTR stats - Context

**Gathered:** 2026-12-21
**Status:** Ready for planning

<domain>
## Task Boundary

In the www package's /advertise page (packages/www/src/app/advertise/page.tsx and the TimezoneMap component):

1. Remove the line "X of Y readers have no known timezone and aren't on the map".
2. Change the heading "Where our readers are" to "A truly global audience".
3. Below the map, add two static numbers that use the same count-up as the subscribe pages' reader count (packages/www/src/app/components/ReaderCount.tsx), but with a larger font:
   - Open rate: 35.76%
   - CTR: 4.07%

</domain>

<decisions>
## Implementation Decisions

### Caption
- Remove ONLY the unplaced-readers note from the map's <figcaption>. Keep the zoom hint ("Drag to move · pinch, double-click or Ctrl/⌘ + scroll to zoom").
- Remove the code that only existed to feed that note (e.g. unused `unplaced` / `total` / `placed` values), but only where it is truly unused afterwards. Tooltip shares are currently computed out of readers on the map (`placed = total - unplaced`): keep that behaviour unchanged.

### Count-up trigger
- The stats start counting when they scroll into view (IntersectionObserver), once. Not on page load.
- prefers-reduced-motion: show the final value right away, no animation (same as ReaderCount).

### Decimals
- Always show 2 decimals while counting: 0.00% → 35.76%. Use tabular digits and reserve the final width so nothing jumps.

### Labels
- Exactly "Open rate" and "CTR".

### Layout & style
- Side by side, big number with a small label below it. They stack on narrow phones.
- Numbers in the accent yellow #ffeb3b, bold, about 3rem on desktop and about 2.25rem on mobile.
- Keep the same "pop" at the end of the count as ReaderCount.

### Footnote
- None. Just the two numbers and labels.

### Reuse
- Extract `useCountUp` (and `prefersReducedMotion`) from ReaderCount.tsx into its own shared file. Add support for decimals and for start-when-visible (e.g. a `start`/`enabled` flag or options object).
- ReaderCount must behave exactly as it does now (integer counting, starts as soon as the value arrives, skips animation when the value was cached on first render, same timing and easing).

### Claude's Discretion
- File and component names (e.g. `hooks/useCountUp.ts`, `components/Stat/…`).
- Where the stat values live (constants in the advertise page are fine; they are static).
- Accessibility details: aria-label with the final value, semantic markup (e.g. <dl> or similar).

</decisions>

<specifics>
## Specific Ideas

- Values are static (hard-coded), NOT from GET /metrics.
- The stats go below the map (after the TimezoneMap figure) on /advertise.
- The site is dark-themed; existing styles are in globals.css and CSS modules.

</specifics>

<canonical_refs>
## Canonical References

- packages/www/src/app/components/ReaderCount.tsx and ReaderCount.module.css (existing count-up)
- packages/www/src/app/components/TimezoneMap/TimezoneMap.tsx and .module.css (caption)
- packages/www/src/app/advertise/page.tsx

</canonical_refs>
