import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ArticleScoresEntity } from './article-scores.entity';
import { ArticleScoringService } from './article-scoring.service';
import { ArticleScraperService } from './article-scraper.service';
import { ArticlesEntity } from './articles.entity';
import { ArticlesService } from './articles.service';

@Module({
  imports: [TypeOrmModule.forFeature([ArticlesEntity, ArticleScoresEntity])],
  providers: [ArticlesService, ArticleScraperService, ArticleScoringService],
  exports: [ArticlesService, ArticleScraperService, ArticleScoringService],
})
export class SourcesModule {}
