/**
 * Schedule of the daily article pipeline, in PIPELINE_TIME_ZONE.
 *
 * Lives in common/ so both `sources` and `newsletters` can import it without
 * an import cycle (newsletters already imports sources).
 *
 * Two jobs per day:
 *   PREPARE_CRON  scrape → cleanup → score → draft (PreparePipelineService,
 *                 in src/pipeline)
 *   SEND_CRON     emails today's drafted issue (NewsletterSenderService)
 * The gap between them is reserved for editorial changes before sending.
 */
export const PIPELINE_TIME_ZONE = 'Europe/Amsterdam';

/** Prepares today's articles. Daily at 10:00. */
export const PREPARE_CRON = '0 10 * * *';
/** Sends the newsletters. Daily at 12:00. */
export const SEND_CRON = '0 12 * * *';
