import { Module } from '@nestjs/common';
import { IssuesModule } from '../issues/issues.module';
import { NewslettersModule } from '../newsletters/newsletters.module';
import { PipelineCatchUpService } from './catch-up.service';
import { PipelineModule } from './pipeline.module';

/**
 * Hosts the startup catch-up. It needs both PreparePipelineService and
 * NewsletterSenderService, and NewslettersModule already imports
 * PipelineModule, so it can't live in PipelineModule without a cycle.
 */
@Module({
  imports: [PipelineModule, NewslettersModule, IssuesModule],
  providers: [PipelineCatchUpService],
})
export class CatchUpModule {}
