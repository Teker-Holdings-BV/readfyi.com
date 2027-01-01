/**
 * Schedule of the daily jobs. All times are UTC: the code only deals with UTC
 * (the issue day is the UTC calendar day too).
 *
 * Lives in common/ so both `sources` and `newsletters` can import it without
 * an import cycle (newsletters already imports sources).
 *
 * Three jobs per day:
 *   VERIFICATION_REMINDER_CRON  emails people who signed up 24-48h earlier and
 *                 did not confirm (VerificationReminderService)
 *   PREPARE_CRON  scrape → cleanup → score → draft (PreparePipelineService,
 *                 in src/pipeline)
 *   SEND_CRON     emails today's drafted issue (NewsletterSenderService)
 * The gap between Prepare and Send is reserved for editorial changes before
 * sending.
 *
 * Crons live in memory, so a restart across 08:00, 09:00 or 11:00 skips that
 * run. On startup the catch-up (pipeline/catch-up.ts) makes up for a missed
 * Prepare. It never sends: a missed Send is only logged, and can be run by
 * hand. A missed reminder is never made up.
 */
export const PIPELINE_TIME_ZONE = 'UTC';

/** Reminds unverified subscribers to confirm. Daily at 08:00 UTC. */
export const VERIFICATION_REMINDER_CRON = '0 8 * * *';
/** Prepares today's articles. Daily at 09:00 UTC. */
export const PREPARE_CRON = '0 9 * * *';
/** Sends the newsletters. Daily at 11:00 UTC. */
export const SEND_CRON = '0 11 * * *';

/**
 * The time of day of a daily cron ('m h * * *', integer minute and hour), so
 * other code can derive it from the crons above instead of repeating it. Throws
 * for any other expression.
 */
export function dailyCronTime(cron: string): { hour: number; minute: number } {
  const match = /^(\d{1,2}) (\d{1,2}) \* \* \*$/.exec(cron.trim());
  if (!match) throw new Error(`Not a daily cron: ${cron}`);
  const minute = Number(match[1]);
  const hour = Number(match[2]);
  if (minute > 59 || hour > 23) throw new Error(`Not a daily cron: ${cron}`);
  return { hour, minute };
}
