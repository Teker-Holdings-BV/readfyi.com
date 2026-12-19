import { MigrationInterface, QueryRunner } from 'typeorm';

export class Migration1797692000000 implements MigrationInterface {
  name = 'Migration1797692000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "issues" ("uuid" uuid NOT NULL DEFAULT uuid_generate_v4(), "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deletedAt" TIMESTAMP WITH TIME ZONE, "newsletter" character varying NOT NULL, "issueDate" date NOT NULL, "title" character varying NOT NULL, "markdown" text NOT NULL, "sentAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "UQ_eac6f204cec4e8ae8a42836a99d" UNIQUE ("newsletter", "issueDate"), CONSTRAINT "PK_eab4662a5ac0d61febe2a2d34ed" PRIMARY KEY ("uuid"))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "issues"`);
  }
}
