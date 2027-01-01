import {
  buildIssueMarkdown,
  escapeMarkdownSummary,
  escapeMarkdownText,
  formatIssueTitle,
  isIssueDate,
  issueDateFor,
  issuePreviewText,
  markdownLinkUrl,
  renderIssueHtml,
  readTimeMinutes,
  READ_TIME_CHARS_PER_MINUTE,
  renderIssuePlainText,
} from './issue-content';

describe('issue-content', () => {
  describe('buildIssueMarkdown', () => {
    it('builds a bold linked title and summary per article, then the sign-off', () => {
      expect(
        buildIssueMarkdown([
          {
            title: 'Article 1',
            url: 'https://example.com/1',
            summary: 'Sum 1.',
          },
          {
            title: 'Article 2',
            url: 'https://example.com/2',
            summary: 'Sum 2',
          },
        ]),
      ).toBe(
        '**[Article 1](https://example.com/1)**\\\nSum 1\\.\n\n**[Article 2](https://example.com/2)**\\\nSum 2\n\n[Halil](https://www.linkedin.com/in/halil-teker) from FYI',
      );
    });

    it('has no intro and no list markers', () => {
      const markdown = buildIssueMarkdown([
        { title: 'A', url: 'https://example.com/1', summary: 's' },
      ]);
      expect(markdown).not.toContain('worth your read');
      expect(markdown).not.toMatch(/^\d+\. /m);
    });

    it('without summaries is just the bold link line per article', () => {
      expect(
        buildIssueMarkdown([
          { title: 'Article 1', url: 'https://example.com/1' },
          { title: 'Article 2', url: 'https://example.com/2' },
        ]),
      ).toBe(
        '**[Article 1](https://example.com/1)**\n\n**[Article 2](https://example.com/2)**\n\n[Halil](https://www.linkedin.com/in/halil-teker) from FYI',
      );
    });

    it('falls back to the escaped URL when the title is blank', () => {
      expect(
        buildIssueMarkdown([
          { title: '  \n ', url: 'https://example.com/a_b' },
        ]),
      ).toContain('**[https://example.com/a\\_b](https://example.com/a_b)**');
    });
  });

  describe('escapeMarkdownSummary', () => {
    it('collapses whitespace and escapes every ASCII punctuation character', () => {
      expect(escapeMarkdownSummary('  a\n b!  # (x) ')).toBe(
        'a b\\! \\# \\(x\\)',
      );
    });
  });

  describe('escapeMarkdownText', () => {
    it('backslash-escapes markdown-significant characters', () => {
      expect(escapeMarkdownText('\\ [ ] ` * _ < > ~')).toBe(
        '\\\\ \\[ \\] \\` \\* \\_ \\< \\> \\~',
      );
    });

    it('collapses whitespace runs and newlines and trims', () => {
      expect(escapeMarkdownText('  a \n\n  b\tc  ')).toBe('a b c');
    });

    it('does not escape ampersands', () => {
      expect(escapeMarkdownText('Q&amp;A')).toBe('Q&amp;A');
    });
  });

  describe('markdownLinkUrl', () => {
    it('percent-encodes whitespace, parentheses, angle brackets and backslash', () => {
      expect(markdownLinkUrl('https://example.com/a (b)<c>\\d')).toBe(
        'https://example.com/a%20%28b%29%3Cc%3E%5Cd',
      );
    });

    it('leaves a normal URL byte-identical', () => {
      const url = 'https://example.com/path/to?x=1&y=2#frag';
      expect(markdownLinkUrl(url)).toBe(url);
    });
  });

  describe('issue date', () => {
    it('uses the UTC calendar day', () => {
      expect(issueDateFor(new Date('2026-12-19T23:30:00Z'))).toBe('2026-12-19');
    });

    it('formats the title in UTC', () => {
      expect(formatIssueTitle('2026-12-19')).toBe(
        'Saturday, December 19, 2026',
      );
    });

    it('validates YYYY-MM-DD dates strictly', () => {
      expect(isIssueDate('2026-12-19')).toBe(true);
      for (const bad of ['2026-02-30', '2026-12-1', '20261219', 'latest', '']) {
        expect(isIssueDate(bad)).toBe(false);
      }
      expect(isIssueDate(20261219)).toBe(false);
      expect(isIssueDate(undefined)).toBe(false);
    });
  });

  describe('rendering', () => {
    const articles = [
      {
        title: 'Article 1',
        url: 'https://example.com/1',
        summary: 'First summary.',
      },
      {
        title: 'Article 2',
        url: 'https://example.com/2',
        summary: 'Second summary.',
      },
    ];
    const trickyTitle =
      'Tricky [x] <b>y</b> back\\slash & more *stars* _under_';
    const trickyUrl = 'https://example.com/a (b)?x=1&y=2';

    it('renders each title as a bold link, a br, then the summary', () => {
      const html = renderIssueHtml(buildIssueMarkdown(articles));

      expect(html).toContain(
        '<p><strong><a href="https://example.com/1">Article 1</a></strong><br>First summary.</p>',
      );
      expect(html).toContain(
        '<p><a href="https://www.linkedin.com/in/halil-teker">Halil</a> from FYI</p>',
      );
      expect(html).not.toMatch(/<ol|<li|style=|<img|<script/);
    });

    it('renders the fallback shape without summaries', () => {
      const html = renderIssueHtml(
        buildIssueMarkdown([{ title: 'A', url: 'https://example.com/1' }]),
      );
      expect(html).toContain(
        '<p><strong><a href="https://example.com/1">A</a></strong></p>',
      );
    });

    it('keeps a hostile summary inert: one link per article, no raw tags', () => {
      const html = renderIssueHtml(
        buildIssueMarkdown([
          {
            title: 'Safe',
            url: 'https://example.com/1',
            summary:
              'See [x](https://evil.test) and https://evil.test/a and www.evil.test and a@evil.test <img src=x onerror=1><script>1</script> &amp; \n# heading\n- item',
          },
        ]),
      );

      expect(html.match(/<a /g)).toHaveLength(2); // the article + the sign-off
      expect(html).not.toMatch(/<img|<script|<h1|<li|<ul/);
      expect(html).toContain('&lt;img');
      expect(html).toContain('www.evil.test');
    });

    it('renders plain text as title, URL and summary lines', () => {
      expect(renderIssuePlainText(buildIssueMarkdown(articles))).toBe(
        'Article 1\nhttps://example.com/1\nFirst summary.\n\nArticle 2\nhttps://example.com/2\nSecond summary.\n\nHalil from FYI',
      );
    });

    it('renders fallback plain text as title and URL', () => {
      expect(
        renderIssuePlainText(
          buildIssueMarkdown([
            { title: 'Article 1', url: 'https://example.com/1' },
          ]),
        ),
      ).toBe('Article 1\nhttps://example.com/1\n\nHalil from FYI');
    });

    it('takes the preview text from the first article', () => {
      const withSummary = {
        title: 'A',
        url: 'https://example.com/1',
        summary: 'Q&A: 5 < 6.',
      };
      const withoutSummary = { title: 'B', url: 'https://example.com/2' };

      expect(
        issuePreviewText(buildIssueMarkdown([withSummary, withoutSummary])),
      ).toBe('Q&A: 5 < 6.');
      expect(
        issuePreviewText(buildIssueMarkdown([withoutSummary, withSummary])),
      ).toBe('B');
      expect(
        issuePreviewText('1. [Article 1](https://example.com/1)'),
      ).toBeUndefined();
    });

    it('still renders the numbered list of older issues', () => {
      const old =
        'These are worth your read:\n\n1. [Article 1](https://example.com/1)\n2. [Article 2](https://example.com/2)\n\nHalil from FYI';
      expect(renderIssueHtml(old)).toContain(
        '<li><a href="https://example.com/1">Article 1</a></li>',
      );
      expect(renderIssuePlainText(old)).toBe(
        'These are worth your read:\n\n1. Article 1\n   https://example.com/1\n2. Article 2\n   https://example.com/2\n\nHalil from FYI',
      );
    });

    it('round-trips a tricky title, URL and punctuation-heavy summary', () => {
      const summary = 'Q&A: a_b *c* [d] (e) <f> \\ ` ~ | ok.';
      const markdown = buildIssueMarkdown([
        { title: trickyTitle, url: trickyUrl, summary },
      ]);

      const text = renderIssuePlainText(markdown);
      expect(text).toBe(
        `${trickyTitle}\nhttps://example.com/a%20%28b%29?x=1&y=2\n${summary}\n\nHalil from FYI`,
      );

      const html = renderIssueHtml(markdown);
      expect(html.match(/<a /g)).toHaveLength(2); // the article + the sign-off
      expect(html).toContain('&lt;b&gt;');
      expect(html).not.toContain('<b>');
      expect(html).toContain(
        'href="https://example.com/a%20%28b%29?x=1&amp;y=2"',
      );
    });

    it('escapes raw HTML instead of passing it through', () => {
      const html = renderIssueHtml(
        '<script>alert(1)</script>\n\nhello <img src=x onerror=alert(1)> there',
      );

      expect(html).toContain('&lt;script&gt;');
      expect(html).not.toContain('<script');
      expect(html).not.toContain('<img');
    });

    it('never emits javascript: links or images', () => {
      expect(renderIssueHtml('[x](javascript:alert(1))')).not.toContain(
        'href="javascript',
      );
      expect(renderIssueHtml('![a](https://x/y.png)')).not.toContain('<img');
    });
  });

  describe('read time', () => {
    it('is contentCharsLength / 1400, rounded, at least 1 minute', () => {
      expect(READ_TIME_CHARS_PER_MINUTE).toBe(1400);
      expect(readTimeMinutes(0)).toBe(1);
      expect(readTimeMinutes(267)).toBe(1);
      expect(readTimeMinutes(2099)).toBe(1);
      expect(readTimeMinutes(2100)).toBe(2);
      expect(readTimeMinutes(12134)).toBe(9);
    });

    it('follows each title in the markdown, HTML and plain text', () => {
      const markdown = buildIssueMarkdown([
        {
          title: 'Article 1',
          url: 'https://example.com/1',
          summary: 'Sum 1',
          contentCharsLength: 4300,
        },
      ]);
      expect(markdown.split('\n')[0]).toBe(
        '**[Article 1 \\(3 min\\)](https://example.com/1)**\\',
      );
      expect(renderIssueHtml(markdown)).toContain(
        '<strong><a href="https://example.com/1">Article 1 (3 min)</a></strong>',
      );
      expect(renderIssuePlainText(markdown)).toMatch(
        /^Article 1 \(3 min\)\nhttps:\/\/example\.com\/1\nSum 1/,
      );
    });
  });
});
