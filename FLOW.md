# Daily flow: prepare → send

There are three daily jobs, all `@nestjs/schedule` crons in `packages/api` running in UTC (the code only deals with UTC). The schedule is in `src/common/schedule.ts`.

| Job | When | Service | What it does |
|---|---|---|---|
| **Verification reminder** | 08:00 UTC | `VerificationReminderService.sendReminders` | Emails people who signed up 24-48 hours before 08:00 UTC and have not confirmed yet |
| **Prepare** | 09:00 UTC | `PreparePipelineService.prepare` | Runs four sub-pipelines in order: **Scrape → Cleanup → Score → Draft** |
| **Send** | 11:00 UTC | `NewsletterSenderService.sendNewsletters` | Emails today's drafted issue for each newsletter |

The gap between Prepare and Send is reserved for editorial changes before the issue goes out.

You can run Prepare, each of its sub-pipelines and Send by hand from `packages/api`: `npm run pipeline:prepare | pipeline:scrape | pipeline:cleanup | pipeline:score [-- --limit N] | pipeline:draft | pipeline:send [-- --dry-run]`. `pipeline:send -- --dry-run` prints today's drafted issues without sending anything. Without `--dry-run`, `pipeline:send` emails real subscribers. The verification reminder has no manual command.

```mermaid
flowchart TD
    subgraph REMINDER["08:00 UTC Verification reminder job · VerificationReminderService.sendReminders"]
        VR1["Load the recipients: not confirmed,<br/>signed up 24-48h before 08:00 UTC,<br/>at least one active newsletter"]
        VR2["Send one email each via SES, about 14 per second<br/>a failed send is logged, not retried"]
        VR3["Stop the run"]
        VR1 --> VR2
        VR2 -- "account-level SES error" --> VR3
    end

    subgraph PREPARE["09:00 UTC Prepare job · PreparePipelineService.prepare"]
        direction TB

        subgraph SCRAPE["1. Scrape · ArticleScraperService.scrape"]
            CSV[("src/assets/sources.csv")]
            S1["Load the source catalog<br/>keep enabled = true AND paywall = none"]
            S2["Fetch the RSS/Atom feeds, 3 at a time<br/>15 s timeout, 5 MB body limit (larger feeds are aborted)<br/>a failed or oversized feed is logged and skipped<br/>one log line when each feed starts and ends"]
            S3["Per feed, as soon as it loads:<br/>keep items published in the last 48h<br/>plus undated items; dedupe by URL"]
            S4["Drop URLs already in articles (SQL lookup)"]
            S5["Check each link; drop dead ones (404/5xx)"]
            S6[("INSERT INTO articles ... ON CONFLICT DO NOTHING<br/>url, title, full feed text,<br/>source, publishedAt, scrapedAt<br/>then the feed's items are released")]
            CSV --> S1 --> S2 --> S3 --> S4 --> S5 --> S6
        end

        subgraph CLEANUP["2. Cleanup · ArticlesService.deleteExpiredArticles"]
            C1[("DELETE FROM articles<br/>scraped more than 30 days ago<br/>(their article_scores rows are deleted with them)")]
        end

        subgraph SCORE["3. Score · ArticleScoringService.scoreUnscoredArticles"]
            J0{"Is JEV_API_KEY set?"}
            JX["Log an error and score nothing"]
            J1["Find articles missing an article_scores row<br/>for any active newsletter (ids fixed at the start of the run)<br/>load them 50 at a time, content cut to the first ~4,000 chars"]
            AV[["NEWSLETTER_AVATARS<br/>@readfyi/shared"]]
            J2["ONE Jev request per article, with limited concurrency<br/>state: title, source, content (first ~4,000 chars)<br/>questions per missing newsletter:<br/>relevance Score (avatar, 10 levels)<br/>value Score (reader level, 10 levels: 101 → exceptional)<br/>clickAppeal Score (title pull in an inbox, 10 levels: no pull → irresistible)"]
            JEV(["TypeSafe Jev API<br/>POST /v1/systemone · jev-latest"])
            J3[("INSERT INTO article_scores<br/>relevance, value and clickAppeal = score / 9 × 100 (not rounded)<br/>plus confidence, probabilities, model")]
            J4["A failed article stays unscored<br/>and is retried on the next run"]
            J0 -- yes --> J1 --> J2 --> J3
            J0 -- no --> JX
            AV -. "instructions" .-> J2
            J2 <-.-> JEV
            J2 -. "error" .-> J4
        end

        subgraph DRAFT["4. Draft · IssuesService.draftIssues"]
            D0["For each newsletter in NewsletterEnum<br/>(one failing never stops the others)"]
            D1{"Already sent today?<br/>(catch-up and Send fallback: or already drafted?)"}
            D2["Leave it untouched"]
            D3["findTopForNewsletter: join articles + article_scores<br/>scored for this newsletter AND scraped in the last 24h<br/>(each article is eligible for exactly one issue)<br/>also reads clickAppeal and the first ~4,000 chars of content"]
            D4["rank = relevance × value / 100 × 0.5^(ageMinutes / 2880)<br/>age = publishedAt ?? scrapedAt<br/>sort by rank, newer first on a tie; take the top 10"]
            D5{"Any articles?"}
            D6["Log an error, create no row"]
            DW0["Code picks the 3 articles with the highest clickAppeal<br/>(NULL lowest, ties by issue rank, filled from issue order)"]
            DK{"Is ANTHROPIC_API_KEY set?"}
            DW1["ONE Claude Haiku 5.5 request per newsletter (effort medium, structured JSON)<br/>system: avatar (label, goals, pains, tone, voice) + rules<br/>user: the 10 articles as untrusted, escaped data<br/>out: 3 subject parts (text only; whole subject 60-75 chars) + 10 summaries (350-500 chars)"]
            CLAUDE(["Anthropic API<br/>messages.parse · claude-haiku-5-5"])
            DW2{"Valid output?<br/>(API error, refusal, max_tokens,<br/>bad JSON or format = retry once)"}
            D7["title = 'text 1, text 2, text 3' (built by code)<br/>markdown: per article a bold linked title + summary,<br/>blank line between, sign-off. No intro, no list"]
            D7F["Fallback: log an error, writer = fallback<br/>title = the UTC day, e.g. Saturday, December 19, 2026<br/>markdown: bold linked titles only, no summaries, sign-off"]
            D8[("INSERT or UPDATE issues<br/>(newsletter, issueDate = UTC day): title + markdown<br/>overwrites an unsent draft")]
            D0 --> D1
            D1 -- yes --> D2
            D1 -- no --> D3 --> D4 --> D5
            D5 -- no --> D6
            D5 -- yes --> DW0 --> DK
            DK -- yes --> DW1 --> DW2
            DK -- no --> D7F
            DW2 -- yes --> D7 --> D8
            DW2 -- "no, after the 2nd attempt" --> D7F --> D8
            AV -. "reader profile" .-> DW1
            DW1 <-.-> CLAUDE
        end

        SCRAPE -- "then, even if Scrape failed" --> CLEANUP
        CLEANUP -- "then, even if Cleanup failed" --> SCORE
        SCORE -- "then, even if Score failed" --> DRAFT
    end

    GAP["09:00 → 11:00 UTC<br/>reserved for editorial changes: edit issues.markdown"]

    subgraph SEND["11:00 UTC Send job · NewsletterSenderService.sendNewsletters"]
        N0["For each newsletter in NewsletterEnum"]
        N1["Load active subscribers<br/>none → skip this newsletter"]
        N2["Load today's issue (UTC day)"]
        NF["Any newsletter with subscribers but no issue?<br/>run Prepare ONCE for this Send run, drafting only the missing issues<br/>(waits for a Prepare run that is already in progress), then load them again"]
        N3{"Issue found and not sent yet?"}
        N4["Log and skip this newsletter"]
        N5["Render markdown → plain text + HTML<br/>(raw HTML escaped)<br/>+ header links: Subscribe | Advertise | View online<br/>+ per-recipient unsubscribe footer"]
        N6["Send via SES, about 14 per second<br/>subject = issue title<br/>one-click unsubscribe headers"]
        N7[("UPDATE issues SET sentAt = now()<br/>right after the first successful email")]
        SUBS(["Subscribers' inboxes"])
        N0 --> N1 --> N2 --> NF --> N3
        N3 -- no --> N4
        N3 -- yes --> N5 --> N6 --> SUBS
        N6 -- "first email sent" --> N7
    end

    API["API · public, sent issues only<br/>GET /newsletters/:newsletter/issues (newest first)<br/>GET /newsletters/:newsletter/issues/:date (with previous and next)<br/>(drafts and missing issues → 404)"]
    WEB["readfyi.com · Cloudflare Worker + edge cache (packages/www/worker)<br/>/newsletters/:newsletter/issues (archive)<br/>/newsletters/:newsletter/issues/:date (issue page)<br/>/sitemap.xml (static URLs + every archive and issue)"]
    READERS(["Readers and search engines"])

    PREPARE --> GAP --> SEND
    D8 -. "issues" .-> N2
    N7 -. "makes the issue public" .-> API
    API -. "read on a cache miss or refresh" .-> WEB
    WEB --> READERS
```

