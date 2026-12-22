import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

import { issueAnalyticsScript } from "../src/lib/issue-analytics.ts";

interface Script {
  src?: string;
  onload?: () => void;
}

/** Runs the script in a page that only records what it does. */
const run = (script: string, { idleCallback = true } = {}) => {
  const listeners: Record<string, (event?: unknown) => void> = {};
  const idle: (() => void)[] = [];
  const appended: Script[] = [];
  const calls: unknown[][] = [];
  const window: Record<string, unknown> = {
    addEventListener: (type: string, listener: () => void) =>
      (listeners[type] = listener),
  };
  if (idleCallback) {
    window.requestIdleCallback = (callback: () => void) => idle.push(callback);
  }
  const document = {
    addEventListener: (type: string, listener: () => void) =>
      (listeners[type] = listener),
    createElement: (): Script => ({}),
    head: { appendChild: (element: Script) => appended.push(element) },
  };
  runInNewContext(script, {
    window,
    document,
    setTimeout: (callback: () => void) => idle.push(callback),
  });

  const click = (dataset: Record<string, string> | null) =>
    listeners.click?.({
      target: {
        closest: (selector: string) => {
          assert.equal(selector, "[data-signup]");
          return dataset && { dataset };
        },
      },
    });
  const arrive = () => {
    // What array.js does: it creates window.posthog.
    window.posthog = {
      init: (...args: unknown[]) => calls.push(["init", ...args]),
      capture: (...args: unknown[]) => calls.push(["capture", ...args]),
    };
    appended[0].onload!();
  };
  return { listeners, idle, appended, calls, click, arrive };
};

/** Objects made inside the vm have another realm's prototypes. */
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

const SCRIPT = issueAnalyticsScript("phc_test", "https://eu.i.posthog.com");
const SIGNUP = { newsletter: "marketer", issueDate: "2026-12-19" };

test("loads PostHog only after the page has loaded and the browser is idle", () => {
  for (const idleCallback of [true, false]) {
    const page = run(SCRIPT, { idleCallback });
    assert.equal(page.appended.length, 0);
    page.listeners.load();
    assert.equal(page.appended.length, 0);
    page.idle[0]();
    assert.equal(
      page.appended[0].src,
      "https://eu-assets.i.posthog.com/static/array.js",
    );
  }
});

test("starts PostHog with the key and host, then counts signup clicks", () => {
  const page = run(SCRIPT);
  page.listeners.load();
  page.idle[0]();
  // Not counted: PostHog has not arrived yet.
  page.click(SIGNUP);
  page.arrive();
  page.click(null);
  page.click(SIGNUP);

  assert.deepEqual(plain(page.calls), [
    [
      "init",
      "phc_test",
      { api_host: "https://eu.i.posthog.com", capture_exceptions: true },
    ],
    [
      "capture",
      "newsletter_issue_signup_clicked",
      { newsletter: "marketer", issue_date: "2026-12-19" },
      { transport: "sendBeacon", send_instantly: true },
    ],
  ]);
});

test("does nothing without a key or host", () => {
  for (const script of [
    issueAnalyticsScript("", "https://eu.i.posthog.com"),
    issueAnalyticsScript("phc_test", undefined),
    issueAnalyticsScript(),
  ]) {
    assert.equal(script, "");
  }
});
