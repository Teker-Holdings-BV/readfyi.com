import assert from "node:assert/strict";
import { test } from "node:test";

import { escapeHtml, serializeJsonLd } from "./html.ts";
import {
  renderArchivePage,
  renderIssuePage,
  renderUnavailablePage,
} from "./pages.ts";

const newsletter = { id: "marketer", label: "Marketer" };
const HOSTILE = `</script><script>alert(1)</script> "double" & 'single' <b>`;
const issue = {
  issueDate: "2026-12-22",
  title: HOSTILE,
  markdown: "**[Story \\(2 min\\)](https://example.com/1)**\\\nSummary\\.",
  sentAt: "2026-12-22T11:00:05.000Z",
  previous: { issueDate: "2026-12-21", title: HOSTILE },
  next: null,
};

const jsonLd = (html: string) => {
  const blocks = [
    ...html.matchAll(
      /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g,
    ),
  ];
  assert.equal(blocks.length, 1);
  return JSON.parse(blocks[0][1]);
};

const meta = (html: string, key: string) =>
  html.match(
    new RegExp(`<meta (?:name|property)="${key}" content="([^"]*)">`),
  )?.[1];

test("escapes HTML and JSON-LD", () => {
  assert.equal(escapeHtml(`<a b="c" d='e'>&`), "&lt;a b=&quot;c&quot; d=&#39;e&#39;&gt;&amp;");
  const json = serializeJsonLd({ text: "</script> & \u2028\u2029" });
  assert.doesNotMatch(json, /[<>&\u2028\u2029]/);
  assert.deepEqual(JSON.parse(json), { text: "</script> & \u2028\u2029" });
});

test("keeps a hostile title inert in the title, h1, attributes and JSON-LD", () => {
  const html = renderIssuePage(newsletter, issue);

  assert.doesNotMatch(html, /<script>alert|<b>/);
  assert.ok(html.includes(`<title>${escapeHtml(HOSTILE)}</title>`));
  assert.ok(html.includes(`<h1>${escapeHtml(HOSTILE)}</h1>`));
  assert.equal(meta(html, "og:title"), escapeHtml(HOSTILE));
  assert.equal(meta(html, "twitter:title"), escapeHtml(HOSTILE));
  assert.equal(jsonLd(html)["@graph"][0].headline, HOSTILE);
  // The JSON-LD and the analytics script, nothing from the title.
  assert.equal(html.match(/<\/script>/g)?.length, 2);
});

test("renders the date line, the canonical URL and the neighbours", () => {
  const html = renderIssuePage(newsletter, { ...issue, title: "Title" });

  assert.match(
    html,
    /<a href="\/newsletters\/marketer\/issues">FYI: Marketer<\/a> · <time datetime="2026-12-22">December 22, 2026<\/time>/,
  );
  assert.ok(
    html.includes(
      '<link rel="canonical" href="https://readfyi.com/newsletters/marketer/issues/2026-12-22">',
    ),
  );
  assert.match(html, /href="\/newsletters\/marketer\/issues\/2026-12-21" rel="prev"/);
  assert.doesNotMatch(html, /rel="next"/);
  assert.equal(html.match(/class="button"/g)?.length, 1);
  assert.match(html, /class="button" href="\/newsletters\/marketer"/);
  assert.equal(meta(html, "og:site_name"), "FYI");
  assert.equal(meta(html, "article:published_time"), issue.sentAt);
  assert.equal(meta(html, "description"), "FYI: Marketer, December 22, 2026: Story");
  const empty = renderIssuePage(newsletter, { ...issue, markdown: "Hello." });
  assert.equal(meta(empty, "description"), "FYI: Marketer, December 22, 2026");
});

test("cuts the description at a word boundary to 160 characters", () => {
  const markdown = Array.from(
    { length: 5 },
    (_, i) => `**[${"word ".repeat(12)}${i}](https://example.com/${i})**`,
  ).join("\n\n");

  const description = meta(
    renderIssuePage(newsletter, { ...issue, markdown }),
    "description",
  )!;

  const full = `FYI: Marketer, December 22, 2026: ${Array.from(
    { length: 5 },
    (_, i) => `${"word ".repeat(12)}${i}`,
  ).join(" · ")}`;
  assert.ok(description.length <= 160, description);
  assert.ok(description.endsWith("…"), description);
  // What was kept is followed by a space: no word is cut in half.
  assert.ok(full.startsWith(`${description.slice(0, -1)} `), description);
});

test("shares the canonical URL, also with a broken character in the title", () => {
  const html = renderIssuePage(newsletter, { ...issue, title: "a & b \ud83e" });

  assert.ok(
    html.includes(
      "https://www.linkedin.com/sharing/share-offsite/?url=https%3A%2F%2Freadfyi.com%2Fnewsletters%2Fmarketer%2Fissues%2F2026-12-22",
    ),
  );
  assert.match(html, /https:\/\/x\.com\/intent\/post\?url=[^"]+&amp;text=a\+%26\+b/);
});

test("lists issues in the given order, or says there are none", () => {
  const html = renderArchivePage(newsletter, [
    { issueDate: "2026-12-22", title: "Newer", sentAt: issue.sentAt },
    { issueDate: "2026-12-21", title: "<Older>", sentAt: issue.sentAt },
  ]);

  assert.match(html, /<title>FYI: Marketer newsletter archive<\/title>/);
  assert.match(html, /<h1>FYI: Marketer issues<\/h1>/);
  assert.ok(html.indexOf("Newer") < html.indexOf("&lt;Older&gt;"));
  assert.doesNotMatch(html, /noindex|No issues yet/);
  assert.equal(jsonLd(html)["@graph"][0]["@type"], "CollectionPage");
  assert.match(renderArchivePage(newsletter, []), /No issues yet\./);
});

test("loads the analytics script deferred and marks the signup button", () => {
  const script = '<script src="/issue-analytics.js" defer></script>';
  const page = renderIssuePage(newsletter, issue);
  const archive = renderArchivePage(newsletter, []);

  assert.ok(page.includes(script));
  assert.ok(archive.includes(script));
  assert.match(
    page,
    /class="button" href="\/newsletters\/marketer" data-signup data-newsletter="marketer" data-issue-date="2026-12-22">/,
  );
  assert.match(archive, /data-signup data-newsletter="marketer">/);
  assert.doesNotMatch(renderUnavailablePage(), /<script/);
});

test("renders a branded page for an outage", () => {
  const html = renderUnavailablePage();

  assert.match(html, /fyi-logo-dark-mode\.svg/);
  assert.match(html, /temporarily unavailable/);
});
