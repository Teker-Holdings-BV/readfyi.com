import { Module } from '@nestjs/common';
import { IssuesModule } from '../issues/issues.module';
import { SourcesModule } from '../sources/sources.module';
import { PreparePipelineService } from './prepare-pipeline.service';

/**
 * Hosts the Prepare job. It lives outside SourcesModule because it needs both
 * SourcesModule and IssuesModule (which itself imports SourcesModule).
 */
@Module({
  imports: [SourcesModule, IssuesModule],
  providers: [PreparePipelineService],
  exports: [PreparePipelineService],
})
export class PipelineModule {}
