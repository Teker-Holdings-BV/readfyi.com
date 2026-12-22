// The only module that imports @readfyi/shared: that import works in the
// Worker bundle but fails in plain Node, where the unit tests run.
import { capitalizeFirst, enUS, NewsletterEnum } from "@readfyi/shared";

export interface Newsletter {
  id: string;
  /** As in the emails: "AI", "Founder", "Marketer". */
  label: string;
}

export const newsletterIds = Object.values(NewsletterEnum) as string[];

/** Null for anything that is not a newsletter, such as the role landing pages. */
export const findNewsletter = (id: string): Newsletter | null =>
  newsletterIds.includes(id)
    ? { id, label: capitalizeFirst(enUS[id as NewsletterEnum]) }
    : null;
