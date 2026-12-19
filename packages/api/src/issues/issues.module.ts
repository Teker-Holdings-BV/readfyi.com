import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SourcesModule } from '../sources/sources.module';
import {
  anthropicClientProvider,
  IssueWriterService,
} from './issue-writer.service';
import { IssuesController } from './issues.controller';
import { IssuesEntity } from './issues.entity';
import { IssuesService } from './issues.service';

@Module({
  imports: [TypeOrmModule.forFeature([IssuesEntity]), SourcesModule],
  controllers: [IssuesController],
  providers: [IssuesService, IssueWriterService, anthropicClientProvider],
  exports: [IssuesService],
})
export class IssuesModule {}