## Public issue pages

Every sent issue is a web page, rendered by a Cloudflare Worker from the public API. The rest of readfyi.com stays a static export. Details for developers are in [`packages/www/README.md`](packages/www/README.md).

- **URLs:** `https://readfyi.com/newsletters/:newsletter/issues/:date` (the UTC day, `YYYY-MM-DD`), the archive at `/newsletters/:newsletter/issues`, and `/sitemap.xml`, which lists both without a site deploy.
- **Corrections:** edit `issues.title` or `issues.markdown` in the database after sending; the email is not sent again. While the API is up, the page shows the change within 1 hour: a cached copy is fresh for 25 minutes, then served while it refreshes, up to 55 minutes, and a browser keeps it for 5 more.
- **404:** an unknown newsletter, a role page such as `media-buyer`, an invalid date, a draft or a missing day get the site's 404 page. It is never cached at the edge, so today's issue is visible as soon as it is sent.
- **API down:** a cached copy is still served, for up to 7 days. Without one the answer is 503 with `no-store`, and the page works again as soon as the API is back. The cache is per Cloudflare data center and may drop copies earlier.

## Recovering from a crash or restart

The crons live in memory: if the API is down or restarting at 08:00, 09:00 or 11:00 UTC, that run is missed. A missed reminder run is skipped for good: those people get no reminder, because the next day's window starts where the missed one ended. Two things make up for a missed Prepare. Nothing makes up for a missed Send automatically:

