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
 *
 * Crons live in memory, so a restart across 09:00 or 11:00 skips that run. On
 * startup the catch-up (pipeline/catch-up.ts) makes up for it: Prepare after
 * PREPARE_CRON's time, Send between SEND_CRON's time and
 * CATCH_UP_SEND_CUTOFF_HOUR.
 */
export const PIPELINE_TIME_ZONE = 'UTC';

/** Prepares today's articles. Daily at 09:00 UTC. */
export const PREPARE_CRON = '0 9 * * *';
/** Sends the newsletters. Daily at 11:00 UTC. */
export const SEND_CRON = '0 11 * * *';

/**
 * The UTC hour after which the startup catch-up no longer sends: a newsletter
 * that arrives in the evening is worse than one skipped day.
 */
export const CATCH_UP_SEND_CUTOFF_HOUR = 18;

/**
 * The time of day of a daily cron ('m h * * *', integer minute and hour), so
 * other code can derive it from PREPARE_CRON / SEND_CRON instead of repeating
 * it. Throws for any other expression.
 */
export function dailyCronTime(cron: string): { hour: number; minute: number } {
  const match = /^(\d{1,2}) (\d{1,2}) \* \* \*$/.exec(cron.trim());
  if (!match) throw new Error(`Not a daily cron: ${cron}`);
  const minute = Number(match[1]);
  const hour = Number(match[2]);
  if (minute > 59 || hour > 23) throw new Error(`Not a daily cron: ${cron}`);
  return { hour, minute };
}
