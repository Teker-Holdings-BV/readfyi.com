/**
 * Pure helpers for the content of a newsletter issue: building the markdown
 * body from ranked articles, the UTC issue day + title, and rendering the
 * stored markdown to email HTML and plain text.
 */
import { Marked, Token, Tokens } from 'marked';

export const INTRO = 'These are worth your read:';
export const SIGN_OFF = 'Halil from FYI';

/**
 * Makes feed text safe to use as markdown link text: whitespace (including
 * newlines, which would break the list item) collapses to one space and
 * markdown-significant characters are backslash-escaped. `&` is left alone so
 * an entity in a feed title still decodes.
 */
export const escapeMarkdownText = (text: string): string =>
  text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\\`*_[\]<>~]/g, (char) => `\\${char}`);

const LINK_URL_ESCAPES: Record<string, string> = {
  ' ': '%20',
  '(': '%28',
  ')': '%29',
  '<': '%3C',
  '>': '%3E',
  '\\': '%5C',
};

/**
 * Makes a URL safe inside `(...)` of a markdown link by percent-encoding only
 * whitespace, parentheses, angle brackets and backslash. A normal URL is
 * returned unchanged.
 */
export const markdownLinkUrl = (url: string): string =>
  url
    .trim()
    .replace(
      /[\s()<>\\]/g,
      (char) => LINK_URL_ESCAPES[char] ?? encodeURIComponent(char),
    );

/**
 * The issue body: intro, a numbered list of linked titles in rank order and
 * the sign-off. No trailing newline.
 */
export const buildIssueMarkdown = (
  articles: { title: string; url: string }[],
): string =>
  [
    INTRO,
    '',
    ...articles.map((article, i) => {
      const url = markdownLinkUrl(article.url);
      const text =
        escapeMarkdownText(article.title) || escapeMarkdownText(article.url);
      return `${i + 1}. [${text}](${url})`;
    }),
    '',
    SIGN_OFF,
  ].join('\n');

/** The UTC calendar day of `now` as 'YYYY-MM-DD'. */
export const issueDateFor = (now: Date): string =>
  now.toISOString().slice(0, 10);

const issueTitleFormat = new Intl.DateTimeFormat('en-US', {
  weekday: 'long',
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  timeZone: 'UTC',
});

/**
 * Issue title / email subject, e.g. "Saturday, December 19, 2026". Computed in
 * UTC so it always matches the day in the URL.
 */
export const formatIssueTitle = (issueDate: string): string =>
  issueTitleFormat.format(new Date(`${issueDate}T00:00:00Z`));

/** True for a real calendar day written as 'YYYY-MM-DD'. */
export const isIssueDate = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  issueDateFor(new Date(`${value}T00:00:00Z`)) === value;

export const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/**
 * Markdown renderer for email. marked does not sanitize, and the markdown can
 * be hand-edited, so everything but p/ol/li/a is neutralised:
 *   - raw HTML (block and inline both go through `html`) is escaped text
 *   - links become anchors only for http(s) URLs
 *   - images never become <img>
 */
const marked = new Marked({
  gfm: true,
  breaks: false,
  async: false,
  renderer: {
    html(token: Tokens.HTML | Tokens.Tag) {
      return escapeHtml(token.text);
    },
    link(token: Tokens.Link) {
      const text = this.parser.parseInline(token.tokens);
      return /^https?:\/\//i.test(token.href)
        ? `<a href="${escapeHtml(token.href)}">${text}</a>`
        : text;
    },
    image(token: Tokens.Image) {
      return escapeHtml(token.text);
    },
  },
});

/** Renders issue markdown to minimal email HTML (p, ol, li, a only). */
export const renderIssueHtml = (markdown: string): string =>
  marked.parse(markdown, { async: false });

/** Plain text of inline tokens; link URLs are not included. */
const inlineText = (tokens: Token[] | undefined): string =>
  (tokens ?? [])
    .map((token) => {
      switch (token.type) {
        case 'link':
        case 'strong':
        case 'em':
        case 'del':
          return inlineText((token as Tokens.Link).tokens);
        case 'br':
          return ' ';
        case 'text':
          return 'tokens' in token && token.tokens
            ? inlineText(token.tokens)
            : (token as Tokens.Text).text;
        default:
          return 'text' in token ? String(token.text) : token.raw;
      }
    })
    .join('');

const firstLinkHref = (tokens: Token[] | undefined): string | undefined => {
  for (const token of tokens ?? []) {
    if (token.type === 'link') return (token as Tokens.Link).href;
    const nested = 'tokens' in token ? firstLinkHref(token.tokens) : undefined;
    if (nested) return nested;
  }
  return undefined;
};

/**
 * Renders issue markdown to plain text: paragraphs as-is, list items as
 * "1. Title" with the link URL indented on the next line.
 */
export const renderIssuePlainText = (markdown: string): string => {
  const blocks: string[] = [];
  for (const token of marked.lexer(markdown)) {
    switch (token.type) {
      case 'space':
        break;
      case 'paragraph':
      case 'heading':
        blocks.push(inlineText((token as Tokens.Paragraph).tokens));
        break;
      case 'list': {
        const list = token as Tokens.List;
        const start = typeof list.start === 'number' ? list.start : 1;
        blocks.push(
          list.items
            .map((item, i) => {
              const href = firstLinkHref(item.tokens);
              return (
                `${start + i}. ${inlineText(item.tokens).trim()}` +
                (href ? `\n   ${href}` : '')
              );
            })
            .join('\n'),
        );
        break;
      }
      default:
        blocks.push(token.raw.trim());
    }
  }
  return blocks.join('\n\n');
};
