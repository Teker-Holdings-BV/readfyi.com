/**
 * Schedule of the daily article pipeline. All times are UTC: the code only
 * deals with UTC (the issue day is the UTC calendar day too).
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
export const PIPELINE_TIME_ZONE = 'UTC';

/** Prepares today's articles. Daily at 09:00 UTC. */
export const PREPARE_CRON = '0 9 * * *';
/** Sends the newsletters. Daily at 11:00 UTC. */
export const SEND_CRON = '0 11 * * *';
