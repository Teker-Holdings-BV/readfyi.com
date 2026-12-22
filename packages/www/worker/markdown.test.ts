import assert from "node:assert/strict";
import { test } from "node:test";

import { articleTitles, renderMarkdown } from "./markdown.ts";

// The stored format written by buildIssueMarkdown in the API.
const ISSUE = [
  "**[First story \\(3 min\\)](https://example.com/1)**\\\nThe first summary\\.",
  "**[Second story](https://example.com/2?a=1&b=2)**",
  "[Halil](https://www.linkedin.com/in/halil-teker) from FYI",
].join("\n\n");

const link = (href: string, text: string) =>
  `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;

/** Every tag in the output must come from the renderer, never from the input. */
const assertInert = (html: string) => {
  for (const [tag, name] of html.matchAll(/<\/?([a-zA-Z][^\s/>]*)[^>]*>?/g)) {
    assert.match(
      name,
      /^(p|h[2-6]|a|strong|em|del|br|hr|ul|ol|li|code|pre|blockquote|table|thead|tbody|tr|th|td)$/,
      `unexpected ${tag} in ${html}`,
    );
    assert.doesNotMatch(tag, /\son\w+\s*=|javascript:/i, html);
  }
};

test("turns a bold-link paragraph into an h2 and its summary", () => {
  assert.equal(
    renderMarkdown(ISSUE),
    `<h2>${link("https://example.com/1", "First story (3 min)")}</h2>\n` +
      "<p>The first summary.</p>\n" +
      // No summary, so no empty paragraph.
      `<h2>${link("https://example.com/2?a=1&amp;b=2", "Second story")}</h2>\n` +
      // The sign-off stays a paragraph.
      `<p>${link("https://www.linkedin.com/in/halil-teker", "Halil")} from FYI</p>\n`,
  );
});

test("keeps an old numbered list as a list of links", () => {
  const html = renderMarkdown(
    "1. [One](https://example.com/1)\n2. [Two](https://example.com/2)",
  );

  assert.equal(
    html,
    "<ol>\n" +
      `<li>${link("https://example.com/1", "One")}</li>\n` +
      `<li>${link("https://example.com/2", "Two")}</li>\n` +
      "</ol>\n",
  );
});

test("demotes a level-1 heading, so the page has one h1", () => {
  assert.equal(
    renderMarkdown("# Big\n\n## Sub\n\nTitle\n==="),
    "<h2>Big</h2>\n<h2>Sub</h2>\n<h2>Title</h2>\n",
  );
});

test("shows raw HTML as text", () => {
  const html = renderMarkdown(
    '<script>alert(1)</script>\n\nA <img src=x onerror="alert(2)"> B',
  );

  assertInert(html);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /&lt;img src=x onerror=&quot;alert\(2\)&quot;&gt;/);
});

test("escapes the text marked leaves raw after code, pre and script tags", () => {
  for (const opening of ["<code>", "<pre>", "<kbd>", "<script>"]) {
    for (const markdown of [
      `a ${opening} <img src=x onerror=alert(1) `,
      `# ${opening} <img src=x onerror=alert(1) `,
      `[a ${opening} <img src=x onerror=alert(1) ](https://example.com)`,
      `**[a](https://example.com)**\\\n${opening} <svg/onload=alert(1) `,
      `- [ ] ${opening} <img src=x onerror=alert(1) `,
    ]) {
      assertInert(renderMarkdown(markdown));
    }
  }
});

test("shows a task list item without a checkbox", () => {
  assert.equal(renderMarkdown("- [ ] do it"), "<ul>\n<li> do it</li>\n</ul>\n");
});

test("keeps only the text of a link that is not http(s)", () => {
  const html = renderMarkdown(
    "[one](javascript:alert(1)) <javascript:alert(2)> [three](/relative) [four](data:text/html,x) a@b.com",
  );

  assertInert(html);
  assert.doesNotMatch(html, /<a /);
  assert.match(html, /one .* three four a@b\.com/);
});

test("escapes quotes in a link URL", () => {
  assert.equal(
    renderMarkdown('[x](https://example.com/"onmouseover="y)'),
    `<p>${link("https://example.com/&quot;onmouseover=&quot;y", "x")}</p>\n`,
  );
});

test("replaces an image with its alt text", () => {
  assert.equal(
    renderMarkdown('![a "cat"](https://example.com/cat.png)'),
    "<p>a &quot;cat&quot;</p>\n",
  );
});

test("keeps entities from feed titles", () => {
  assert.match(renderMarkdown("A &amp; B & C"), /<p>A &amp; B &amp; C<\/p>/);
});

test("lists the first article titles as plain text, without read times", () => {
  assert.deepEqual(articleTitles(ISSUE, 1), ["First story"]);
  // Fewer articles than asked for: the sign-off link is not a title.
  assert.deepEqual(articleTitles(ISSUE, 5), ["First story", "Second story"]);
  assert.deepEqual(
    articleTitles(
      "1. [A \\*new\\* &amp; better way](https://example.com/1)\n2. [skip](javascript:x)\n3. [B](https://example.com/2)",
      3,
    ),
    ["A *new* & better way", "B"],
  );
});
