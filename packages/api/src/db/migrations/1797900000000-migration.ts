import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds articles.contentCharsLength: the number of characters of the content,
 * set at ingestion. Existing rows are backfilled with char_length(content),
 * which counts the same way as contentCharsLength() in the code.
 */
export class Migration1797900000000 implements MigrationInterface {
  name = 'Migration1797900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "articles" ADD "contentCharsLength" integer`,
    );
    await queryRunner.query(
      `UPDATE "articles" SET "contentCharsLength" = char_length("content")`,
    );
    await queryRunner.query(
      `ALTER TABLE "articles" ALTER COLUMN "contentCharsLength" SET NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "articles" DROP COLUMN "contentCharsLength"`,
    );
  }
}
