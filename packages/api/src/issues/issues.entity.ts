import { Column, Entity, Unique } from 'typeorm';
import { NewsletterEnum } from '@readfyi/shared';
import { BaseEntity } from '../common/base.entity';

/**
 * One newsletter issue: one row per newsletter per UTC day. Permanent.
 *
 * Has no FK to articles (articles are deleted after 30 days) and stores the
 * body as markdown only, no article uuids. `newsletter` is a plain varchar so a
 * new NewsletterEnum value needs no migration.
 */
@Entity('issues')
@Unique(['newsletter', 'issueDate'])
export class IssuesEntity extends BaseEntity {
  @Column({ type: 'varchar' })
  newsletter: NewsletterEnum;

  /**
   * The UTC day of the issue as 'YYYY-MM-DD'. TypeORM hydrates date columns
   * as strings on entity reads, so do not read it through raw queries.
   */
  @Column({ type: 'date' })
  issueDate: string;

  @Column({ type: 'varchar' })
  title: string;

  @Column({ type: 'text' })
  markdown: string;

  /** Set once the Send job has emailed the issue. Null while it is a draft. */
  @Column({ type: 'timestamptz', nullable: true })
  sentAt: Date | null;
}
