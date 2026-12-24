import { NewsletterEnum } from '@readfyi/shared';
import { dailyCronTime, PREPARE_CRON, SEND_CRON } from '../common/schedule';

/** Today's issue of one newsletter, as far as the catch-up needs to know. */
export interface DayIssue {
  newsletter: NewsletterEnum;
  sentAt: Date | null;
}

export interface CatchUpPlan {
  /** Run Prepare (drafting only missing issues). */
  prepare: boolean;
  /** The newsletters without an issue today. */
  missing: NewsletterEnum[];
  /** The newsletters whose drafted issue is unsent after the Send time. */
  unsent: NewsletterEnum[];
}

// PIPELINE_TIME_ZONE (common/schedule.ts) is UTC, so the UTC clock is the
// pipeline's clock.
const minutesOfDay = (now: Date) =>
  now.getUTCHours() * 60 + now.getUTCMinutes();
const atMinutes = ({ hour, minute }: { hour: number; minute: number }) =>
  hour * 60 + minute;

/**
 * What a startup should make up for, given the time and today's issues.
 * Pure: the Nest hook (PipelineCatchUpService) does the reading and running.
 *
 *   before the Prepare time (09:00)   nothing
 *   from then on                      Prepare when a newsletter has no issue
 *   from the Send time (11:00)        also report unsent issues
 *
 * A startup never sends: only the Send cron or a manual run emails subscribers.
 * The times come from PREPARE_CRON and SEND_CRON, so they are not repeated.
 */
export function planCatchUp(
  now: Date,
  issues: readonly DayIssue[],
  newsletters: readonly NewsletterEnum[] = Object.values(NewsletterEnum),
): CatchUpPlan {
  const minutes = minutesOfDay(now);
  if (minutes < atMinutes(dailyCronTime(PREPARE_CRON))) {
    return { prepare: false, missing: [], unsent: [] };
  }

  const missing = newsletters.filter(
    (newsletter) => !issues.some((issue) => issue.newsletter === newsletter),
  );
  const unsent =
    minutes >= atMinutes(dailyCronTime(SEND_CRON))
      ? issues.filter((issue) => !issue.sentAt).map((i) => i.newsletter)
      : [];
  return { prepare: missing.length > 0, missing, unsent };
}
