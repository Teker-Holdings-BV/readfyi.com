/**
 * End-to-end check of the issue pages: `wrangler dev` in front of the static
 * export, reading a stub API. Nothing leaves this machine.
 *
 * Build first (`npm run build` at the repo root). With `--serve` the two
 * servers keep running for a look in the browser, until Ctrl+C.
 */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import http from "node:http";
import { createRequire } from "node:module";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const WWW = fileURLToPath(new URL("..", import.meta.url));
const OUT = path.join(WWW, "out");
const WRANGLER = path.join(
  path.dirname(
    createRequire(import.meta.url).resolve("wrangler/package.json"),
  ),
  "bin/wrangler.js",
);

const NAVIGATE = {
  "sec-fetch-mode": "navigate",
  "sec-fetch-dest": "document",
  accept: "text/html",
};

// ---------------------------------------------------------------- fixtures

/** The stored format of an issue, as buildIssueMarkdown writes it. */
const issueMarkdown = (articles) =>
  [
    ...articles.map(([title, url, minutes, summary]) => {
      const text = title.replace(/[\\`*_[\]<>~]/g, "\\$&");
      const line = `**[${text} \\(${minutes} min\\)](${url})**`;
      return summary
        ? `${line}\\\n${summary.replace(/[!-/:-@[-`{-~]/g, "\\$&")}`
        : line;
    }),
    "[Halil](https://www.linkedin.com/in/halil-teker) from FYI",
  ].join("\n\n");

const ARTICLES = [
  [
    "Google's AI answers are changing organic traffic",
    "https://example.com/ai-search?ref=fyi&page=1",
    4,
    "AI answers now sit above the classic links for a growing share of searches, and click-through rates on informational queries are falling. Check which of your pages lost clicks but kept impressions, then rewrite them around the questions an answer box cannot settle: comparisons, prices, first-hand results. Report visibility next to traffic from now on.",
  ],
  [
    "Meta ads: what the new automated campaigns do with your budget",
    "https://example.com/meta-ads",
    3,
    "Meta now moves budget between audiences and creatives on its own by default. It works when you feed it distinct creative angles and a clean conversion event, and it wastes money when you give it five versions of the same image. Test three angles this week and judge them on cost per qualified lead, not on click-through rate.",
  ],
  [
    "Email is still the channel you own",
    "https://example.com/email",
    2,
    "Inbox providers tightened their rules for bulk senders: authenticate your domain, keep complaints under 0.3% and make unsubscribing one click. Senders who clean inactive addresses twice a year see better placement, and the smaller list usually earns more than the big one did.",
  ],
];

const NORMAL = {
  title: "AI search cuts clicks 📉 · Meta ads shift 🎯 · Email holds 📬",
  markdown: issueMarkdown(ARTICLES),
};

const FALLBACK = {
  title: "Friday, December 18, 2026",
  markdown: issueMarkdown(
    ARTICLES.map(([title, url, minutes]) => [title, url, minutes]),
  ),
};

const HOSTILE = {
  title: `</script><script>alert(1)</script> "quotes" & <img src=x onerror=alert(2)>`,
  markdown: [
    "<script>alert(3)</script>",
    "Text <code> <img src=x onerror=alert(4) ",
    '<a href="javascript:alert(5)">raw link</a> <javascript:alert(6)>',
    "**[<script>alert(7)</script>](javascript:alert(8))**\\\n<img src=x onerror=alert(9)>",
    '![pixel](https://evil.example/pixel.png) [q](https://example.com/"onmouseover="alert(10))',
    "# <svg onload=alert(11)>",
  ].join("\n\n"),
};

// ---------------------------------------------------------------- stub API

const listen = (server, port) =>
  new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server.address().port));
  });

const freePort = async () => {
  const server = net.createServer();
  const port = await listen(server, 0);
  await new Promise((resolve) => server.close(resolve));
  return port;
};

/** Follows the response shapes of the API's IssuesController. */
const startStub = async () => {
  const store = { ai: new Map(), founder: new Map(), marketer: new Map() };
  const stub = { requests: [], failing: false };

  const publish = (newsletter, issueDate, issue, sent = true) =>
    store[newsletter].set(issueDate, {
      issueDate,
      ...issue,
      sentAt: sent ? `${issueDate}T11:00:05.000Z` : null,
    });

  publish("marketer", "2026-12-18", FALLBACK);
  publish("marketer", "2026-12-19", NORMAL);
  publish("marketer", "2026-12-20", HOSTILE);
  publish("marketer", "2026-12-21", { ...NORMAL, title: "DRAFT" }, false);
  publish("founder", "2026-12-19", NORMAL);

  const answer = (url) => {
    const match = /^\/newsletters\/([^/]+)\/issues(?:\/([^/]+))?$/.exec(url);
    if (!match) return [404, {}];
    const [, newsletter, date] = match;
    if (!Object.hasOwn(store, newsletter)) return [400, {}];

    const sent = [...store[newsletter].values()]
      .filter((issue) => issue.sentAt)
      .sort((a, b) => a.issueDate.localeCompare(b.issueDate));
    if (!date) {
      const issues = sent
        .reverse()
        .map(({ issueDate, title, sentAt }) => ({ issueDate, title, sentAt }));
      return [200, { newsletter, issues }];
    }
    const index = sent.findIndex((issue) => issue.issueDate === date);
    if (index < 0) return [404, {}];
    const link = (issue) =>
      issue ? { issueDate: issue.issueDate, title: issue.title } : null;
    return [
      200,
      {
        newsletter,
        ...sent[index],
        previous: link(sent[index - 1]),
        next: link(sent[index + 1]),
      },
    ];
  };

  const server = http.createServer((request, response) => {
    stub.requests.push(request.url);
    const [status, body] = stub.failing ? [500, {}] : answer(request.url);
    response.writeHead(status, { "content-type": "application/json" });
    response.end(JSON.stringify(body));
  });
  const port = await listen(server, 0);

  return Object.assign(stub, {
    url: `http://127.0.0.1:${port}`,
    publish,
    down: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
    up: () => listen(server, port),
  });
};

// ---------------------------------------------------------------- wrangler

const send = (port, urlPath, { method = "GET", headers = {} } = {}) =>
  // node:http, because fetch sets its own Sec-Fetch-Mode.
  new Promise((resolve, reject) => {
    const request = http.request(
      { host: "127.0.0.1", port, path: urlPath, method, headers, agent: false },
      (response) => {
        const chunks = [];
        response.on("data", (chunk) => chunks.push(chunk));
        response.on("end", () => {
          const bytes = Buffer.concat(chunks);
          resolve({
            status: response.statusCode,
            headers: response.headers,
            bytes,
            body: bytes.toString("utf8"),
          });
        });
      },
    );
    request.setTimeout(30_000, () =>
      request.destroy(new Error(`Timeout for ${urlPath}`)),
    );
    request.on("error", reject);
    request.end();
  });

const running = new Set();

/** A fresh `wrangler dev` with an empty cache. */
const startWrangler = async (apiUrl) => {
  const state = await mkdtemp(path.join(tmpdir(), "fyi-e2e-"));
  const port = await freePort();
  const child = spawn(
    process.execPath,
    [
      WRANGLER,
      "dev",
      "--ip",
      "127.0.0.1",
      "--port",
      String(port),
      "--inspector-port",
      String(await freePort()),
      "--var",
      `NEXT_PUBLIC_API_HOST:${apiUrl}`,
      "--persist-to",
      state,
    ],
    {
      cwd: WWW,
      // Its own process group, so that workerd is stopped with it.
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        CI: "1",
        WRANGLER_SEND_METRICS: "false",
        CLOUDFLARE_CF_FETCH_ENABLED: "false",
      },
    },
  );

  const wrangler = {
    log: "",
    get: (urlPath, options) => send(port, urlPath, options),
    url: `http://127.0.0.1:${port}`,
  };
  const collect = (chunk) => (wrangler.log += chunk);
  child.stdout.on("data", collect);
  child.stderr.on("data", collect);
  const exited = new Promise((resolve) => child.once("exit", resolve));

  const signalGroup = (signal) => {
    try {
      process.kill(-child.pid, signal);
    } catch {
      // The group is already gone.
    }
  };
  wrangler.stop = async () => {
    signalGroup("SIGTERM");
    await Promise.race([exited, sleep(5_000)]);
    signalGroup("SIGKILL");
    await exited;
    await rm(state, { recursive: true, force: true });
    running.delete(wrangler);
  };
  running.add(wrangler);

  for (let attempt = 0; attempt < 240; attempt++) {
    if (child.exitCode !== null) break;
    const response = await wrangler.get("/robots.txt").catch(() => null);
    if (response?.status === 200) return wrangler;
    await sleep(250);
  }
  throw new Error(`wrangler dev did not start:\n${wrangler.log}`);
};

const stopAll = () => Promise.all([...running].map((each) => each.stop()));

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => stopAll().finally(() => process.exit(0)));
}

