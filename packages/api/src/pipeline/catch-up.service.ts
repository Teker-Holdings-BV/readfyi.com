import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NewsletterEnum } from '@readfyi/shared';
import { CATCH_UP_SEND_CUTOFF_HOUR } from '../common/schedule';
import { issueDateFor } from '../issues/issue-content';
import { IssuesService } from '../issues/issues.service';
import { NewsletterSenderService } from '../newsletters/newsletter-sender.service';
import { DayIssue, planCatchUp } from './catch-up';
import { PreparePipelineService } from './prepare-pipeline.service';

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/**
 * Makes up for a Prepare or Send run that a restart made the in-memory crons
 * miss. On startup, in the background, it follows planCatchUp: Prepare (only
 * the missing drafts) after 09:00 UTC, Send between 11:00 and 18:00 UTC.
 *
 * It never blocks or fails startup. Set PIPELINE_CATCH_UP=false to switch it
 * off (the manual scripts do; a local `start:dev` with real mail credentials
 * and a seeded database may want it too).
 */
@Injectable()
export class PipelineCatchUpService implements OnApplicationBootstrap {
  private readonly logger = new Logger(PipelineCatchUpService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly prepare: PreparePipelineService,
    private readonly sender: NewsletterSenderService,
    private readonly issues: IssuesService,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.get<string>('PIPELINE_CATCH_UP') === 'false') {
      this.logger.log('Startup catch-up is off (PIPELINE_CATCH_UP=false).');
      return;
    }
    // Not awaited: Prepare takes minutes, and startup must not wait for it.
    void this.catchUp().catch((error: unknown) => {
      this.logger.error(`Startup catch-up failed: ${errorMessage(error)}`);
    });
  }

  async catchUp(): Promise<void> {
    let plan = planCatchUp(new Date(), await this.readTodaysIssues());

    if (plan.prepare) {
      this.logger.warn(
        `Startup catch-up: no issue yet for ${plan.missing.join(', ')} on ${issueDateFor(new Date())}; running Prepare for the missing issues.`,
      );
      await this.prepare.prepareMissingDrafts();
      // Prepare takes a while: decide about Send on the state and time after it.
      plan = planCatchUp(new Date(), await this.readTodaysIssues());
    }

    if (plan.send) {
      this.logger.warn(
        "Startup catch-up: today's issues are not sent yet; running Send.",
      );
      // Send skips issues that were already sent, and has its own fallback for
      // issues that are still missing.
      await this.sender.sendNewsletters();
    } else if (plan.tooLateToSend) {
      this.logger.warn(
        `Startup catch-up: today's issues are not sent yet, but it is past ${CATCH_UP_SEND_CUTOFF_HOUR}:00 UTC, so they are not sent.`,
      );
    } else {
      this.logger.log('Startup catch-up: nothing to do.');
    }
  }

  private async readTodaysIssues(): Promise<DayIssue[]> {
    const issueDate = issueDateFor(new Date());
    const issues: DayIssue[] = [];
    for (const newsletter of Object.values(NewsletterEnum)) {
      const issue = await this.issues.findForDay(newsletter, issueDate);
      if (issue) issues.push({ newsletter, sentAt: issue.sentAt });
    }
    return issues;
  }
}
