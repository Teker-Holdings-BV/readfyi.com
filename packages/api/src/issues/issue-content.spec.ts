import {
  buildIssueMarkdown,
  escapeMarkdownText,
  formatIssueTitle,
  isIssueDate,
  issueDateFor,
  markdownLinkUrl,
  renderIssueHtml,
  renderIssuePlainText,
} from './issue-content';

describe('issue-content', () => {
  describe('buildIssueMarkdown', () => {
    it('builds the intro, a numbered link list and the sign-off', () => {
      expect(
        buildIssueMarkdown([
          { title: 'Article 1', url: 'https://example.com/1' },
          { title: 'Article 2', url: 'https://example.com/2' },
        ]),
      ).toBe(
        'These are worth your read:\n\n1. [Article 1](https://example.com/1)\n2. [Article 2](https://example.com/2)\n\nHalil from FYI',
      );
    });

    it('falls back to the escaped URL when the title is blank', () => {
      expect(
        buildIssueMarkdown([
          { title: '  \n ', url: 'https://example.com/a_b' },
        ]),
      ).toContain('1. [https://example.com/a\\_b](https://example.com/a_b)');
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
      { title: 'Article 1', url: 'https://example.com/1' },
      { title: 'Article 2', url: 'https://example.com/2' },
    ];
    const trickyTitle =
      'Tricky [x] <b>y</b> back\\slash & more *stars* _under_';
    const trickyUrl = 'https://example.com/a (b)?x=1&y=2';

    it('renders minimal HTML', () => {
      const html = renderIssueHtml(buildIssueMarkdown(articles));

      expect(html).toContain('<p>These are worth your read:</p>');
      expect(html).toContain('<ol>');
      expect(html).toContain(
        '<li><a href="https://example.com/1">Article 1</a></li>',
      );
      expect(html).toContain('<p>Halil from FYI</p>');
      expect(html).not.toMatch(/style=|<img|<script/);
    });

    it('renders plain text with the URL on the next line', () => {
      expect(renderIssuePlainText(buildIssueMarkdown(articles))).toBe(
        'These are worth your read:\n\n1. Article 1\n   https://example.com/1\n2. Article 2\n   https://example.com/2\n\nHalil from FYI',
      );
    });

    it('round-trips a tricky title and URL', () => {
      const markdown = buildIssueMarkdown([
        { title: trickyTitle, url: trickyUrl },
      ]);

      const text = renderIssuePlainText(markdown);
      expect(text).toContain(`1. ${trickyTitle}\n`);
      expect(text).toContain('\n   https://example.com/a%20%28b%29?x=1&y=2\n');

      const html = renderIssueHtml(markdown);
      expect(html.match(/<a /g)).toHaveLength(1);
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
});
