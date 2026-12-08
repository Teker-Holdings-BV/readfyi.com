/** Articles older than this (by publishedAt, else scrapedAt) are not sent. */
export const CANDIDATE_MAX_AGE_MINUTES = 2880;

/** Relevance halves every 48 hours of article age. */
export const RECENCY_HALF_LIFE_MINUTES = 2880;

export interface RankCandidate {
  uuid: string;
  url: string;
  title: string;
  source: string;
  /** 0-100. */
  relevance: number;
  publishedAt: Date | null;
  scrapedAt: Date;
}

export interface RankedArticle extends RankCandidate {
  ageMinutes: number;
  rank: number;
}

const MS_PER_MINUTE = 60_000;

/**
 * Ranks candidates by relevance x 0.5^(ageMinutes / 2880) and drops the ones
 * older than 48 hours. Age is measured from publishedAt, or scrapedAt when
 * the article has no date. Ties go to the newer article. There is no minimum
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
    if (rawAge > CANDIDATE_MAX_AGE_MINUTES) continue;
    // A future-dated item must not rank above its relevance.
    const ageMinutes = Math.max(0, rawAge);
    ranked.push({
      ...candidate,
      ageMinutes,
      rank:
        candidate.relevance * 0.5 ** (ageMinutes / RECENCY_HALF_LIFE_MINUTES),
    });
  }
  return ranked.sort((a, b) => b.rank - a.rank || a.ageMinutes - b.ageMinutes);
}
