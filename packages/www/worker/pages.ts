/** The issue page, the archive page and the outage page. */

import type { Issue, IssueListEntry } from "./api.ts";
import { escapeHtml, renderDocument, serializeJsonLd, SITE_URL } from "./html.ts";
import { articleTitles, renderMarkdown } from "./markdown.ts";
import type { Newsletter } from "./newsletters.ts";

const SHARE_IMAGE = `${SITE_URL}/img/fyi-share.png`;
const DESCRIPTION_LENGTH = 160;

const ORGANIZATION = { "@type": "Organization", name: "FYI", url: SITE_URL };

const dateFormat = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "long",
  day: "numeric",
  timeZone: "UTC",
});

/** "December 22, 2026" for the UTC day '2026-12-22'. */
const formatDate = (issueDate: string) =>
  dateFormat.format(new Date(`${issueDate}T00:00:00Z`));

const time = (issueDate: string) =>
  `<time datetime="${issueDate}">${formatDate(issueDate)}</time>`;

const archivePath = (newsletter: Newsletter) =>
  `/newsletters/${newsletter.id}/issues`;

const truncate = (text: string, length: number) => {
  if (text.length <= length) return text;
  const cut = text.slice(0, length);
  return `${cut.slice(0, cut.lastIndexOf(" ")).replace(/[\s·,:;]+$/, "")}…`;
};

const meta = (attribute: "name" | "property", key: string, content: string) =>
  `<meta ${attribute}="${key}" content="${escapeHtml(content)}">`;

/** Title, description, canonical URL, share tags and structured data. */
const seoHead = ({
  title,
  description,
  url,
  type,
  publishedTime,
  data,
}: {
  title: string;
  description: string;
  url: string;
  type: "article" | "website";
  publishedTime?: string;
  data: object[];
}) =>
  [
    `<title>${escapeHtml(title)}</title>`,
    meta("name", "description", description),
    `<link rel="canonical" href="${url}">`,
    meta("property", "og:type", type),
    meta("property", "og:title", title),
    meta("property", "og:description", description),
    meta("property", "og:url", url),
    meta("property", "og:site_name", "FYI"),
    meta("property", "og:image", SHARE_IMAGE),
    meta("property", "og:image:width", "1200"),
    meta("property", "og:image:height", "630"),
    meta("property", "og:image:alt", "FYI"),
    ...(publishedTime
      ? [meta("property", "article:published_time", publishedTime)]
      : []),
    meta("name", "twitter:card", "summary_large_image"),
    meta("name", "twitter:title", title),
    meta("name", "twitter:description", description),
    meta("name", "twitter:image", SHARE_IMAGE),
    // PostHog, the only tracking here (src/lib/issue-analytics.ts).
    `<script src="/issue-analytics.js" defer></script>`,
    `<script type="application/ld+json">${serializeJsonLd({
      "@context": "https://schema.org",
      "@graph": data,
    })}</script>`,
  ].join("\n");

const breadcrumbs = (...items: [name: string, url: string][]) => ({
  "@type": "BreadcrumbList",
  itemListElement: items.map(([name, item], i) => ({
    "@type": "ListItem",
    position: i + 1,
    name,
    item,
  })),
});

const signupButton = ({ id, label }: Newsletter, issueDate?: string) => {
  const date = issueDate ? ` data-issue-date="${issueDate}"` : "";
  return `<a class="button" href="/newsletters/${id}" data-signup data-newsletter="${id}"${date}>Subscribe to FYI: ${escapeHtml(label)}</a>`;
};

const shareLink = (name: string, url: string) =>
  `<a href="${escapeHtml(url)}" target="_blank" rel="noopener">${name}</a>`;

const shareLinks = (url: string, title: string) =>
  `<p class="share">Share:${shareLink(
    "LinkedIn",
    `https://www.linkedin.com/sharing/share-offsite/?${new URLSearchParams({ url })}`,
  )}${shareLink(
    "X",
    `https://x.com/intent/post?${new URLSearchParams({ url, text: title })}`,
  )}</p>`;

export const renderIssuePage = (
  newsletter: Newsletter,
  issue: Issue,
): string => {
  const archive = archivePath(newsletter);
  const archiveUrl = `${SITE_URL}${archive}`;
  const url = `${archiveUrl}/${issue.issueDate}`;
  const name = `FYI: ${newsletter.label}`;
  const titles = articleTitles(issue.markdown, 5).join(" · ");
  const date = `${name}, ${formatDate(issue.issueDate)}`;
  const description = truncate(
    titles ? `${date}: ${titles}` : date,
    DESCRIPTION_LENGTH,
  );

  const neighbour = (rel: "prev" | "next", link: Issue["previous"]) => {
    if (!link) return "";
    const label = rel === "prev" ? "Previous" : "Next";
    return `<a href="${archive}/${link.issueDate}" rel="${rel}">${label}: ${escapeHtml(link.title)}</a>\n`;
  };

  return renderDocument({
    head: seoHead({
      title: issue.title,
      description,
      url,
      type: "article",
      publishedTime: issue.sentAt,
      data: [
        {
          "@type": "Article",
          headline: issue.title,
          datePublished: issue.sentAt,
          image: [SHARE_IMAGE],
          author: ORGANIZATION,
          publisher: ORGANIZATION,
          mainEntityOfPage: url,
        },
        breadcrumbs(
          ["FYI", `${SITE_URL}/`],
          [`${name} issues`, archiveUrl],
          [issue.title, url],
        ),
      ],
    }),
    main: `<article>
<h1>${escapeHtml(issue.title)}</h1>
<p class="muted"><a href="${archive}">${escapeHtml(name)}</a> · ${time(issue.issueDate)}</p>
${renderMarkdown(issue.markdown)}</article>
<div class="actions">
${signupButton(newsletter, issue.issueDate)}
${shareLinks(url, issue.title)}
</div>
<nav class="pager" aria-label="More issues">
${neighbour("prev", issue.previous)}${neighbour("next", issue.next)}<a href="${archive}">All issues</a>
</nav>`,
  });
};

export const renderArchivePage = (
  newsletter: Newsletter,
  issues: IssueListEntry[],
): string => {
  const archive = archivePath(newsletter);
  const url = `${SITE_URL}${archive}`;
  const name = `FYI: ${newsletter.label}`;
  const title = `${name} newsletter archive`;
  const description = `All past issues of ${name}, the daily newsletter from FYI. Read what was sent and subscribe.`;

  const items = issues
    .map(
      (issue) =>
        `<li><a href="${archive}/${issue.issueDate}">${escapeHtml(issue.title)}</a><br><span class="muted">${time(issue.issueDate)}</span></li>`,
    )
    .join("\n");

  return renderDocument({
    head: seoHead({
      title,
      description,
      url,
      type: "website",
      data: [
        { "@type": "CollectionPage", name: title, description, url },
        breadcrumbs(["FYI", `${SITE_URL}/`], [`${name} issues`, url]),
      ],
    }),
    main: `<h1>${escapeHtml(name)} issues</h1>
<div class="actions">
${signupButton(newsletter)}
</div>
${items ? `<ul class="archive">\n${items}\n</ul>` : "<p>No issues yet.</p>"}`,
  });
};

export const renderUnavailablePage = (): string =>
  renderDocument({
    head: `<title>FYI</title>\n<meta name="robots" content="noindex">`,
    main: `<h1>Back in a few minutes</h1>
<p>This page is temporarily unavailable. Please try again shortly.</p>`,
  });
