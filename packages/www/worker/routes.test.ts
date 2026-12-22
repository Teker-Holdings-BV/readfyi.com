import assert from "node:assert/strict";
import { test } from "node:test";

import { isIssueDate, matchRoute } from "./routes.ts";

// Stands in for newsletters.ts, which plain Node cannot import. The real list
// is checked by e2e.mjs.
const find = (id: string) =>
  ["ai", "marketer"].includes(id) ? { id, label: id } : null;
const match = (pathname: string) => matchRoute(pathname, find);

test("matches issue and archive paths", () => {
  assert.deepEqual(match("/newsletters/ai/issues/2026-12-19"), {
    kind: "issue",
    newsletter: { id: "ai", label: "ai" },
    date: "2026-12-19",
    trailingSlash: false,
  });
  assert.deepEqual(match("/newsletters/marketer/issues"), {
    kind: "archive",
    newsletter: { id: "marketer", label: "marketer" },
    trailingSlash: false,
  });
});

test("matches the sitemap", () => {
  assert.deepEqual(match("/sitemap.xml"), {
    kind: "sitemap",
    trailingSlash: false,
  });
  assert.equal(match("/sitemap.xml/"), null);
  assert.equal(match("/newsletters/sitemap.xml"), null);
});

test("reports one trailing slash", () => {
  assert.equal(match("/newsletters/ai/issues/")?.trailingSlash, true);
  assert.equal(match("/newsletters/ai/issues/2026-12-19/")?.trailingSlash, true);
});

test("is not an issue page for anything else", () => {
  for (const pathname of [
    "/newsletters/media-buyer/issues",
    "/newsletters/media-buyer/issues/2026-12-19",
    "/newsletters/unknown/issues/2026-12-19",
    "/newsletters/ai/issues/2026-02-30",
    "/newsletters/ai/issues/2026-13-01",
    "/newsletters/ai/issues/2026-12-1",
    "/newsletters/ai/issues/latest",
    "/newsletters/ai/issues/2026-12-19/extra",
    "/newsletters/ai/x/issues/2026-12-19",
    "/newsletters/ai/issues//",
    "/newsletters/ai",
    "/",
  ]) {
    assert.equal(match(pathname), null, pathname);
  }
});

test("accepts only real days", () => {
  assert.equal(isIssueDate("2028-02-29"), true);
  assert.equal(isIssueDate("2026-02-29"), false);
  assert.equal(isIssueDate("2026-00-10"), false);
  assert.equal(isIssueDate(20261219), false);
});
