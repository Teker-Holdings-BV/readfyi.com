import { MigrationInterface, QueryRunner } from "typeorm";

export class Migration1795881053000 implements MigrationInterface {
    name = 'Migration1795881053000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "subscribers" ADD "timezone" character varying`);
        await queryRunner.query(`ALTER TABLE "subscribers" ADD "language" character varying`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "subscribers" DROP COLUMN "language"`);
        await queryRunner.query(`ALTER TABLE "subscribers" DROP COLUMN "timezone"`);
    }
}
