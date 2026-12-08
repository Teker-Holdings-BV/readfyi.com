/**
 * Schedule of the daily article pipeline, in PIPELINE_TIME_ZONE.
 *
 * Lives in common/ so both `sources` and `newsletters` can import it without
 * an import cycle (newsletters already imports sources).
 */
export const PIPELINE_TIME_ZONE = 'Europe/Amsterdam';

/** Deletes articles scraped more than 30 days ago. Daily at 09:30. */
export const CLEANUP_CRON = '30 9 * * *';
/** Fetches the feeds and stores new articles. Daily at 10:00. */
export const SCRAPE_CRON = '0 10 * * *';
/** Scores unscored articles with Jev. Daily at 11:00. */
export const SCORE_CRON = '0 11 * * *';
// The newsletter itself is sent daily at 12:00 (see NEWSLETTER_CRON).
