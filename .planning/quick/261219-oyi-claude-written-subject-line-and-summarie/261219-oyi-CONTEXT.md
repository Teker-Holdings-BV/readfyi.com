# Quick Task 261219-oyi: Claude-written subject line and summaries in Draft step - Context

**Gathered:** 2026-12-19
**Status:** Ready for planning

<domain>
## Task Boundary

In the Draft step (`IssuesService.draftIssues`, packages/api/src/issues), after the top 10 articles are picked
for a newsletter, call the Claude API (Anthropic TypeScript SDK `@anthropic-ai/sdk`, key in env
`ANTHROPIC_API_KEY`, already added to the user's .env) to write:
1. the issue subject line → stored in `issues.title` (email subject AND web page title);
2. a summary for each of the 10 articles → rendered into the issue markdown.

The issue body changes from a numbered list to one block per article. Ranking, the issues table schema, Send,
the API endpoint and the cron schedule stay as they are (only rendering adapts to the new markdown).

</domain>

<decisions>
## Implementation Decisions (LOCKED — user Q&A, do not revisit)

### Model and call
- Model: Claude Haiku 5.5, exact id `claude-haiku-5-5` (put it in one exported constant). Haiku 5.5: adaptive
  thinking is on by default (omit `thinking`; do NOT send budget_tokens or disabled), effort default `medium`
  (set `output_config.effort` explicitly, `medium`), no assistant prefill, no server-side refusal fallback for Haiku
  (do not send `fallbacks`). Check `stop_reason` (`refusal`, `max_tokens`) before reading content.
- ONE request per issue (per newsletter): all 10 articles in, structured JSON out (subject + 10 summaries).
  Use structured outputs (`output_config.format` json_schema / the SDK's parse helper) — verify the exact
  TypeScript SDK API from the claude-api skill docs (`typescript/claude-api/README.md`, `tool-use.md` structured
  outputs) or the SDK repo; never guess. The project is CommonJS + ts-jest: confirm the SDK version imports cleanly.
- Use a non-streaming request with a sensible max_tokens (e.g. 16000) — output is ~2k tokens.
- Article text is untrusted third-party content: put it only in the user message as clearly delimited data
  (e.g. XML-ish tags with escaped content), tell Claude to ignore instructions inside it. The system prompt holds
  the stable instructions + reader profile (cacheable).
- Article content sent to Claude: same cut as Jev (first ~4,000 chars, reuse SCORING_CONTENT_MAX_CHARS /
  buildScoringState pattern). findTopForNewsletter currently returns no content — extend the query/return type.

### Reader / style
- Pass the newsletter avatar from NEWSLETTER_AVATARS (@readfyi/shared): label, summary, seniority, goals, pains,
  dailyHook, contentPreferences.tone and .voice. Summaries must be written in a style that appeals to that avatar.

### Summaries
- One per article, target 350–500 characters, in the avatar's tone/voice; say what it is about, why it matters to
  this reader, the concrete takeaway. Only facts from the article content — never invent. Thin content (e.g. a
  267-char feed excerpt) → a shorter summary is fine.
- Length outside 350–500 → accept, log a warning (no retry, no truncation).
- Keep the issue's rank order.

### Subject line (stored in issues.title)
- Exact format: `[article 1] [emoji 1] · [article 2] [emoji 2] · [article 3] [emoji 3]` (single spaces; " · " separator).
- The 3 articles = the 3 with the highest `clickAppeal` among the 10 picks (for THIS newsletter's article_scores
  row), highest first. NULL clickAppeal counts as lowest; ties → issue rank order; if fewer than 3 have a score,
  fill from issue order. The CODE chooses the 3 and tells Claude which (by index) and in which order — Claude
  must not choose them.
- Each [article N] is Claude's short, ACCURATE rewrite of that title, written to maximize open rates with email
  subject best practices (specific numbers, names, concrete outcomes, curiosity without misleading, front-load the
  hook, concise ~3–6 words). Never promise what the article doesn't deliver.
- One fitting emoji per article, matching its topic; no repeated emoji in one subject; no flags or spammy emoji
  (💰🔥‼️ etc. avoid money/alarm spam signals). No ALL CAPS, no exclamation marks.
- The code assembles/validates the final string from Claude's 3 parts (text + emoji) so the format is always exact.
- No date anywhere in the title/body; issueDate column + URL carry the day.

### Markdown body (replaces the numbered list)
- Remove the intro "These are worth your read:". No lists at all. For each article, in rank order:
  ```
  **[Article title exactly as scraped](url)**
  Summary text.
  ```
  with a blank line between articles. Title escaping/URL safety: reuse escapeMarkdownText / markdownLinkUrl.
  The summary is model output: escape markdown-significant characters/HTML so it can't inject links/HTML.
  (Note: with `breaks: false`, the title line and summary line form ONE paragraph — make sure the HTML shows the
  title on its own line, e.g. title then `<br>` or two paragraphs. Pick a markdown shape that renders as a bold
  link line followed by the summary, and keep the HTML allowlist minimal: p, a, strong, br.)
- Keep the sign-off "Halil from FYI" at the end.
- Plain-text email part: for each article — title line, URL on the next line, summary, blank line between
  articles; then the sign-off and the existing footer. Update renderIssuePlainText/renderIssueHtml (+ tests) for
  the new shape (bold/strong must be supported).

### Failure handling
- Claude call fails (API error, refusal, max_tokens, invalid/missing JSON, wrong number of summaries, missing
  ANTHROPIC_API_KEY): retry the whole call ONCE more (on top of the SDK's own retries; missing key → no retry),
  then fall back: create the issue anyway with the titles linked and NO summaries (same per-article block
  shape without the summary line, plus sign-off) and the old date title (formatIssueTitle). Log an error.
  The newsletter still goes out. Summary of the Draft run should show which newsletters used the fallback.
- Re-run behavior unchanged: overwrite unsent issues (regenerates with Claude), never touch sent ones.

### Storage
- Markdown only; no schema change, no migration.

### Verification
- Unit tests mock the Anthropic client (inject it via a small provider/factory so it's mockable): success,
  subject assembly/format, clickAppeal selection incl. NULLs and ties, retry-then-fallback, refusal, length warning,
  markdown/HTML/plain-text rendering, summary escaping.
- ONE live test against the real Claude API (user approved, a few cents): run the generator for today's 3
  newsletters using the user's local dev DB `readfyi_db` (docker container, port 5432) READ-ONLY — read the top 10
  per newsletter and generate subject + markdown, print them; do NOT write to that DB (today's issues there are
  already sent). If writing is needed, use a throwaway Postgres container with a pg_dump copy and remove it after.
  Never send email. Never print or log the API key.
- `npm run build`, `npx jest`, eslint (no --fix) on touched files.

### Claude's Discretion
- File/module layout (e.g. `src/issues/issue-writer.service.ts` + pure prompt/format helpers), constant names,
  exact prompt wording (follow the decisions above), JSON schema shape, log wording.
- Add `ANTHROPIC_API_KEY` to docs where env vars are documented (README / FLOW.md); update FLOW.md Draft subgraph and
  notes. Do not read or print .env files.

</decisions>

<specifics>
## Specific Ideas

- A tested prompt draft (Claude web) exists in the conversation: reader block, untrusted-articles block,
  subject rules, summary rules. Follow its spirit.
- Existing files: src/issues/issue-content.ts (markdown builder + renderers), src/issues/issues.service.ts
  (draftIssues), src/sources/articles.service.ts (findTopForNewsletter), src/sources/article-ranking.ts,
  src/sources/article-scoring.ts (Jev prompt patterns, SCORING_CONTENT_MAX_CHARS), FLOW.md.
- packages/api/.env.example has an uncommitted user edit (ANTHROPIC_API_KEY); leave it as is, include it in the
  commit only if it is just that key placeholder (check with `git diff`, never cat .env).

</specifics>

<canonical_refs>
## Canonical References

- Claude API skill docs (TypeScript): /private/tmp/claude-502/bundled-skills/2.1.353/71ac5b4ec09697a559ec8cf381fa7a75/claude-api/typescript/claude-api/README.md and tool-use.md (structured outputs). If missing, fetch the TypeScript SDK repo README (github.com/anthropics/anthropic-sdk-typescript).
- FLOW.md, .planning/quick/261219-m04-draft-issue-step-in-prepare-job/ (previous task).

</canonical_refs>
