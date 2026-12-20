import { NewsletterEnum } from '@readfyi/shared';
import {
  CATCH_UP_SEND_CUTOFF_HOUR,
  dailyCronTime,
  PREPARE_CRON,
  SEND_CRON,
} from '../common/schedule';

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
  /** Run Send. */
  send: boolean;
  /** There are unsent issues, but it is too late in the day to send them. */
  tooLateToSend: boolean;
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
 *   from the Send time (11:00)        Send when an issue is unsent...
 *   from CATCH_UP_SEND_CUTOFF_HOUR    ...but not any more: too late to send
 *
 * The times come from PREPARE_CRON and SEND_CRON, so they are not repeated.
 */
export function planCatchUp(
  now: Date,
  issues: readonly DayIssue[],
  newsletters: readonly NewsletterEnum[] = Object.values(NewsletterEnum),
): CatchUpPlan {
  const minutes = minutesOfDay(now);
  if (minutes < atMinutes(dailyCronTime(PREPARE_CRON))) {
    return { prepare: false, missing: [], send: false, tooLateToSend: false };
  }

  const missing = newsletters.filter(
    (newsletter) => !issues.some((issue) => issue.newsletter === newsletter),
  );
  const plan: CatchUpPlan = {
    prepare: missing.length > 0,
    missing,
    send: false,
    tooLateToSend: false,
  };

  if (minutes >= atMinutes(dailyCronTime(SEND_CRON))) {
    const unsent = issues.some((issue) => !issue.sentAt);
    const tooLate = minutes >= CATCH_UP_SEND_CUTOFF_HOUR * 60;
    plan.send = unsent && !tooLate;
    plan.tooLateToSend = unsent && tooLate;
  }
  return plan;
}
