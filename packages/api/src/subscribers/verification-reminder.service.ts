import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { isProdLike } from '@readfyi/shared';
import {
  dailyCronTime,
  PIPELINE_TIME_ZONE,
  VERIFICATION_REMINDER_CRON,
} from 'src/common/schedule';
import {
  ACCOUNT_LEVEL_ERRORS,
  sendRatePerSecond,
  sleep,
} from 'src/email/bulk-send';
import { EmailService } from 'src/email/email.service';
import { buildVerificationReminderEmail } from './confirmation-emails';
import { SubscribersService } from './subscribers.service';

const HOUR_MS = 60 * 60 * 1000;

/**
 * The signup times a reminder run covers: 24 to 48 hours before the scheduled
 * 08:00 UTC of the UTC day of `now`. The actual run time is ignored on purpose,
 * so the windows of consecutive days neither overlap nor leave a gap. Nothing
 * is saved about sent reminders: this is what prevents a second one.
 */
export function reminderWindow(now: Date) {
  const { hour, minute } = dailyCronTime(VERIFICATION_REMINDER_CRON);
  const scheduled = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
    hour,
    minute,
  );
  return {
    createdAfter: new Date(scheduled - 48 * HOUR_MS),
    createdUntil: new Date(scheduled - 24 * HOUR_MS),
  };
}

export interface ReminderRunSummary {
  recipients: number;
  sent: number;
  failed: number;
  /** True when an account-level SES error stopped the run. */
  stopped: boolean;
}

/** Reminds people who signed up a day ago to confirm their email address. */
@Injectable()
export class VerificationReminderService {
  private readonly logger = new Logger(VerificationReminderService.name);
  private running = false;

  constructor(
    private readonly config: ConfigService,
    private readonly subscribersService: SubscribersService,
    private readonly emailService: EmailService,
  ) {}

  /** Returns null when the run is skipped. */
  @Cron(VERIFICATION_REMINDER_CRON, {
    name: 'verification-reminder',
    timeZone: PIPELINE_TIME_ZONE,
  })
  async sendReminders(): Promise<ReminderRunSummary | null> {
    if (this.running) {
      this.logger.warn('Previous reminder run is still in progress; skipping.');
      return null;
    }

    const wwwHost = this.config.get<string>('WWW_HOST');
    if (isProdLike() && !wwwHost) {
      this.logger.error(
        'Reminder run aborted: WWW_HOST must be set for the confirm and unsubscribe links.',
      );
      return null;
    }

    this.running = true;
    try {
      return await this.sendToUnverified(wwwHost ?? 'http://localhost:3001');
    } finally {
      this.running = false;
    }
  }

  private async sendToUnverified(wwwHost: string): Promise<ReminderRunSummary> {
    const { createdAfter, createdUntil } = reminderWindow(new Date());
    const recipients =
      await this.subscribersService.findUnverifiedCreatedBetween(
        createdAfter,
        createdUntil,
      );
    const summary: ReminderRunSummary = {
      recipients: recipients.length,
      sent: 0,
      failed: 0,
      stopped: false,
    };

    this.logger.log(
      `Sending the verification reminder to ${recipients.length} subscribers.`,
    );

    const delayMs = 1000 / sendRatePerSecond(this.config);

    for (const recipient of recipients) {
      const startedAt = Date.now();
      try {
        await this.emailService.send(
          buildVerificationReminderEmail(recipient, wwwHost),
        );
        summary.sent++;
      } catch (error) {
        summary.failed++;
        const name = (error as { name?: string })?.name ?? '';
        // SesMailProvider already logged the details for this recipient.
        if (ACCOUNT_LEVEL_ERRORS.has(name)) {
          this.logger.error(
            `Reminder run stopped: SES returned ${name}, so no further emails are sent.`,
          );
          summary.stopped = true;
          break;
        }
      }
      // Stay below the SES max send rate (14/s on this account).
      await sleep(Math.max(0, delayMs - (Date.now() - startedAt)));
    }

    this.logger.log(
      `Finished the verification reminder: ${summary.sent} sent, ${summary.failed} failed${summary.stopped ? ', run stopped' : ''}.`,
    );
    return summary;
  }
}
