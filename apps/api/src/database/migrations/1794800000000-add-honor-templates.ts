import { MigrationInterface, QueryRunner } from "typeorm";

// CN 4.1: mau thiet ke vinh danh dung chung + bang tep dung chung (anh nen mau, minh chung, chan dung ho so). Chi them bang moi. Viet tay vi co CHECK (TypeORM khong sinh cho MySQL).
export class AddHonorTemplates1794800000000 implements MigrationInterface {
    name = 'AddHonorTemplates1794800000000'

    public async up(q: QueryRunner): Promise<void> {
        await q.query("CREATE TABLE `honor_files` (`id` char(36) NOT NULL, `original_name` varchar(255) NOT NULL DEFAULT '', `logical_path` varchar(300) NULL, `mime_type` varchar(40) NOT NULL, `size_bytes` int UNSIGNED NOT NULL, `sha256` char(64) NOT NULL, `data` mediumblob NOT NULL, `uploaded_by` varchar(36) NULL, `created_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), INDEX `IDX_honor_files_created_at` (`created_at`), INDEX `IDX_honor_files_sha256` (`sha256`), PRIMARY KEY (`id`)) ENGINE=InnoDB");
        await q.query("CREATE TABLE `honor_templates` (`id` char(36) NOT NULL, `name` varchar(150) NOT NULL, `type` varchar(20) NOT NULL, `layout` varchar(20) NOT NULL, `status` varchar(10) NOT NULL DEFAULT 'DRAFT', `background_file_id` char(36) NULL, `config` json NOT NULL, `created_by` varchar(36) NOT NULL, `updated_by` varchar(36) NULL, `created_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), `updated_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), `deleted_at` datetime(6) NULL, INDEX `IDX_honor_templates_type_status` (`type`, `status`), INDEX `IDX_honor_templates_deleted_at` (`deleted_at`), PRIMARY KEY (`id`)) ENGINE=InnoDB");
        await q.query("ALTER TABLE `honor_templates` ADD CONSTRAINT `FK_honor_templates_background_file` FOREIGN KEY (`background_file_id`) REFERENCES `honor_files`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION");
        await q.query("ALTER TABLE `honor_templates` ADD CONSTRAINT `CHK_honor_templates_type` CHECK (`type` IN ('CERTIFICATE', 'AVATAR_FRAME', 'BANNER', 'ROSTER_POSTER'))");
        await q.query("ALTER TABLE `honor_templates` ADD CONSTRAINT `CHK_honor_templates_layout` CHECK (`layout` IN ('PORTRAIT_4_5', 'SQUARE_1_1', 'LANDSCAPE_16_9', 'A4_PRINT'))");
        await q.query("ALTER TABLE `honor_templates` ADD CONSTRAINT `CHK_honor_templates_status` CHECK (`status` IN ('DRAFT', 'ACTIVE'))");
    }

    public async down(q: QueryRunner): Promise<void> {
        await q.query("ALTER TABLE `honor_templates` DROP FOREIGN KEY `FK_honor_templates_background_file`");
        await q.query("DROP TABLE `honor_templates`");
        await q.query("DROP TABLE `honor_files`");
    }
}