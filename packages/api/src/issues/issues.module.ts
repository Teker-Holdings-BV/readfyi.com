import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SourcesModule } from '../sources/sources.module';
import { IssuesEntity } from './issues.entity';
import { IssuesService } from './issues.service';

@Module({
  imports: [TypeOrmModule.forFeature([IssuesEntity]), SourcesModule],
  providers: [IssuesService],
  exports: [IssuesService],
})
export class IssuesModule {}
