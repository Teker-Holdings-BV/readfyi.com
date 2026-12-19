import { Column, Entity, Index } from 'typeorm';
import { BaseEntity } from '../common/base.entity';

/**
 * Number of characters in an article's content, counted as Unicode code
 * points like Postgres char_length (so an emoji is 1, not 2 UTF-16 units).
 */
export const contentCharsLength = (content: string): number =>
  [...content].length;

/** An article scraped from a source feed. Scored per newsletter in `article_scores`. */
@Entity('articles')
export class ArticlesEntity extends BaseEntity {
  @Column({ type: 'text', unique: true })
  url: string;

  @Column({ type: 'text' })
  title: string;

  /** Plain text of the full feed content. */
  @Column({ type: 'text' })
  content: string;

  /**
   * Characters in `content` (see contentCharsLength), set at ingestion. Shows
   * how much text the feed gave: a short value means a bare excerpt.
   */
  @Column({ type: 'integer' })
  contentCharsLength: number;

  /** Name of the source it came from. */
  @Column({ type: 'varchar' })
  source: string;

  @Column({ type: 'varchar' })
  feedUrl: string;

  @Column({ type: 'varchar', nullable: true })
  author?: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  publishedAt: Date | null;

  @Index()
  @Column({ type: 'timestamptz', default: () => 'now()' })
  scrapedAt: Date;
}
