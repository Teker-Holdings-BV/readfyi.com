import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds the click-appeal score to article_scores. Nullable: rows scored before
 * this migration keep NULL and are not rescored.
 */
export class Migration1797800000000 implements MigrationInterface {
  name = 'Migration1797800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "article_scores" ADD "clickAppeal" double precision`,
    );
    await queryRunner.query(
      `ALTER TABLE "article_scores" ADD "clickAppealConfidence" double precision`,
    );
    await queryRunner.query(
      `ALTER TABLE "article_scores" ADD "clickAppealProbabilities" jsonb`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "article_scores" DROP COLUMN "clickAppealProbabilities"`,
    );
    await queryRunner.query(
      `ALTER TABLE "article_scores" DROP COLUMN "clickAppealConfidence"`,
    );
    await queryRunner.query(
      `ALTER TABLE "article_scores" DROP COLUMN "clickAppeal"`,
    );
  }
}
