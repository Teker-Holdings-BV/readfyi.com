# Daily flow: prepare → send

There are two daily jobs, both `@nestjs/schedule` crons in `packages/api` running in UTC (the code only deals with UTC). The schedule is in `src/common/schedule.ts`.

| Job | When | Service | What it does |
|---|---|---|---|
| **Prepare** | 09:00 UTC | `PreparePipelineService.prepare` | Runs four sub-pipelines in order: **Scrape → Cleanup → Score → Draft** |
| **Send** | 11:00 UTC | `NewsletterSenderService.sendNewsletters` | Emails today's drafted issue for each newsletter |

The gap between Prepare and Send is reserved for editorial changes before the issue goes out.

You can run each job or sub-pipeline by hand from `packages/api`: `npm run pipeline:prepare | pipeline:scrape | pipeline:cleanup | pipeline:score [-- --limit N] | pipeline:draft | pipeline:send [-- --dry-run]`. `pipeline:send -- --dry-run` prints today's drafted issues without sending anything. Without `--dry-run`, `pipeline:send` emails real subscribers.

```mermaid
flowchart TD
    subgraph PREPARE["09:00 UTC Prepare job · PreparePipelineService.prepare"]
        direction TB

        subgraph SCRAPE["1. Scrape · ArticleScraperService.scrape"]
            CSV[("src/assets/sources.csv")]
            S1["Load the source catalog<br/>keep enabled = true AND paywall = none"]
            S2["Fetch all RSS/Atom feeds in parallel<br/>a failed feed is logged and skipped"]
            S3["Keep items published in the last 48h<br/>plus undated items; dedupe by URL"]
            S4["Drop URLs already in articles"]
            S5["Check each link; drop dead ones (404/5xx)"]
            S6[("INSERT INTO articles<br/>url, title, full feed text,<br/>source, publishedAt, scrapedAt")]
            CSV --> S1 --> S2 --> S3 --> S4 --> S5 --> S6
        end

        subgraph CLEANUP["2. Cleanup · ArticlesService.deleteExpiredArticles"]
            C1[("DELETE FROM articles<br/>scraped more than 30 days ago<br/>(their article_scores rows are deleted with them)")]
        end

        subgraph SCORE["3. Score · ArticleScoringService.scoreUnscoredArticles"]
            J0{"Is JEV_API_KEY set?"}
            JX["Log an error and score nothing"]
            J1["Find articles missing an article_scores row<br/>for any active newsletter"]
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
            D1{"Already sent today?"}
            D2["Leave it untouched"]
            D3["findTopForNewsletter: join articles + article_scores<br/>scored for this newsletter AND scraped in the last 24h<br/>(each article is eligible for exactly one issue)"]
            D4["rank = relevance × value / 100 × 0.5^(ageMinutes / 2880)<br/>age = publishedAt ?? scrapedAt<br/>sort by rank, newer first on a tie; take the top 10"]
            D5{"Any articles?"}
            D6["Log an error, create no row"]
            D7["Write markdown: intro,<br/>numbered list of up to 10 links, sign-off<br/>title = the UTC day, e.g. Saturday, December 19, 2026"]
            D8[("INSERT or UPDATE issues<br/>(newsletter, issueDate = UTC day): title + markdown<br/>overwrites an unsent draft")]
            D0 --> D1
            D1 -- yes --> D2
            D1 -- no --> D3 --> D4 --> D5
            D5 -- no --> D6
            D5 -- yes --> D7 --> D8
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
        N3{"Issue found and not sent yet?"}
        N4["Log and skip this newsletter"]
        N5["Render markdown → plain text + HTML<br/>(raw HTML escaped)<br/>+ per-recipient unsubscribe footer"]
        N6["Send via SES, about 14 per second<br/>subject = issue title<br/>one-click unsubscribe headers"]
        N7[("UPDATE issues SET sentAt = now()<br/>after at least one email was sent")]
        SUBS(["Subscribers' inboxes"])
        N0 --> N1 --> N2 --> N3
        N3 -- no --> N4
        N3 -- yes --> N5 --> N6 --> SUBS
        N6 --> N7
    end

    API["GET /newsletters/:newsletter/issues/:date<br/>public, sent issues only<br/>(drafts and missing issues → 404)"]

    PREPARE --> GAP --> SEND
    D8 -. "issues" .-> N2
    N7 -. "makes the issue public" .-> API
```

## Notes

- **Four independent sub-pipelines:** Prepare runs Scrape, Cleanup, Score and Draft in sequence, and each starts when the previous one finishes. If a step throws, the error is logged and the next step still runs. For example, Score can still score yesterday's leftovers when Scrape failed, and Draft still drafts from whatever is already scored. A second Prepare run that starts while one is still running is skipped.
- **clickAppeal is stored, not used yet:** it does not affect ranking. It is meant for picking the most clickable picks of an issue later (e.g. for the subject line). Rows scored before it was added have NULL and are not rescored.
- **The issue day is the UTC calendar day.** Draft (09:00) and Send (11:00) run on the same UTC day. The title (e.g. `Saturday, December 19, 2026`) is computed in UTC, so it always matches the day in the public URL.
- **Editorial changes:** edit `issues.markdown` between 09:00 and 11:00 UTC and Send emails your version. Re-running Draft (or Prepare) overwrites an unsent issue, including manual edits. A sent issue is never touched.
- **Re-running Send never double-sends:** Send skips an issue whose `sentAt` is set, and sets `sentAt` after sending at least one email.
- **Adding a newsletter:** add it to `NewsletterEnum` and add its avatar to `NEWSLETTER_AVATARS`. No migration is needed. Existing articles have no score row for the new newsletter, so the next Prepare run scores them.
- **No repeats, without tracking:** Draft only considers articles scraped in the last 24h, i.e. by the latest Prepare run. Each URL is scraped once, so every article is eligible for exactly one issue. Issues store markdown only (no article references), so they outlive the 30-day article cleanup. Articles published between 09:00 and 11:00 UTC are first scraped the next morning, so they still get their one chance.
- **No random fallback:** if scoring fails, Draft uses only what was already scored. A newsletter with nothing scored gets no issue (an error is logged), and Send then skips that newsletter.
