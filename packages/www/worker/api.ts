/** The public issue endpoints of the API. */

import { isIssueDate } from "./routes.ts";

const TIMEOUT_MS = 5_000;

export interface IssueLink {
  issueDate: string;
  title: string;
}

export interface Issue extends IssueLink {
  markdown: string;
  sentAt: string;
  previous: IssueLink | null;
  next: IssueLink | null;
}

export interface IssueListEntry extends IssueLink {
  sentAt: string;
}

type Json = Record<string, unknown>;

const get = (host: string, path: string): Promise<Response> =>
  fetch(`${host.replace(/\/$/, "")}${path}`, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

const unexpected = (path: string, what: string) =>
  new Error(`The API answered ${what} for ${path}`);

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null;

const isLink = (value: unknown): value is Json & IssueLink =>
  isObject(value) &&
  isIssueDate(value.issueDate) &&
  typeof value.title === "string";

const isTimestamp = (value: unknown): value is string =>
  typeof value === "string" && !Number.isNaN(Date.parse(value));

const toLink = (value: unknown, path: string): IssueLink | null => {
  if (value === undefined || value === null) return null;
  if (!isLink(value)) throw unexpected(path, "a bad link");
  return { issueDate: value.issueDate, title: value.title };
};

/** Null when there is no sent issue for that day; throws when the API fails. */
export const fetchIssue = async (
  host: string,
  newsletter: string,
  date: string,
): Promise<Issue | null> => {
  const path = `/newsletters/${newsletter}/issues/${date}`;
  const response = await get(host, path);
  if (response.status === 404 || response.status === 400) return null;
  if (response.status !== 200) throw unexpected(path, `${response.status}`);

  const body: unknown = await response.json();
  if (
    !isLink(body) ||
    typeof body.markdown !== "string" ||
    !isTimestamp(body.sentAt)
  ) {
    throw unexpected(path, "a bad issue");
  }
  return {
    issueDate: body.issueDate,
    title: body.title,
    markdown: body.markdown,
    sentAt: body.sentAt,
    previous: toLink(body.previous, path),
    next: toLink(body.next, path),
  };
};

/**
 * All sent issues, newest first. The endpoint answers 200 for every known
 * newsletter, so anything else is a failure: a 404 means the API is older than
 * the website.
 */
export const fetchIssueList = async (
  host: string,
  newsletter: string,
): Promise<IssueListEntry[]> => {
  const path = `/newsletters/${newsletter}/issues`;
  const response = await get(host, path);
  if (response.status !== 200) throw unexpected(path, `${response.status}`);

  const body: unknown = await response.json();
  const issues = isObject(body) ? body.issues : undefined;
  if (!Array.isArray(issues)) throw unexpected(path, "a bad list");

  return issues.map((issue: unknown) => {
    if (!isLink(issue) || !isTimestamp(issue.sentAt)) {
      throw unexpected(path, "a bad list entry");
    }
    return {
      issueDate: issue.issueDate,
      title: issue.title,
      sentAt: issue.sentAt,
    };
  });
};
