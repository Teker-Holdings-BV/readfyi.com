/**
 * Pure helpers for the content of a newsletter issue: building the markdown
 * body from ranked articles, the UTC issue day + title, and rendering the
 * stored markdown to email HTML and plain text.
 */
import { Marked, Token, Tokens } from 'marked';

/** Sign-off at the end of every issue; "Halil" links to Halil's LinkedIn profile. */
export const SIGN_OFF =
  '[Halil](https://www.linkedin.com/in/halil-teker) from FYI';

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
 * Makes model-written summary text inert as markdown: whitespace collapses to
 * single spaces and EVERY ASCII punctuation character is backslash-escaped
 * (CommonMark allows escaping any of them). That neutralises links, GFM
 * autolinks (http, www, email), emphasis, HTML, entities and block markers such
 * as headings, list items, blockquotes, tables and setext underlines.
 */
export const escapeMarkdownSummary = (text: string): string =>
  text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[!-/:-@[-`{-~]/g, (char) => `\\${char}`);

/** Reading speed used for the "(X min)" read time after each title. */
export const READ_TIME_CHARS_PER_MINUTE = 1400;

/**
 * Read time in whole minutes: contentCharsLength / READ_TIME_CHARS_PER_MINUTE,
 * rounded to the nearest minute, and at least 1 so a short excerpt never
 * shows "(0 min)".
 */
export const readTimeMinutes = (contentCharsLength: number): number =>
  Math.max(1, Math.round(contentCharsLength / READ_TIME_CHARS_PER_MINUTE));

/**
 * The issue body: per article, in rank order, a bold linked title (ending in
 * the read time, e.g. "(3 min)", when contentCharsLength is known) and (when
 * there is a summary) the summary on the next line, a blank line between
 * articles, then the sign-off. No intro, no list, no trailing newline. The
 * trailing backslash is a CommonMark hard break, so the title sits on its own
 * line inside the same paragraph.
 */
export const buildIssueMarkdown = (
  articles: {
    title: string;
    url: string;
    summary?: string;
    contentCharsLength?: number;
  }[],
): string => {
  const blocks = articles.map((article) => {
    const url = markdownLinkUrl(article.url);
    const text =
      escapeMarkdownText(article.title) || escapeMarkdownText(article.url);
    const readTime =
      article.contentCharsLength === undefined
        ? ''
        : ` \\(${readTimeMinutes(article.contentCharsLength)} min\\)`;
    const titleLine = `**[${text}${readTime}](${url})**`;
    const summary = escapeMarkdownSummary(article.summary ?? '');
    return summary ? `${titleLine}\\\n${summary}` : titleLine;
  });
  return [...blocks, SIGN_OFF].join('\n\n');
};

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
 * be hand-edited, so everything but p/ol/li/a/strong/br is neutralised
 * (generated issues use only p, a, strong and br):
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

/** Renders issue markdown to minimal email HTML (p, a, strong, br; ol/li for old issues). */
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
 * An article block is a paragraph that starts with a bold link (the title),
 * followed by the summary after a hard break. Undefined for anything else.
 */
const parseArticleBlock = (
  tokens: Token[] | undefined,
): { title: string; href: string; summary: string } | undefined => {
  const [first, ...rest] = tokens ?? [];
  if (first?.type !== 'strong') return undefined;
  const href = firstLinkHref((first as Tokens.Strong).tokens);
  if (!href) return undefined;
  const title = inlineText((first as Tokens.Strong).tokens).trim();
  const afterBreak = rest[0]?.type === 'br' ? rest.slice(1) : [];
  const summary = inlineText(afterBreak).trim();
  return { title, href, summary };
};

/** An article block as lines: the title, the link URL and the summary. */
const articleBlockText = (tokens: Token[] | undefined): string | undefined => {
  const article = parseArticleBlock(tokens);
  if (!article) return undefined;
  const { title, href, summary } = article;
  return `${title}\n${href}${summary ? `\n${summary}` : ''}`;
};

/**
 * Inbox preview text: the first article's summary, or its title when it has no
 * summary. Undefined when the markdown has no article block.
 */
export const issuePreviewText = (markdown: string): string | undefined => {
  for (const token of marked.lexer(markdown)) {
    if (token.type !== 'paragraph') continue;
    const article = parseArticleBlock((token as Tokens.Paragraph).tokens);
    if (article) return article.summary || article.title;
  }
  return undefined;
};

/**
 * Renders issue markdown to plain text: an article block as title, URL and
 * summary lines; other paragraphs as-is; list items (old issues) as
 * "1. Title" with the link URL indented on the next line.
 */
export const renderIssuePlainText = (markdown: string): string => {
  const blocks: string[] = [];
  for (const token of marked.lexer(markdown)) {
    switch (token.type) {
      case 'space':
        break;
      case 'paragraph':
        blocks.push(
          articleBlockText((token as Tokens.Paragraph).tokens) ??
            inlineText((token as Tokens.Paragraph).tokens),
        );
        break;
      case 'heading':
        blocks.push(inlineText((token as Tokens.Heading).tokens));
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