- **Startup catch-up** (`PipelineCatchUpService`, decision in `src/pipeline/catch-up.ts`). When the API starts, it runs in the background and never delays or fails startup:
  - before 09:00 UTC: nothing.
  - from 09:00: if a newsletter has no issue today, run Prepare, drafting only the missing issues.
  - it never runs Send, so a restart can't email subscribers. From 11:00, unsent issues are only logged as a warning. To send them that day, run `npm run pipeline:send`; otherwise that day's issue is skipped.
  - `PIPELINE_CATCH_UP=false` turns it off. The manual scripts (`pipeline:*`, `scrape:heap`) set it; set it in a local `.env` too to avoid paid API calls on startup.
- **Send fallback:** a Send run that finds a newsletter (with subscribers) without today's issue runs Prepare once, drafting only the missing issues, before sending.

If an issue can never be drafted (e.g. nothing was scored), each restart after 09:00 runs Prepare again, including the paid Jev scoring calls.

**Memory:** Prepare must fit in the container's heap (512 MB container, so a ~259 MB heap). Scrape keeps only 3 feeds in memory at a time, with each feed body limited to 5 MB, and Score loads 50 articles at a time. `NODE_ENV=development npm run scrape:heap` (in `packages/api`, against the local database) runs the real Scrape, prints the peak heap and fails above 200 MB.

