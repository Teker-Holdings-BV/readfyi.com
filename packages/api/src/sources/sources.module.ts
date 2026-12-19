import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ArticleScoresEntity } from './article-scores.entity';
import { ArticleScoringService } from './article-scoring.service';
import { ArticleScraperService } from './article-scraper.service';
import { ArticlesEntity } from './articles.entity';
import { ArticlesService } from './articles.service';
import { PreparePipelineService } from './prepare-pipeline.service';

@Module({
  imports: [TypeOrmModule.forFeature([ArticlesEntity, ArticleScoresEntity])],
  providers: [
    ArticlesService,
    ArticleScraperService,
    ArticleScoringService,
    PreparePipelineService,
  ],
  exports: [
    ArticlesService,
    ArticleScraperService,
    ArticleScoringService,
    PreparePipelineService,
  ],
})
export class SourcesModule {}
