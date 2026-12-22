This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Issue pages (Cloudflare Worker)

The site is a static export, except for the newsletter issue pages: `worker/index.ts` renders them from the public API.

- **Paths:** only `/newsletters/*/issues`, `/newsletters/*/issues/*` and `/sitemap.xml` run the Worker (`run_worker_first` in `wrangler.jsonc`). Everything else is served as static files.
- **Cache:** the Cache API with its own age check (`worker/cache.ts`): fresh for 25 minutes, served while refreshing up to 55 minutes, and the old copy is served when the API fails. The key includes the Worker version, so a deploy starts with fresh pages.
- **Content:** titles and markdown come from scraped feeds and an LLM and are treated as untrusted (`worker/markdown.ts`, `worker/html.ts`).
- **Sitemap:** `src/app/sitemap.ts` stays the list of static URLs; the Worker adds every archive and issue URL to the exported file.
- **Analytics:** PostHog only, from `/issue-analytics.js` (`src/lib/issue-analytics.ts`), loaded after the page. It counts page views and `newsletter_issue_signup_clicked`.
- **Static files:** `public/fonts/roboto-condensed-latin.woff2` is a copy of the latin file that `next/font` generates (the Worker cannot know its hashed name), and `public/img/fyi-share.png` is the share image of all issues.

### Commands

From `packages/www`:

| Command | What it does |
|---|---|
| `npm run preview` | `wrangler dev`: the built site and the Worker |
| `npm test` | Unit tests of the Worker |
| `npm run typecheck:worker` | Generates the Worker types and type-checks `worker/` |
| `npm run test:e2e` | `wrangler dev` against a stub API. Needs a build first (`npm run build` at the repo root) |
| `node worker/e2e.mjs --serve` | The same stub and Worker, kept running to look at the pages |

### Variables

| Variable | Used by |
|---|---|
| `NEXT_PUBLIC_API_HOST` | The Next build, as before, and now the Worker. Production value: `vars` in `wrangler.jsonc`. In `wrangler dev`, the value in `.env` overrides it |
| `NEXT_PUBLIC_POSTHOG_KEY`, `NEXT_PUBLIC_POSTHOG_HOST` | Must be set when building for production, or `/issue-analytics.js` is empty. The host must be a `posthog.com` host: for a proxy domain, add it to `script-src` in `worker/index.ts` |

### Deploy order

1. Deploy the API and check that `GET https://api.readfyi.com/newsletters/ai/issues` returns 200.
2. Build the website with the production variables (`npm run build` at the repo root), then `npm run deploy` in `packages/www`.

In the wrong order, `/sitemap.xml` and the archive pages return 503. Roll back in reverse order: website first, then API.

### Checks after a deploy

- `curl -I https://readfyi.com/newsletters/<newsletter>/issues/<date>` gives `X-FYI-Cache: MISS`, then `HIT` (the cache is per data center).
- `https://readfyi.com/sitemap.xml` lists the issues.
- `https://readfyi.com/advertise` is unchanged.