## Notes

- **Verification reminder:** the window is fixed to 08:00 UTC, whatever time the run actually happens: signups from 48 to 24 hours before it. Nothing is saved about sent reminders, so two API instances would each send one. People who removed all their newsletters are skipped.
- **Four independent sub-pipelines:** Prepare runs Scrape, Cleanup, Score and Draft in sequence, and each starts when the previous one finishes. If a step throws, the error is logged and the next step still runs. For example, Score can still score yesterday's leftovers when Scrape failed, and Draft still drafts from whatever is already scored. A 09:00 run that starts while a Prepare run is still in progress is skipped; the catch-up and the Send fallback wait for the run in progress instead of starting a second one.
- **clickAppeal picks the subject articles, not the ranking:** the 3 articles with the highest clickAppeal among an issue's 10 form the subject line (ranking ignores it). Rows scored before it was added have NULL (counted lowest) and are not rescored.
- **Subject emojis are off** since 2026-12-24, while open rates are investigated. The code is commented out and marked `EMOJI OFF` in `src/issues/issue-writer.ts`.
- **Claude writes the subject and summaries:** one `claude-haiku-5-5` request per newsletter needs `ANTHROPIC_API_KEY` (next to `JEV_API_KEY`). The code, not Claude, chooses the 3 subject articles and assembles the exact subject; it validates Claude's output (indices, counts, no emoji, no ALL CAPS or `!`). The whole subject must be 60-75 characters: a subject outside that range is retried once, and kept with a warning if the retry misses too. Summaries outside 350-500 characters are accepted with a warning. A failed request is retried once; after that (or without a key) the issue is drafted anyway with the date title and linked titles without summaries, and the Draft summary shows `writer: fallback`. Summaries are fully escaped in markdown, so they cannot inject links or HTML.
- **The issue day is the UTC calendar day.** Draft (09:00) and Send (11:00) run on the same UTC day. The subject (title) has no date; the `issueDate` column and the public URL carry the day. Only the fallback title (e.g. `Saturday, December 19, 2026`) is a date, computed in UTC so it matches the URL.
- **Editorial changes:** edit `issues.markdown` between 09:00 and 11:00 UTC and Send emails your version. Re-running the 09:00 Prepare (or `npm run pipeline:draft`) overwrites an unsent issue, including manual edits. The catch-up and the Send fallback only draft missing issues, so they never overwrite an edit. A sent issue is never touched.
- **Re-running Send never double-sends:** Send skips an issue whose `sentAt` is set, and sets `sentAt` right after the first successful email. That also publishes the issue's web page, so the email's "View online" link works within seconds. If the API crashes midway, the remaining subscribers miss that issue, because a second Send skips it.
- **Adding a newsletter:** add it to `NewsletterEnum` and add its avatar to `NEWSLETTER_AVATARS`. No migration is needed. Existing articles have no score row for the new newsletter, so the next Prepare run scores them.
- **No repeats, without tracking:** Draft only considers articles scraped in the last 24h, i.e. by the latest Prepare run. Each URL is scraped once, so every article is eligible for exactly one issue. Issues store markdown only (no article references), so they outlive the 30-day article cleanup. Articles published between 09:00 and 11:00 UTC are first scraped the next morning, so they still get their one chance.
- **No random fallback:** if scoring fails, Draft uses only what was already scored. A newsletter with nothing scored gets no issue (an error is logged). Send then runs Prepare once to try again, and skips that newsletter if there is still no issue.
