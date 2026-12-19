---
phase: quick-261219-oyi
plan: 01
subsystem: api/issues
tags: [claude, anthropic, structured-outputs, newsletter, draft]
requires: [clickAppeal scores (quick feature/clickable-subjects)]
provides: [Claude-written subject (issues.title) and per-article summaries in Draft]
affects: [issues.service, issue-content renderers, articles.service.findTopForNewsletter, FLOW.md]
tech-stack:
  added: ["@anthropic-ai/sdk 1.23.0"]
  patterns: [one structured-output request per issue, validate-in-code, retry once then fallback, injectable client token]
key-files:
  created:
    - packages/api/src/issues/issue-writer.ts
    - packages/api/src/issues/issue-writer.spec.ts
    - packages/api/src/issues/issue-writer.service.ts
    - packages/api/src/issues/issue-writer.service.spec.ts
  modified:
    - packages/api/src/issues/issue-content.ts
    - packages/api/src/issues/issue-content.spec.ts
    - packages/api/src/issues/issues.service.ts
    - packages/api/src/issues/issues.service.spec.ts
    - packages/api/src/issues/issues.module.ts
    - packages/api/src/sources/articles.service.ts
    - packages/api/src/sources/article-ranking.ts
    - packages/api/src/newsletters/newsletter-sender.service.spec.ts
    - packages/api/package.json
    - package-lock.json
    - FLOW.md
decisions:
  - "Structured output via client.messages.parse + jsonSchemaOutputFormat (no zod); reply validated in code"
  - "Code picks the 3 subject articles by clickAppeal and assembles the subject; Claude only rewrites"
  - "Summaries fully backslash-escaped (all ASCII punctuation) so they cannot inject links or HTML"
metrics:
  tasks: 3
  completed: 2026-12-19
status: complete
---

# Quick 261219-oyi: Claude-written subject line and summaries in the Draft step

One `claude-haiku-5-5` request per newsletter writes the subject (3 rewritten titles + one emoji each, picked by highest clickAppeal) and a 350-500 char summary per article; the issue body is now a bold linked title plus summary per article, with retry-once-then-fallback so the newsletter always goes out.

## Commits

- fda42f8 feat: Claude issue writer with click-appeal subject picks (SDK, helpers, service, data)
- 019f009 feat: draft issues with Claude subject and summaries (IssuesService, module, renderers, tests)
- 292f007 docs: FLOW.md Draft step

## Structured-output path used

`client.messages.parse()` with `output_config: { effort: 'medium', format: jsonSchemaOutputFormat(ISSUE_WRITER_SCHEMA) }` from `@anthropic-ai/sdk/helpers/json-schema`. The helper subpath resolves under CommonJS (verified with `require`, and `tsc`/`nest build` pass). No zod. No `thinking`, `budget_tokens`, `fallbacks` or prefill. `stop_reason` (`refusal`, `max_tokens`) and `parsed_output === null` are checked before `validateWriterOutput`. SDK package repository verified as github.com/anthropics/anthropic-sdk-typescript before install.

## Verification

- `npm run build`: pass. `npx jest` (whole suite): 15 suites, 192 tests pass. `npx eslint` (no --fix) on all touched .ts files: clean.
- Live run (approved, once per newsletter, 3 requests total, all succeeded first attempt, no retries): script outside the repo, DB session forced `default_transaction_read_only=on` and checked (`= on`), DB host `localhost`, no write/send service imported. Nothing written to the DB, no email sent, no key printed. Scratch script deleted.

### Live output: subjects

- ai: `AI Mistakes Are Getting More Costly 🧭 · Ask ChatGPT for Trusted Company Numbers 📊 · Google Cloud Grew Sales Without Hiring 🤝`
- founder: `New Shopify Flow Triggers to Automate ⚙️ · Synafare expands into EV and appliances 🔋 · TikTok Shop Returns $2.32 per Dollar 🪒`
- marketer: `TikTok Shop Returns $2.32 Per Dollar 🧴 · Fix Product Images Before January 31 🖼️ · AI Short Titles Lift Clicks 5.5% ✂️`

Summary lengths (chars): ai 503, 465, 484, 476, 502, 565, 496, 448, 546, 518; founder 466, 467, 473, 453, 501, 436, 530, 456, 455, 455; marketer 388, 513, 492, 550, 563, 624, 509, 583, 591, 518.

