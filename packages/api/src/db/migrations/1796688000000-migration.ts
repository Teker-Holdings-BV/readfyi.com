import { MigrationInterface, QueryRunner } from 'typeorm';

export class Migration1796688000000 implements MigrationInterface {
  name = 'Migration1796688000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "articles" ("uuid" uuid NOT NULL DEFAULT uuid_generate_v4(), "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deletedAt" TIMESTAMP WITH TIME ZONE, "url" text NOT NULL, "title" text NOT NULL, "content" text NOT NULL, "source" character varying NOT NULL, "feedUrl" character varying NOT NULL, "author" character varying, "publishedAt" TIMESTAMP WITH TIME ZONE, "scrapedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_143e4ae40220e82a7829dee20e7" UNIQUE ("url"), CONSTRAINT "PK_f2319d3dec8fe680a0faa420714" PRIMARY KEY ("uuid"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_f61a01d110984b996551082b6b" ON "articles" ("scrapedAt")`,
    );
    await queryRunner.query(
      `CREATE TABLE "article_scores" ("uuid" uuid NOT NULL DEFAULT uuid_generate_v4(), "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deletedAt" TIMESTAMP WITH TIME ZONE, "articleUuid" uuid NOT NULL, "newsletter" character varying NOT NULL, "relevance" double precision NOT NULL, "relevanceConfidence" double precision NOT NULL, "relevanceProbabilities" jsonb NOT NULL, "value" double precision NOT NULL, "valueConfidence" double precision NOT NULL, "valueProbabilities" jsonb NOT NULL, "model" character varying NOT NULL, "scoredAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_02f4a062dce820cecf2ee7f29b6" UNIQUE ("articleUuid", "newsletter"), CONSTRAINT "PK_0be1a6ded18f554624c781d4cea" PRIMARY KEY ("uuid"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_article_scores_newsletter_relevance" ON "article_scores" ("newsletter", "relevance" DESC)`,
    );
    await queryRunner.query(
      `ALTER TABLE "article_scores" ADD CONSTRAINT "FK_bdcacb388bcb7c9a9dd64fb5237" FOREIGN KEY ("articleUuid") REFERENCES "articles"("uuid") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "article_scores" DROP CONSTRAINT "FK_bdcacb388bcb7c9a9dd64fb5237"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_article_scores_newsletter_relevance"`,
    );
    await queryRunner.query(`DROP TABLE "article_scores"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_f61a01d110984b996551082b6b"`,
    );
    await queryRunner.query(`DROP TABLE "articles"`);
  }
}
