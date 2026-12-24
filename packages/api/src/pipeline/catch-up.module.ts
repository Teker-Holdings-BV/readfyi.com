import { Module } from '@nestjs/common';
import { IssuesModule } from '../issues/issues.module';
import { PipelineCatchUpService } from './catch-up.service';
import { PipelineModule } from './pipeline.module';

/**
 * Hosts the startup catch-up. It deliberately does not import
 * NewslettersModule: a restart must never be able to send a newsletter.
 */
@Module({
  imports: [PipelineModule, IssuesModule],
  providers: [PipelineCatchUpService],
})
export class CatchUpModule {}
