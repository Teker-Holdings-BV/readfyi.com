/** Which of the Worker's pages a path is, if any. */

import type { Newsletter } from "./newsletters.ts";

export type Route =
  | {
      kind: "issue";
      newsletter: Newsletter;
      date: string;
      trailingSlash: boolean;
    }
  | { kind: "archive"; newsletter: Newsletter; trailingSlash: boolean }
  | { kind: "sitemap"; trailingSlash: false };

/** A real calendar day written as 'YYYY-MM-DD', the same rule as in the API. */
export const isIssueDate = (value: unknown): value is string => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const day = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(value);
};

const PATH = /^\/newsletters\/([^/]+)\/issues(?:\/([^/]+))?(\/)?$/;

export const matchRoute = (
  pathname: string,
  findNewsletter: (id: string) => Newsletter | null,
): Route | null => {
  if (pathname === "/sitemap.xml") {
    return { kind: "sitemap", trailingSlash: false };
  }

  const [, id, date, slash] = PATH.exec(pathname) ?? [];
  const newsletter = id ? findNewsletter(id) : null;
  if (!newsletter) return null;

  const trailingSlash = slash !== undefined;
  if (date === undefined) {
    return { kind: "archive", newsletter, trailingSlash };
  }
  return isIssueDate(date)
    ? { kind: "issue", newsletter, date, trailingSlash }
    : null;
};
