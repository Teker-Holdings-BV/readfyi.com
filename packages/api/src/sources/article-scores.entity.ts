import { Column, Entity, Index, JoinColumn, ManyToOne, Unique } from 'typeorm';
import { NewsletterEnum } from '@readfyi/shared';
import { BaseEntity } from '../common/base.entity';
import { ArticlesEntity } from './articles.entity';

/**
 * How relevant and how valuable one article is for one newsletter's reader.
 *
 * `newsletter` is a plain varchar rather than a Postgres enum, so adding a
 * NewsletterEnum value needs no migration: articles without a row for it are
 * unscored and get scored on the next run.
 */
@Entity('article_scores')
@Unique(['articleUuid', 'newsletter'])
// The migration creates this index with relevance DESC, which TypeORM can't
// express. TypeORM matches indexes by name and columns, so it sees no drift.
@Index('IDX_article_scores_newsletter_relevance', ['newsletter', 'relevance'])
export class ArticleScoresEntity extends BaseEntity {
  @Column({ type: 'uuid' })
  articleUuid: string;

  @ManyToOne(() => ArticlesEntity, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'articleUuid' })
  article: ArticlesEntity;

  @Column({ type: 'varchar' })
  newsletter: NewsletterEnum;

  /** How well the article fits this reader's interests. 0-100, not rounded. */
  @Column({ type: 'double precision' })
  relevance: number;

  @Column({ type: 'double precision' })
  relevanceConfidence: number;

  @Column({ type: 'jsonb' })
  relevanceProbabilities: Record<string, number>;

  /**
   * How much the article would teach this reader beyond what they already
   * know (basic/101 → exceptional). 0-100, not rounded.
   */
  @Column({ type: 'double precision' })
  value: number;

  @Column({ type: 'double precision' })
  valueConfidence: number;

  @Column({ type: 'jsonb' })
  valueProbabilities: Record<string, number>;

  @Column({ type: 'varchar' })
  model: string;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  scoredAt: Date;
}
