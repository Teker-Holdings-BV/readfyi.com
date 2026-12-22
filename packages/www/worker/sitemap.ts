/** The exported sitemap plus every archive and issue URL. */

import type { IssueListEntry } from "./api.ts";
import { escapeHtml, SITE_URL } from "./html.ts";

export interface NewsletterIssues {
  newsletter: string;
  issues: IssueListEntry[];
}

const entry = (url: string, lastModified: number) =>
  `<url>\n<loc>${escapeHtml(url)}</loc>\n<lastmod>${new Date(lastModified).toISOString()}</lastmod>\n</url>\n`;

export const buildSitemap = (
  staticXml: string,
  lists: NewsletterIssues[],
): string => {
  const end = staticXml.lastIndexOf("</urlset>");
  if (end < 0) {
    throw new Error("The static sitemap has no closing urlset tag");
  }

  const entries = lists.flatMap(({ newsletter, issues }) => {
    if (issues.length === 0) return [];
    const archive = `${SITE_URL}/newsletters/${newsletter}/issues`;
    const sent = issues.map((issue) => Date.parse(issue.sentAt));
    return [
      entry(archive, Math.max(...sent)),
      ...issues.map((issue, i) =>
        entry(`${archive}/${issue.issueDate}`, sent[i]),
      ),
    ];
  });

  return staticXml.slice(0, end) + entries.join("") + staticXml.slice(end);
};
