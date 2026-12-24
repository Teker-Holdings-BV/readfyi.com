import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NewsletterEnum } from '@readfyi/shared';
import { issueDateFor } from '../issues/issue-content';
import { IssuesService } from '../issues/issues.service';
import { DayIssue, planCatchUp } from './catch-up';
import { PreparePipelineService } from './prepare-pipeline.service';

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/**
 * Makes up for a Prepare run that a restart made the in-memory cron miss. On
 * startup, in the background, it follows planCatchUp: Prepare (only the missing
 * drafts) after 09:00 UTC. It never sends, so a restart can't email
 * subscribers; unsent issues after 11:00 UTC are only logged.
 *
 * It never blocks or fails startup. Set PIPELINE_CATCH_UP=false to switch it
 * off (the manual scripts do; a local `start:dev` may want it too, because
 * Prepare makes paid API calls).
 */
@Injectable()
export class PipelineCatchUpService implements OnApplicationBootstrap {
  private readonly logger = new Logger(PipelineCatchUpService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly prepare: PreparePipelineService,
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
      // Prepare takes a while: report on the state and time after it.
      plan = planCatchUp(new Date(), await this.readTodaysIssues());
    }

    if (plan.unsent.length > 0) {
      this.logger.warn(
        `Startup catch-up: today's issues for ${plan.unsent.join(', ')} are not sent, and a restart never sends them. To send them today, run "npm run pipeline:send".`,
      );
    }
    this.logger.log('Startup catch-up finished.');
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