// ---------------------------------------------------------------- helpers

const escapeHtml = (value) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const includes = (response, text) =>
  assert.ok(response.body.includes(text), `missing in the page: ${text}`);

const excludes = (response, pattern) =>
  assert.doesNotMatch(response.body, pattern);

const jsonLd = (response) =>
  JSON.parse(
    /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(
      response.body,
    )[1],
  )["@graph"];

/** The cache write runs after the response, so give it a moment. */
const untilHit = async (wrangler, urlPath) => {
  for (let attempt = 0; attempt < 20; attempt++) {
    await sleep(100);
    const response = await wrangler.get(urlPath);
    if (response.headers["x-fyi-cache"] === "HIT") return response;
  }
  assert.fail(`${urlPath} was never served from the cache`);
};

const assertStatic = async (response, file, status = 200) => {
  assert.equal(response.status, status);
  assert.equal(response.headers["x-fyi-cache"], undefined);
  assert.ok(
    response.bytes.equals(await readFile(path.join(OUT, file))),
    `differs from out/${file}`,
  );
};

/** Only the page's own tags, without handlers or script URLs. */
const assertInert = (response) => {
  for (const [tag] of response.body.matchAll(/<[a-zA-Z][^>]*>/g)) {
    const bare = tag.replace(/"[^"]*"/g, '""');
    assert.match(
      bare,
      /^<(a|article|body|br|code|div|footer|h1|h2|head|header|html|img|li|link|main|meta|nav|p|script|span|strong|style|time|title|ul)[\s>]/,
      tag,
    );
    assert.doesNotMatch(bare, /\son[a-z]+\s*=/i, tag);
    assert.doesNotMatch(tag, /(href|src)="\s*(javascript|data|vbscript):/i, tag);
    if (tag.startsWith("<script")) {
      assert.match(
        tag,
        /^<script (type="application\/ld\+json"|src="\/issue-analytics\.js" defer)>$/,
        tag,
      );
    }
    if (tag.startsWith("<img")) {
      assert.match(tag, /src="\/img\/fyi-logo-dark-mode\.svg"/, tag);
    }
  }
};

// ---------------------------------------------------------------- checks

const locations = (xml) =>
  [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((match) => match[1]);

const ISSUE = "/newsletters/marketer/issues/2026-12-19";
const ARCHIVE = "/newsletters/marketer/issues";

const checks = [
  [
    "1. a sent issue is a full page",
    async ({ wrangler }) => {
      const page = await wrangler.get(ISSUE);
      assert.equal(page.status, 200);
      assert.equal(page.headers["content-type"], "text/html; charset=utf-8");
      assert.equal(page.headers["cache-control"], "public, max-age=300");
      assert.equal(page.headers["x-fyi-cache"], "MISS");
      assert.equal(page.headers["x-content-type-options"], "nosniff");
      assert.match(
        page.headers["content-security-policy"],
        /script-src 'self' https:\/\/\*\.posthog\.com/,
      );
      assert.match(page.headers.etag, /^W\/"/);

      includes(page, `<title>${escapeHtml(NORMAL.title)}</title>`);
      includes(page, `<h1>${escapeHtml(NORMAL.title)}</h1>`);
      assert.equal(page.body.match(/<h1[\s>]/g).length, 1);
      for (const [title, url, minutes] of ARTICLES) {
        includes(
          page,
          `<h2><a href="${escapeHtml(url)}" target="_blank" rel="noopener">${escapeHtml(title)} (${minutes} min)</a></h2>\n<p>`,
        );
      }
      excludes(page, /nofollow|\\/);
      includes(
        page,
        '<a href="/newsletters/marketer/issues">FYI: Marketer</a> · <time datetime="2026-12-19">December 19, 2026</time>',
      );

      const url = `https://readfyi.com${ISSUE}`;
      includes(page, `<link rel="canonical" href="${url}">`);
      includes(page, `<meta property="og:url" content="${url}">`);
      includes(page, '<meta property="og:type" content="article">');
      includes(page, '<meta property="og:site_name" content="FYI">');
      includes(
        page,
        '<meta property="og:image" content="https://readfyi.com/img/fyi-share.png">',
      );
      includes(
        page,
        '<meta name="twitter:card" content="summary_large_image">',
      );
      includes(page, '<meta name="description" content="FYI: Marketer, ');
      const [article, breadcrumbs] = jsonLd(page);
      assert.equal(article.headline, NORMAL.title);
      assert.equal(article.datePublished, "2026-12-19T11:00:05.000Z");
      assert.equal(breadcrumbs.itemListElement.length, 3);

      includes(page, `href="${ARCHIVE}/2026-12-18" rel="prev"`);
      includes(page, `href="${ARCHIVE}/2026-12-20" rel="next"`);
      includes(page, 'class="button" href="/newsletters/marketer"');
      includes(page, "https://www.linkedin.com/sharing/share-offsite/?url=");
      includes(page, "https://x.com/intent/post?url=");
      excludes(page, /fbq\(|connect\.facebook|contentsquare/i);

      const oldest = await wrangler.get(`${ARCHIVE}/2026-12-18`);
      includes(oldest, `<h1>${FALLBACK.title}</h1>`);
      excludes(oldest, /rel="prev"/);
      includes(oldest, 'rel="next"');
      const latest = await wrangler.get(`${ARCHIVE}/2026-12-20`);
      includes(latest, 'rel="prev"');
      excludes(latest, /rel="next"/);
    },
  ],
  [
    "2. the second request is served from the cache",
    async ({ wrangler, stub }) => {
      await untilHit(wrangler, ISSUE);
      const calls = stub.requests.length;
      for (const urlPath of [ISSUE, `${ISSUE}?utm_source=x`]) {
        const page = await wrangler.get(urlPath);
        assert.equal(page.status, 200);
        assert.equal(page.headers["x-fyi-cache"], "HIT");
      }
      assert.equal(stub.requests.length, calls);
    },
  ],
  [
    "3. a browser navigation gets the page, not the static 404",
    async ({ wrangler }) => {
      for (const urlPath of [ISSUE, ARCHIVE]) {
        const page = await wrangler.get(urlPath, { headers: NAVIGATE });
        assert.equal(page.status, 200, urlPath);
        includes(page, "<h1>");
        includes(page, "FYI: Marketer");
      }
    },
  ],
  [
    "4. the archive lists sent issues, newest first",
    async ({ wrangler }) => {
      const page = await wrangler.get(ARCHIVE);
      assert.equal(page.status, 200);
      includes(page, "<h1>FYI: Marketer issues</h1>");
      const dates = [
        ...page.body.matchAll(/<li><a href="[^"]*\/(\d{4}-\d{2}-\d{2})">/g),
      ].map((match) => match[1]);
      assert.deepEqual(dates, ["2026-12-20", "2026-12-19", "2026-12-18"]);
      excludes(page, /DRAFT|2026-12-21|noindex/);

      const empty = await wrangler.get("/newsletters/ai/issues");
      assert.equal(empty.status, 200);
      includes(empty, "No issues yet.");
    },
  ],
  [
    "5. what is not a sent issue is the static 404, and is not stored",
    async ({ wrangler, stub }) => {
      const invalid = [
        "/newsletters/media-buyer/issues",
        "/newsletters/media-buyer/issues/2026-12-19",
        "/newsletters/nobody/issues/2026-12-19",
        `${ARCHIVE}/2026-02-30`,
        `${ARCHIVE}/2026-13-01`,
        `${ISSUE}/extra`,
      ];
      const notSent = [`${ARCHIVE}/2026-12-21`, `${ARCHIVE}/2026-12-17`];

      const calls = stub.requests.length;
      for (const urlPath of [...invalid, ...notSent]) {
        for (const headers of [{}, NAVIGATE]) {
          const page = await wrangler.get(urlPath, { headers });
          await assertStatic(page, "404.html", 404);
          assert.match(page.headers["cache-control"], /max-age=0/, urlPath);
        }
      }
      // Invalid paths never reach the API; a missing issue is asked every time.
      assert.equal(stub.requests.length, calls + notSent.length * 2);

      const etag = (await wrangler.get("/nope")).headers.etag;
      const conditional = await wrangler.get(`${ARCHIVE}/2026-12-17`, {
        headers: { "if-none-match": etag },
      });
      assert.equal(conditional.status, 404);

      stub.publish("marketer", "2026-12-17", NORMAL);
      const published = await wrangler.get(`${ARCHIVE}/2026-12-17`);
      assert.equal(published.status, 200);
      includes(published, `<h1>${escapeHtml(NORMAL.title)}</h1>`);
    },
  ],
  [
    "6. a hostile title and markdown stay inert",
    async ({ wrangler }) => {
      for (const urlPath of [`${ARCHIVE}/2026-12-20`, ARCHIVE, ISSUE]) {
        assertInert(await wrangler.get(urlPath));
      }
      const page = await wrangler.get(`${ARCHIVE}/2026-12-20`);
      includes(page, `<title>${escapeHtml(HOSTILE.title)}</title>`);
      includes(page, `<h1>${escapeHtml(HOSTILE.title)}</h1>`);
      assert.equal(jsonLd(page)[0].headline, HOSTILE.title);
      includes(page, "&lt;script&gt;alert(3)&lt;/script&gt;");
      includes(page, "&lt;img src=x onerror=alert(4)");
    },
  ],
  [
    "7. an outage serves the copy, else 503, and recovers",
    async ({ wrangler, stub }) => {
      const uncached = "/newsletters/founder/issues/2026-12-19";
      const down = async () => {
        assert.equal((await wrangler.get(ISSUE)).status, 200);
        for (const urlPath of [uncached, "/newsletters/founder/issues"]) {
          for (const headers of [{}, NAVIGATE]) {
            const page = await wrangler.get(urlPath, { headers });
            assert.equal(page.status, 503, urlPath);
            assert.equal(page.headers["cache-control"], "no-store");
            assert.equal(page.headers["retry-after"], "300");
            includes(page, "temporarily unavailable");
          }
        }
      };

      stub.failing = true;
      await down();
      stub.failing = false;
      await stub.down();
      await down();
      await stub.up();

      const page = await wrangler.get(uncached);
      assert.equal(page.status, 200);
      includes(page, `<h1>${escapeHtml(NORMAL.title)}</h1>`);
    },
  ],
  [
    "8. the static pages are unchanged and do not run the Worker",
    async ({ wrangler }) => {
      for (const [urlPath, file] of [
        ["/", "index.html"],
        ["/advertise", "advertise.html"],
        ["/newsletters/ai", "newsletters/ai.html"],
        ["/newsletters/media-buyer", "newsletters/media-buyer.html"],
      ]) {
        const page = await wrangler.get(urlPath, { headers: NAVIGATE });
        await assertStatic(page, file);
        assert.equal(page.headers["content-security-policy"], undefined);
      }
      await assertStatic(await wrangler.get("/nope"), "404.html", 404);

      const slash = await wrangler.get("/newsletters/ai/");
      assert.ok([301, 307, 308].includes(slash.status), `${slash.status}`);
      assert.equal(slash.headers.location, "/newsletters/ai");

      const font = await wrangler.get("/fonts/roboto-condensed-latin.woff2");
      assert.equal(font.status, 200);
      assert.match(font.headers["cache-control"], /immutable/);
      const image = await wrangler.get("/img/fyi-share.png");
      assert.equal(image.status, 200);
      assert.equal(image.headers["content-type"], "image/png");
    },
  ],
  [
    "9. trailing slash, HEAD, POST and ETag",
    async ({ wrangler }) => {
      for (const [from, to] of [
        [`${ISSUE}/?utm_source=x`, `${ISSUE}?utm_source=x`],
        [`${ARCHIVE}/`, ARCHIVE],
      ]) {
        const moved = await wrangler.get(from);
        assert.equal(moved.status, 301, from);
        assert.equal(moved.headers.location, to);
      }

      const head = await wrangler.get(ISSUE, { method: "HEAD" });
      assert.equal(head.status, 200);
      assert.equal(head.bytes.length, 0);

      const post = await wrangler.get(ISSUE, { method: "POST" });
      assert.equal(post.status, 405);
      assert.equal(post.headers.allow, "GET, HEAD");

      const { etag } = (await wrangler.get(ISSUE)).headers;
      const same = await wrangler.get(ISSUE, {
        headers: { "if-none-match": etag },
      });
      assert.equal(same.status, 304);
      assert.equal(same.bytes.length, 0);
      const other = await wrangler.get(ISSUE, {
        headers: { "if-none-match": 'W/"other"' },
      });
      assert.equal(other.status, 200);
    },
  ],
  [
    "10. the sitemap has the static URLs and every sent issue",
    async ({ wrangler }) => {
      const sitemap = await wrangler.get("/sitemap.xml");
      assert.equal(sitemap.status, 200);
      assert.equal(sitemap.headers["content-type"], "application/xml");
      assert.equal(sitemap.headers["x-fyi-cache"], "MISS");
      assert.equal(sitemap.body.match(/<urlset/g).length, 1);
      assert.equal(sitemap.body.match(/<\/urlset>/g).length, 1);

      const exported = await readFile(path.join(OUT, "sitemap.xml"), "utf8");
      const issues = (newsletter, ...dates) => {
        const archive = `https://readfyi.com/newsletters/${newsletter}/issues`;
        return [archive, ...dates.map((date) => `${archive}/${date}`)];
      };
      // No draft, and no archive URL for "ai", which has not sent anything.
      assert.deepEqual(
        locations(sitemap.body).sort(),
        [
          ...locations(exported),
          ...issues("founder", "2026-12-19"),
          ...issues(
            "marketer",
            "2026-12-17",
            "2026-12-18", // the fallback issue
            "2026-12-19",
            "2026-12-20",
          ),
        ].sort(),
      );

      const cached = await untilHit(wrangler, "/sitemap.xml");
      assert.equal(cached.body, sitemap.body);
      const navigated = await wrangler.get("/sitemap.xml", {
        headers: NAVIGATE,
      });
      assert.equal(navigated.status, 200);
      assert.equal(navigated.body, sitemap.body);

      const robots = await wrangler.get("/robots.txt");
      await assertStatic(robots, "robots.txt");
      includes(robots, "Sitemap: https://readfyi.com/sitemap.xml");
    },
  ],
  [
    "11. without the API the sitemap is the copy, else 503",
    async ({ wrangler, stub }) => {
      await stub.down();
      const cached = await wrangler.get("/sitemap.xml");
      assert.equal(cached.status, 200);
      assert.equal(cached.headers["x-fyi-cache"], "HIT");

      const fresh = await startWrangler(stub.url);
      try {
        const none = await fresh.get("/sitemap.xml");
        assert.equal(none.status, 503);
        assert.equal(none.headers["cache-control"], "no-store");
        await stub.up();
        assert.equal((await fresh.get("/sitemap.xml")).status, 200);
      } finally {
        await fresh.stop();
      }
    },
  ],
  [
    "12. the analytics script is served and loaded deferred",
    async ({ wrangler }) => {
      const script = await wrangler.get("/issue-analytics.js");
      assert.equal(script.status, 200);
      assert.match(script.headers["content-type"], /javascript/);

      for (const urlPath of [ISSUE, ARCHIVE]) {
        const page = await wrangler.get(urlPath);
        includes(page, '<script src="/issue-analytics.js" defer></script>');
      }
      includes(
        await wrangler.get(ISSUE),
        'data-signup data-newsletter="marketer" data-issue-date="2026-12-19"',
      );

      // Built with PostHog variables, the loader must be allowed by the CSP of
      // the issue pages. The message does not repeat the configured host.
      const loader = /script\.src = "([^"]+)"/.exec(script.body)?.[1];
      if (loader) {
        assert.ok(
          /^https:\/\/[^/]+\.posthog\.com\//.test(loader),
          "NEXT_PUBLIC_POSTHOG_HOST is not a posthog.com host, so the CSP blocks it",
        );
      } else {
        console.log("     (built without PostHog variables: empty script)");
      }
    },
  ],
];

// ---------------------------------------------------------------- run

const run = async () => {
  await readFile(path.join(OUT, "404.html")).catch(() => {
    throw new Error("Build first: `npm run build` at the repo root.");
  });
  const stub = await startStub();
  try {
    const wrangler = await startWrangler(stub.url);

    if (process.argv.includes("--serve")) {
      console.log(`Stub API ${stub.url}`);
      for (const urlPath of [
        ISSUE,
        `${ARCHIVE}/2026-12-18`,
        ARCHIVE,
        "/newsletters/ai",
      ]) {
        console.log(`${wrangler.url}${urlPath}`);
      }
      await new Promise(() => {});
    }

    let failed = 0;
    for (const [name, check] of checks) {
      try {
        await check({ wrangler, stub });
        console.log(`ok   ${name}`);
      } catch (error) {
        failed++;
        console.log(`FAIL ${name}\n${error.stack}`);
      }
    }
    console.log(`${checks.length - failed}/${checks.length} checks passed`);
    if (failed) {
      console.log(wrangler.log);
      process.exitCode = 1;
    }
  } finally {
    await stopAll();
    await stub.down();
  }
};

await run();