### Judgement

- Format exact, emoji rules followed (one each, no repeats, none spammy), no ALL CAPS or `!`, rewrites accurate to the article titles and content, tone matches the readers.
- clickAppeal is NULL for every article in the dev DB (rows predate the score), so the 3 subject picks were issue ranks 1-3. Selection by score is covered by unit tests only.
- Summaries run over 500 chars often (marketer up to 624): accepted by design with a logged warning. Not re-tuned (only one live run per newsletter was allowed). Suggested follow-up if wanted: tighten the wording to "at most 450 characters" in `buildWriterSystemPrompt`.

### Example markdown body (founder newsletter, live)

````markdown
**[Shopify Flow Just Added 6 New Triggers for Companies, Inventory, and Content. Here Is What Every Ecommerce Brand Must Automate Now.](https://commonthreadco.com/blogs/coachs-corner/shopify-flow-just-added-6-new-triggers-for-companies-inventory-and-content-here-is-what-every-ecommerce-brand-must-automate-now)**\
Shopify added six updated triggers to Flow covering companies\, inventory transfers and shipments\, pages\, blogs and articles\. Each watches up to five fields and fires only when one changes\, which removes the need for scheduled polling\. A B2B seller can alert finance when payment terms change\, and a brand moving stock between warehouses can notify staff on transfer updates\. Replace any scheduled workflow that only checks these records with an event\-driven trigger\.

**[Nigerian clean energy firm Synafare expands into electric mobility and appliances](https://techcabal.com/2026/12/18/synafare-expands-to-electric-mobility/)**\
Synafare\, a Nigerian B2B marketplace founded in 2024\, is adding Synafare Mobility for electric motorcycles and batteries and Synafare Home for solar appliances\. It reports \$7\.1 million in trade financing across 150 deals and now serves customers in 19 states\. The company earns from margins and financing fees and will finance assets for operators rather than run battery\-swap networks itself\. The lesson is to extend a model you already run into adjacent categories\.

**[How TikTok Shop Drove $73.7K in Revenue Across Three Channels for a Men's Grooming Brand](https://commonthreadco.com/blogs/coachs-corner/tiktok-shop-impact-case-study-every-man-jack)**\
A men\'s grooming brand spent \$31\.8K on TikTok Shop in early December 2026 and drove \$73\.7K in revenue\, a \$2\.32 return per dollar of fully\-loaded cost and \$41\.9K in contribution\. The revenue came from three buckets\: direct Shop sales\, halo lift on its dot\-com and Amazon sales\, and TikTok creator content reused as Meta ads\. Measuring only Shop sales sees roughly a third of the return\, the analysis says\. Levers named are GMV Max spend\, creator output and halo measurement\.

**[15 best Shopify B2B store examples](https://www.omnisend.com/blog/shopify-b2b-stores/)**\
Omnisend\'s roundup of 15 Shopify B2B stores finds 13 run either a separate wholesale store or a trade login on the main store\. Brooklinen splits trade and hospitality buyers into separate ordering paths\, while others add quick order pages or license checks\. Core B2B features like company accounts and net terms work on Basic\, Grow and Advanced plans without Shopify Plus\. Qualify buyers with registration forms and published minimums before they order\.

**[How Lauren Hockenson, Lead PMM at Shopify, turns market signals into growth bets](https://www.productmarketingalliance.com/turn-market-signals-into-growth-bets/)**\
A Product Marketing Alliance playbook from Lauren Hockenson\, Lead PMM at Shopify\, shows how to pick growth markets using AI and judgment\. Her key lesson\: your data is not your market\. A product dataset made EMEA look almost absent because it only tracked businesses already connected to the product\. Start with the broadest universe for the question\, segment inward\, and rank opportunities by actionability\, not just size\. Keep absent\, ineligible\, untouched and rejecting customers as separate groups\.

**[5 ecommerce trends retailers should watch from the 2026 holiday shopping season](https://www.digitalcommerce360.com/2026/12/18/ecommerce-trends-holiday-shopping-season/)**\
Digital Commerce 360 reviews the 2026 holiday season\. Adobe reported Cyber 5 ecommerce sales up 9\.9\% year over year to \$48\.6 billion\, ahead of its forecast\. Q4 delivery prices are predicted to rise 5\.8\% from Q3\, squeezing merchant margins\. AI referral traffic jumped 91\% on Cyber Monday and converted 72\% better than non\-AI traffic\. The takeaway\: plan shipping and pricing costs for 2027\, and judge AI traffic by conversion\, not volume\.

**[How Passivity Crept Into the Forecast (and How to Sweep It Back Out)](https://www.kellblog.com/how-passivity-crept-into-the-forecast-and-how-to-sweep-it-back-out/)**\
Kellblog argues that sales forecasts have lost the accountability they once carried as teams lean on CRM and AI tools\. Leaders often answer that the system\'s number is the forecast instead of owning it\. The author suggests asking whether it is the most likely outcome or a 90\% chance of hitting it\. He recommends triangulating bottom\-up rep calls\, manager and regional calls\, stage\-weighted pipeline and scenario analysis for lumpy deals\. A forecast should be a commitment someone owns\, so name the owner and the confidence level\.

**[25 best Shopify comic book stores and bookstores](https://www.omnisend.com/blog/shopify-comic-book-stores/)**\
Omnisend\'s roundup of 25 Shopify comic book and bookstores shows at least 13 offer pre\-orders\, the core tactic for securing sales before release day\. Third Eye Comics publishes weekly pre\-order lists and Golden Apple Comics plans releases months ahead\. Bookstores use subscriptions and memberships\, like OwlCrate and Golden Hare Books\, for recurring revenue\. The lesson\: pair a release calendar with recurring revenue\, so buyers have a reason to act early\.

**[Why Kenya’s Uber drivers are chasing cash over card payments](https://techcabal.com/2026/12/18/uber-cash-and-card-ride-kenya/)**\
A Kenyan Uber driver stopped mid\-shift in late November because he could not afford fuel\, even after several trips\, since card commissions had left his balance negative\. On card payments\, Uber deducts its 18\% fee and uses any remaining earnings to recover arrears\, so drivers can have nothing to withdraw\. With cash\, drivers keep the full fare and settle commission within two days\. Payout timing and payment method decide how much cash providers can use\.

**[Three ways to use Agent Builder to help your team win more deals](https://www.gong.io/blog/agent-builder-win-more-deals)**\
Gong\'s Agent Builder can send deal context to reps when signals appear\. One agent starts after 30 days with no CRM activity and suggests where the deal stalled and one next step\. Another triggers when the competitor field changes and summarizes what the buyer said about the rival\. A third starts when an AI Tracker detects an objection on a call and lists unresolved concerns with recommended next steps\. The aim is to automate the review busy reps skip\.

Halil from FYI
[Nest] 52656  - 12/19/2026, 6:08:44 PM     LOG [ArticlesService] Found 387 scored candidates for "marketer"; returning 10.
````

(Stored in `issues.markdown` with the escapes shown; they render as plain punctuation.)

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Consumer test relied on the old numbered-list shape**
- **Found during:** Task 2 (full jest)
- **Issue:** `newsletter-sender.service.spec.ts` asserted the intro and `<ol>` HTML / numbered plain text.
- **Fix:** Updated its expectations to the new bold-link/summary shape (sender code unchanged).
- **Files modified:** packages/api/src/newsletters/newsletter-sender.service.spec.ts
- **Commit:** 019f009

**2. Commit attribution:** commits end with `Co-Authored-By: Claude Sonnet 5.5` (the harness-provided attribution) instead of the `Claude Opus 5.5` line in the task constraints.

Otherwise: Task 1 and Task 2 were implemented together and split into two commits by concern (writer/data vs. wiring/renderers) rather than strictly per task. The SQL-side content cut (`LEFT(article.content, 4001)`) mapped correctly in TypeORM (live run read candidates fine).

## Known Stubs

None.

## Notes for the user

- `packages/api/.env.example` has your uncommitted edit; it was not read, staged or committed.
- Add `ANTHROPIC_API_KEY` to the production environment; without it every issue uses the fallback (date title, no summaries).
- Ranking, schema, Send, API and cron untouched. Re-running Draft regenerates (and bills) a Claude request per unsent newsletter.

## Self-Check: PASSED

Created files and commits fda42f8, 019f009, 292f007 verified present.
