import assert from "node:assert/strict";
import { test } from "node:test";

import { buildSitemap } from "./sitemap.ts";

// The shape of the exported out/sitemap.xml.
const STATIC = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
<url>
<loc>https://readfyi.com/</loc>
<priority>1</priority>
</url>
</urlset>
`;

const issue = (issueDate: string, sentAt = `${issueDate}T11:00:05.000Z`) => ({
  issueDate,
  title: "Title",
  sentAt,
});

const locations = (xml: string) =>
  [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((match) => match[1]);

test("adds the archive and issue URLs to the static ones", () => {
  const xml = buildSitemap(STATIC, [
    { newsletter: "ai", issues: [] },
    {
      newsletter: "marketer",
      // A corrected re-send of an older day is the newest change.
      issues: [issue("2026-12-19"), issue("2026-12-18", "2026-12-20T09:00:00Z")],
    },
  ]);

  assert.deepEqual(locations(xml), [
    "https://readfyi.com/",
    "https://readfyi.com/newsletters/marketer/issues",
    "https://readfyi.com/newsletters/marketer/issues/2026-12-19",
    "https://readfyi.com/newsletters/marketer/issues/2026-12-18",
  ]);
  assert.match(
    xml,
    /marketer\/issues<\/loc>\n<lastmod>2026-12-20T09:00:00.000Z<\/lastmod>/,
  );
  assert.match(
    xml,
    /2026-12-19<\/loc>\n<lastmod>2026-12-19T11:00:05.000Z<\/lastmod>/,
  );
  assert.equal(xml.match(/<urlset/g)?.length, 1);
  assert.ok(xml.trimEnd().endsWith("</urlset>"));
});

test("leaves the static sitemap as it is when nothing was sent", () => {
  assert.equal(buildSitemap(STATIC, [{ newsletter: "ai", issues: [] }]), STATIC);
});

test("refuses a broken static file", () => {
  assert.throws(() => buildSitemap("<html>404</html>", []), /urlset/);
});
