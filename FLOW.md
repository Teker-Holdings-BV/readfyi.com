# Daily flow: ingestion → scoring → email

All jobs are `@nestjs/schedule` crons in `packages/api`, running in the `Europe/Amsterdam` time zone.
You can run each step by hand: `npm run pipeline:scrape | pipeline:score [-- --limit N] | pipeline:send [-- --dry-run]`.

```mermaid
flowchart TD
    subgraph SCRAPE["10:00 Scrape · ArticleScraperService.scrape"]
        CSV[("src/assets/sources.csv")]
        S1["Load the source catalog<br/>keep enabled = true AND paywall = none"]
        S2["Fetch all RSS/Atom feeds in parallel<br/>a failed feed is logged and skipped"]
        S3["Keep items published in the last 48h<br/>plus undated items; dedupe by URL"]
        S4["Drop URLs already in articles"]
        S5["Check each link; drop dead ones (404/5xx)"]
        S6[("INSERT INTO articles<br/>url, title, full feed text,<br/>source, publishedAt, scrapedAt")]
        C1["Cleanup · ArticlesService.deleteExpiredArticles<br/>delete articles scraped more than 30 days ago<br/>(their article_scores rows are deleted with them)<br/>a failure is logged; the scrape still counts"]
        CSV --> S1 --> S2 --> S3 --> S4 --> S5 --> S6 --> C1
    end

    subgraph SCORE["11:00 Score · ArticleScoringService.scoreUnscoredArticles"]
        J0{"Is JEV_API_KEY set?"}
        JX["Log an error and score nothing"]
        J1["Find articles missing an article_scores row<br/>for any active newsletter"]
        AV[["NEWSLETTER_AVATARS<br/>@readfyi/shared"]]
        J2["ONE Jev request per article, with limited concurrency<br/>state: title, source, content (first ~4,000 chars)<br/>questions: one Score per missing newsletter<br/>instructions: that newsletter's avatar<br/>criteria: 10 relevance levels"]
        JEV(["TypeSafe Jev API<br/>POST /v1/systemone · jev-latest"])
        J3[("INSERT INTO article_scores<br/>relevance = score / 9 × 100 (not rounded)<br/>confidence, probabilities, model")]
        J4["A failed article stays unscored<br/>and is retried on the next run"]
        J0 -- yes --> J1 --> J2 --> J3
        J0 -- no --> JX
        AV -. "instructions" .-> J2
        J2 <-.-> JEV
        J2 -. "error" .-> J4
    end

    subgraph SEND["12:00 Send · NewsletterSenderService.sendNewsletters"]
        N0["For each newsletter in NewsletterEnum"]
        N1["Load active subscribers<br/>none → skip this newsletter"]
        N2["findTopForNewsletter: join articles + article_scores<br/>scored for this newsletter,<br/>age = publishedAt ?? scrapedAt, at most 48h old"]
        N3["rank = relevance × 0.5^(ageMinutes / 2880)<br/>sort by rank, newer first on a tie; take the top 10"]
        N4{"Any articles?"}
        N5["Send via SES, about 14 per second<br/>one-click unsubscribe headers"]
        N6["Log an error and skip this newsletter"]
        SUBS(["Subscribers' inboxes"])
        N0 --> N1 --> N2 --> N3 --> N4
        N4 -- yes --> N5 --> SUBS
        N4 -- no --> N6
    end

    SCRAPE --> SCORE --> SEND
```

## Notes

- **Adding a newsletter:** add it to `NewsletterEnum` and add its avatar to `NEWSLETTER_AVATARS`. No migration is needed. Existing articles have no score row for the new newsletter, so the next 11:00 run scores them.
- **Repeats are allowed:** sent articles are not tracked. An article can appear in consecutive issues while it's under 48h old.
- **No random fallback:** if scoring fails, the 12:00 run sends only what was already scored, and a newsletter with nothing scored is skipped.
