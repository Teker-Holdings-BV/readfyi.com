/**
 * Only articles scraped this recently are candidates. With one Prepare run
 * and one Send per day, each article is eligible for exactly one issue, so
 * issues never repeat yesterday's articles.
 */
export const CANDIDATE_MAX_SCRAPE_AGE_MINUTES = 1440;

/** Relevance halves every 48 hours of article age. */
export const RECENCY_HALF_LIFE_MINUTES = 2880;

export interface RankCandidate {
  uuid: string;
  url: string;
  title: string;
  source: string;
  /** 0-100. */
  relevance: number;
  /** 0-100. */
  value: number;
  /** 0-100, or null when this article has no click-appeal score yet. */
  clickAppeal: number | null;
  /** Characters of the full content (articles.contentCharsLength). */
  contentCharsLength: number;
  /** Feed text; the query may return only its first characters. */
  content: string;
  publishedAt: Date | null;
  scrapedAt: Date;
}

export interface RankedArticle extends RankCandidate {
  ageMinutes: number;
  rank: number;
}

const MS_PER_MINUTE = 60_000;

/**
 * Ranks candidates by relevance x value / 100 x 0.5^(ageMinutes / 2880).
 * Multiplying means an article must be both relevant and valuable (not 101
 * material) for this reader to rank high; a 30-day simulation showed this
 * beat weighted sums. Age is measured
 * from publishedAt, or scrapedAt when the article has no date. Which articles
 * are candidates is decided by the caller (see CANDIDATE_MAX_SCRAPE_AGE_MINUTES). Ties go to the newer article. There is no minimum
 * relevance and no per-source cap.
 */
export function rankArticles(
  candidates: readonly RankCandidate[],
  now: Date,
): RankedArticle[] {
  const ranked: RankedArticle[] = [];
  for (const candidate of candidates) {
    const published = candidate.publishedAt ?? candidate.scrapedAt;
    const rawAge = (now.getTime() - published.getTime()) / MS_PER_MINUTE;
    // A future-dated item must not rank above its relevance.
    const ageMinutes = Math.max(0, rawAge);
    ranked.push({
      ...candidate,
      ageMinutes,
      rank:
        ((candidate.relevance * candidate.value) / 100) *
        0.5 ** (ageMinutes / RECENCY_HALF_LIFE_MINUTES),
    });
  }
  return ranked.sort((a, b) => b.rank - a.rank || a.ageMinutes - b.ageMinutes);
}
