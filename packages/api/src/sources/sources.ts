import { NewsletterEnum } from '@readfyi/shared';
import { AI_SOURCES } from './ai.sources';
import { FOUNDER_SOURCES } from './founder.sources';
import { MARKETER_SOURCES } from './marketer.sources';

/**
 * Hand-picked content sources, one list per newsletter.
 *
 * The runtime source list is src/assets/sources.csv. Articles from it are
 * stored, scored per newsletter by Jev and ranked (see ArticleScraperService,
 * ArticleScoringService and ArticlesService). These TS lists are kept as the
 * curated origin of that CSV.
 */

export interface SourceConfig {
  name: string;
  /** Person or publication behind the source, for attribution. */
  author?: string;
  feedUrl: string;
  homepageUrl: string;
  /**
   * 'none': full article is freely readable.
   * 'partial': some posts are paywalled or the feed only carries a teaser;
   * skip the item or use it as a quick link when no full text is available.
   */
  paywall: 'none' | 'partial';
  /** Rough posting frequency, used to sanity-check the "recent items" window. */
  cadence: 'daily' | 'weekly' | 'monthly' | 'irregular';
  enabled: boolean;
  notes?: string;
}

/**
 * Sources per newsletter. Every newsletter needs an entry, so adding one to
 * NewsletterEnum fails to compile until it has a source list.
 */
export const SOURCES_BY_NEWSLETTER: Record<NewsletterEnum, SourceConfig[]> = {
  [NewsletterEnum.AI]: AI_SOURCES,
  [NewsletterEnum.Founder]: FOUNDER_SOURCES,
  [NewsletterEnum.Marketer]: MARKETER_SOURCES,
};
