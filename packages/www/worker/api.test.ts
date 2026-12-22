import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";

import { fetchIssue, fetchIssueList } from "./api.ts";

const HOST = "https://api.test/";
const ISSUE = {
  newsletter: "ai",
  issueDate: "2026-12-19",
  title: "Title",
  markdown: "md",
  sentAt: "2026-12-19T11:00:05.000Z",
};

const answer = (t: TestContext, status: number, body: unknown) =>
  t.mock.method(globalThis, "fetch", async () =>
    Response.json(body, { status }),
  );

test("reads an issue and counts missing neighbours as null", async (t) => {
  const mock = answer(t, 200, ISSUE);

  assert.deepEqual(await fetchIssue(HOST, "ai", "2026-12-19"), {
    issueDate: "2026-12-19",
    title: "Title",
    markdown: "md",
    sentAt: "2026-12-19T11:00:05.000Z",
    previous: null,
    next: null,
  });
  assert.equal(
    mock.mock.calls[0].arguments[0],
    "https://api.test/newsletters/ai/issues/2026-12-19",
  );
});

test("finds no issue on 404 and 400", async (t) => {
  for (const status of [404, 400]) {
    answer(t, status, {});
    assert.equal(await fetchIssue(HOST, "ai", "2026-12-19"), null);
    t.mock.restoreAll();
  }
});

test("fails on any other status and on a bad shape", async (t) => {
  for (const [status, body] of [
    [500, {}],
    [204, null],
    [200, { ...ISSUE, title: 1 }],
    [200, { ...ISSUE, sentAt: null }],
    [200, { ...ISSUE, next: { issueDate: '"><script>', title: "x" } }],
    [200, []],
  ] as const) {
    t.mock.method(globalThis, "fetch", async () =>
      status === 204
        ? new Response(null, { status })
        : Response.json(body, { status }),
    );
    await assert.rejects(fetchIssue(HOST, "ai", "2026-12-19"), `${status}`);
    t.mock.restoreAll();
  }
});

test("reads the list and fails on every other status", async (t) => {
  const entry = { issueDate: "2026-12-19", title: "T", sentAt: ISSUE.sentAt };
  answer(t, 200, { newsletter: "ai", issues: [entry] });
  assert.deepEqual(await fetchIssueList(HOST, "ai"), [entry]);
  t.mock.restoreAll();

  for (const [status, body] of [
    [404, {}],
    [400, {}],
    [200, { issues: [{ ...entry, issueDate: "soon" }] }],
    [200, {}],
  ] as const) {
    answer(t, status, body);
    await assert.rejects(fetchIssueList(HOST, "ai"), `${status}`);
    t.mock.restoreAll();
  }
});
