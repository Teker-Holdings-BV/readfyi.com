# Daily flow: prepare → send

There are two daily jobs, both `@nestjs/schedule` crons in `packages/api` running in the `Europe/Amsterdam` time zone. The schedule is in `src/common/schedule.ts`.

| Job | When | Service | What it does |
|---|---|---|---|
| **Prepare** | 10:00 | `PreparePipelineService.prepare` | Runs three sub-pipelines in order: **Scrape → Cleanup → Score** |
| **Send** | 12:00 | `NewsletterSenderService.sendNewsletters` | Ranks the scored articles and emails each newsletter |

The gap between Prepare and Send is reserved for editorial changes before the issue goes out.

You can run each job or sub-pipeline by hand from `packages/api`: `npm run pipeline:prepare | pipeline:scrape | pipeline:cleanup | pipeline:score [-- --limit N] | pipeline:send [-- --dry-run]`. Without `--dry-run`, `pipeline:send` emails real subscribers.

```mermaid
flowchart TD
    subgraph PREPARE["10:00 Prepare job · PreparePipelineService.prepare"]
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
            J2["ONE Jev request per article, with limited concurrency<br/>state: title, source, content (first ~4,000 chars)<br/>questions per missing newsletter:<br/>relevance Score (avatar, 10 levels)<br/>value Score (reader level, 10 levels: 101 → exceptional)"]
            JEV(["TypeSafe Jev API<br/>POST /v1/systemone · jev-latest"])
            J3[("INSERT INTO article_scores<br/>relevance and value = score / 9 × 100 (not rounded)<br/>plus confidence, probabilities, model")]
            J4["A failed article stays unscored<br/>and is retried on the next run"]
            J0 -- yes --> J1 --> J2 --> J3
            J0 -- no --> JX
            AV -. "instructions" .-> J2
            J2 <-.-> JEV
            J2 -. "error" .-> J4
        end

        SCRAPE -- "then, even if Scrape failed" --> CLEANUP
        CLEANUP -- "then, even if Cleanup failed" --> SCORE
    end

    GAP["10:00 → 12:00<br/>reserved for editorial changes (future)"]

    subgraph SEND["12:00 Send job · NewsletterSenderService.sendNewsletters"]
        N0["For each newsletter in NewsletterEnum"]
        N1["Load active subscribers<br/>none → skip this newsletter"]
        N2["findTopForNewsletter: join articles + article_scores<br/>scored for this newsletter AND scraped in the last 24h<br/>(each article is eligible for exactly one issue)"]
        N3["rank = relevance × value / 100 × 0.5^(ageMinutes / 2880)<br/>age = publishedAt ?? scrapedAt<br/>sort by rank, newer first on a tie; take the top 10"]
        N4{"Any articles?"}
        N5["Send via SES, about 14 per second<br/>one-click unsubscribe headers"]
        N6["Log an error and skip this newsletter"]
        SUBS(["Subscribers' inboxes"])
        N0 --> N1 --> N2 --> N3 --> N4
        N4 -- yes --> N5 --> SUBS
        N4 -- no --> N6
    end

    PREPARE --> GAP --> SEND
```

## Notes

- **Independent sub-pipelines:** Prepare runs Scrape, Cleanup and Score in sequence, and each starts when the previous one finishes. If a step throws, the error is logged and the next step still runs. For example, Score can still score yesterday's leftovers when Scrape failed. A second Prepare run that starts while one is still running is skipped.
- **Adding a newsletter:** add it to `NewsletterEnum` and add its avatar to `NEWSLETTER_AVATARS`. No migration is needed. Existing articles have no score row for the new newsletter, so the next Prepare run scores them.
- **No repeats, without tracking:** Send only considers articles scraped in the last 24h, i.e. by the latest Prepare run. Each URL is scraped once, so every article is eligible for exactly one issue. Sent articles are not stored. Articles published between 10:00 and 12:00 are first scraped the next morning, so they still get their one chance.
- **No random fallback:** if scoring fails, Send uses only what was already scored, and a newsletter with nothing scored is skipped.
