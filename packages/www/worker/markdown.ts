/**
 * Issue markdown to web HTML. The markdown derives from scraped feeds and an
 * LLM and can be edited by hand, so it is untrusted: every tag in the output
 * is written by this renderer. It has its own Marked instance; the email
 * renderer in the API is separate.
 */

import { Marked, type Token, type Tokens } from "marked";

import { escapeHtml } from "./html.ts";

const isHttp = (href: string) => /^https?:\/\//i.test(href);

/** Like escapeHtml, but entities that a feed title carries still decode. */
const escapeText = (text: string) =>
  text.replace(/&(?!(?:#\d{1,7}|#x[\da-f]{1,6}|\w+);)|[<>"']/gi, (char) =>
    escapeHtml(char),
  );

const marked = new Marked({
  gfm: true,
  breaks: false,
  async: false,
  renderer: {
    html(token: Tokens.HTML | Tokens.Tag) {
      const text = escapeHtml(token.text);
      return token.block ? `<p>${text}</p>\n` : text;
    },
    // marked leaves text unescaped after an inline <code>, <pre> or <script>
    // tag, even though the tag itself is escaped above.
    text(token: Tokens.Text | Tokens.Escape) {
      return "tokens" in token && token.tokens
        ? this.parser.parseInline(token.tokens)
        : escapeText(token.text);
    },
    // Task list boxes would be written into the text escaped above.
    checkbox() {
      return "";
    },
    link(token: Tokens.Link) {
      const text = this.parser.parseInline(token.tokens);
      return isHttp(token.href)
        ? `<a href="${escapeHtml(token.href)}" target="_blank" rel="noopener">${text}</a>`
        : text;
    },
    image(token: Tokens.Image) {
      return escapeHtml(token.text);
    },
    // The issue title is the only h1.
    heading(token: Tokens.Heading) {
      const level = Math.max(2, token.depth);
      return `<h${level}>${this.parser.parseInline(token.tokens)}</h${level}>\n`;
    },
    // An article is a paragraph starting with a bold link: the title, then
    // after a hard break the summary.
    paragraph(token: Tokens.Paragraph) {
      const [first, ...rest] = token.tokens;
      const isArticle =
        first?.type === "strong" &&
        first.tokens?.length === 1 &&
        first.tokens[0].type === "link";
      if (!isArticle) {
        return `<p>${this.parser.parseInline(token.tokens)}</p>\n`;
      }
      const title = this.parser.parseInline(first.tokens!);
      const summary = this.parser
        .parseInline(rest[0]?.type === "br" ? rest.slice(1) : rest)
        .trim();
      return `<h2>${title}</h2>\n${summary ? `<p>${summary}</p>\n` : ""}`;
    },
  },
});

export const renderMarkdown = (markdown: string): string =>
  marked.parse(markdown, { async: false });

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

const decodeEntities = (text: string) =>
  text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (entity, name: string) => {
    if (name[0] !== "#") return ENTITIES[name] ?? entity;
    const code =
      name[1].toLowerCase() === "x"
        ? parseInt(name.slice(2), 16)
        : Number(name.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
  });

const plainText = (tokens: Token[]): string =>
  tokens
    .map((token) => {
      if ("tokens" in token && token.tokens) return plainText(token.tokens);
      if (token.type === "br") return " ";
      return "text" in token ? String(token.text) : token.raw;
    })
    .join("");

/** The bold links, and in old issues the listed ones: not the sign-off. */
const titleLinks = (tokens: Token[], inTitle = false): Tokens.Link[] =>
  tokens.flatMap((token) => {
    if (token.type === "link") return inTitle ? [token as Tokens.Link] : [];
    if (token.type === "list") {
      return titleLinks((token as Tokens.List).items, true);
    }
    return "tokens" in token && token.tokens
      ? titleLinks(token.tokens, inTitle || token.type === "strong")
      : [];
  });

/** Plain text of the first article titles, without their read time. */
export const articleTitles = (markdown: string, count: number): string[] =>
  titleLinks(marked.lexer(markdown))
    .filter((link) => isHttp(link.href))
    .slice(0, count)
    .map((link) =>
      decodeEntities(plainText(link.tokens))
        .replace(/\s*\(\d+ min\)\s*$/, "")
        .trim(),
    );
