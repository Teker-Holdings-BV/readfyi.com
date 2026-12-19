/**
 * Pure helpers for the content of a newsletter issue: building the markdown
 * body from ranked articles and the UTC issue day + title.
 */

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
