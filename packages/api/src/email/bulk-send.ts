import type { ConfigService } from '@nestjs/config';

/** Shared by the jobs that email many people: newsletters and reminders. */

/** SES errors that affect every send: stop the run instead of retrying. */
export const ACCOUNT_LEVEL_ERRORS = new Set([
  'AccountSuspendedException',
  'SendingPausedException',
]);

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** NEWSLETTER_SEND_RATE, or 14 (the SES max send rate on this account). */
export function sendRatePerSecond(config: ConfigService): number {
  const rate = Number(config.get<string>('NEWSLETTER_SEND_RATE'));
  return Number.isFinite(rate) && rate > 0 ? rate : 14;
}
