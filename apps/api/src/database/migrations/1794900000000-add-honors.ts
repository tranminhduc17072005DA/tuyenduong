import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddHonors1794900000000 implements MigrationInterface {
  name = 'AddHonors1794900000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      'CREATE TABLE `honor_submission_files` (`id` char(36) NOT NULL, `logical_path` varchar(300) NOT NULL, `mime_type` varchar(40) NOT NULL, `size_bytes` int NOT NULL, `sha256` char(64) NOT NULL, `data` mediumblob NOT NULL, `uploaded_by` varchar(36) NULL, `created_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), INDEX `IDX_honor_submission_files_sha256` (`sha256`), PRIMARY KEY (`id`)) ENGINE=InnoDB',
    );

    await q.query(
      'CREATE TABLE `honor_profiles` (`id` char(36) NOT NULL, `mssv` varchar(20) NOT NULL, `full_name` varchar(120) NOT NULL, `class_name` varchar(50) NOT NULL, `faculty_unit_id` varchar(36) NOT NULL, `portrait_file_id` char(36) NULL, `created_by` varchar(36) NULL, `created_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), `updated_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), UNIQUE INDEX `UQ_honor_profiles_mssv` (`mssv`), INDEX `IDX_honor_profiles_faculty` (`faculty_unit_id`), INDEX `IDX_honor_profiles_class` (`class_name`), PRIMARY KEY (`id`)) ENGINE=InnoDB',
    );
    await q.query(
      'ALTER TABLE `honor_profiles` ADD CONSTRAINT `FK_honor_profiles_faculty` FOREIGN KEY (`faculty_unit_id`) REFERENCES `units`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION',
    );
    await q.query(
      'ALTER TABLE `honor_profiles` ADD CONSTRAINT `FK_honor_profiles_portrait` FOREIGN KEY (`portrait_file_id`) REFERENCES `honor_submission_files`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION',
    );

    await q.query(
      'CREATE TABLE `honor_titles` (`id` char(36) NOT NULL, `academic_year_id` char(36) NOT NULL, `code` varchar(40) NOT NULL, `name` varchar(180) NOT NULL, `description` varchar(1000) NULL, `submission_open_at` datetime(3) NULL, `submission_close_at` datetime(3) NULL, `review_close_at` datetime(3) NULL, `locked_at` datetime(3) NULL, `locked_by` varchar(36) NULL, `created_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), `updated_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), UNIQUE INDEX `UQ_honor_titles_year_code` (`academic_year_id`, `code`), INDEX `IDX_honor_titles_year` (`academic_year_id`), PRIMARY KEY (`id`)) ENGINE=InnoDB',
    );
    await q.query(
      'ALTER TABLE `honor_titles` ADD CONSTRAINT `FK_honor_titles_year` FOREIGN KEY (`academic_year_id`) REFERENCES `academic_years`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION',
    );

    await q.query(
      'CREATE TABLE `honor_criteria` (`id` char(36) NOT NULL, `title_id` char(36) NOT NULL, `sort_order` int NOT NULL DEFAULT 0, `name` varchar(200) NOT NULL, `description` varchar(1000) NULL, `is_required` tinyint NOT NULL DEFAULT 1, `is_hard` tinyint NOT NULL DEFAULT 0, `max_files` int NOT NULL DEFAULT 3, `created_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), `updated_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), INDEX `IDX_honor_criteria_title_order` (`title_id`, `sort_order`), PRIMARY KEY (`id`)) ENGINE=InnoDB',
    );
    await q.query(
      'ALTER TABLE `honor_criteria` ADD CONSTRAINT `FK_honor_criteria_title` FOREIGN KEY (`title_id`) REFERENCES `honor_titles`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION',
    );

    await q.query(
      "CREATE TABLE `honor_applications` (`id` char(36) NOT NULL, `profile_id` char(36) NOT NULL, `title_id` char(36) NOT NULL, `faculty_unit_id` varchar(36) NOT NULL, `class_name` varchar(50) NOT NULL, `status` varchar(20) NOT NULL DEFAULT 'DRAFT', `access_code_hash` char(64) NULL, `honor_highlight` varchar(1000) NULL, `decision_note` varchar(1000) NULL, `submitted_at` datetime(3) NULL, `reviewed_by` varchar(36) NULL, `reviewed_at` datetime(3) NULL, `created_by` varchar(36) NULL, `created_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), `updated_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), UNIQUE INDEX `UQ_honor_apps_profile_title` (`profile_id`, `title_id`), INDEX `IDX_honor_apps_title_status` (`title_id`, `status`), INDEX `IDX_honor_apps_faculty_status` (`faculty_unit_id`, `status`), INDEX `IDX_honor_apps_class` (`class_name`), PRIMARY KEY (`id`)) ENGINE=InnoDB",
    );
    await q.query(
      'ALTER TABLE `honor_applications` ADD CONSTRAINT `FK_honor_apps_profile` FOREIGN KEY (`profile_id`) REFERENCES `honor_profiles`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION',
    );
    await q.query(
      'ALTER TABLE `honor_applications` ADD CONSTRAINT `FK_honor_apps_title` FOREIGN KEY (`title_id`) REFERENCES `honor_titles`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION',
    );
    await q.query(
      'ALTER TABLE `honor_applications` ADD CONSTRAINT `FK_honor_apps_faculty` FOREIGN KEY (`faculty_unit_id`) REFERENCES `units`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION',
    );
    await q.query(
      "ALTER TABLE `honor_applications` ADD CONSTRAINT `CHK_honor_apps_status` CHECK (`status` IN ('DRAFT', 'SUBMITTED', 'FACULTY_REVIEWED', 'NEEDS_INFO', 'APPROVED', 'REJECTED'))",
    );

    await q.query(
      'CREATE TABLE `honor_criterion_entries` (`id` char(36) NOT NULL, `application_id` char(36) NOT NULL, `criterion_id` char(36) NOT NULL, `content` text NULL, `achieved_period` varchar(120) NULL, `confirming_unit` varchar(200) NULL, `note` varchar(500) NULL, `review_status` varchar(20) NOT NULL DEFAULT \'PENDING\', `review_note` varchar(1000) NULL, `reviewed_by` varchar(36) NULL, `reviewed_at` datetime(3) NULL, `created_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), `updated_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), UNIQUE INDEX `UQ_honor_entries_app_criterion` (`application_id`, `criterion_id`), INDEX `IDX_honor_entries_app_status` (`application_id`, `review_status`), PRIMARY KEY (`id`)) ENGINE=InnoDB',
    );
    await q.query(
      'ALTER TABLE `honor_criterion_entries` ADD CONSTRAINT `FK_honor_entries_app` FOREIGN KEY (`application_id`) REFERENCES `honor_applications`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION',
    );
    await q.query(
      'ALTER TABLE `honor_criterion_entries` ADD CONSTRAINT `FK_honor_entries_criterion` FOREIGN KEY (`criterion_id`) REFERENCES `honor_criteria`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION',
    );
    await q.query(
      "ALTER TABLE `honor_criterion_entries` ADD CONSTRAINT `CHK_honor_entries_status` CHECK (`review_status` IN ('PENDING', 'PASSED', 'FAILED', 'NEEDS_INFO'))",
    );

    await q.query(
      'CREATE TABLE `honor_evidences` (`id` char(36) NOT NULL, `entry_id` char(36) NOT NULL, `file_id` char(36) NOT NULL, `caption` varchar(255) NULL, `sort_order` int NOT NULL DEFAULT 0, `created_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), INDEX `IDX_honor_evidences_entry` (`entry_id`), PRIMARY KEY (`id`)) ENGINE=InnoDB',
    );
    await q.query(
      'ALTER TABLE `honor_evidences` ADD CONSTRAINT `FK_honor_evidences_entry` FOREIGN KEY (`entry_id`) REFERENCES `honor_criterion_entries`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION',
    );
    await q.query(
      'ALTER TABLE `honor_evidences` ADD CONSTRAINT `FK_honor_evidences_file` FOREIGN KEY (`file_id`) REFERENCES `honor_submission_files`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION',
    );

    await q.query(
      'CREATE TABLE `honor_review_logs` (`id` char(36) NOT NULL, `application_id` char(36) NOT NULL, `criterion_id` char(36) NULL, `actor_id` varchar(36) NULL, `from_status` varchar(20) NULL, `to_status` varchar(20) NOT NULL, `comment` varchar(1000) NULL, `created_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), INDEX `IDX_honor_logs_app_time` (`application_id`, `created_at`), PRIMARY KEY (`id`)) ENGINE=InnoDB',
    );
    await q.query(
      'ALTER TABLE `honor_review_logs` ADD CONSTRAINT `FK_honor_logs_app` FOREIGN KEY (`application_id`) REFERENCES `honor_applications`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION',
    );

    await q.query(
      'CREATE TABLE `honor_publications` (`id` char(36) NOT NULL, `template_id` char(36) NOT NULL, `title_id` char(36) NOT NULL, `application_id` char(36) NULL, `format` varchar(10) NOT NULL, `batch_count` int NOT NULL DEFAULT 1, `overrides_json` json NULL, `created_by` varchar(36) NULL, `created_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), INDEX `IDX_honor_pubs_title_time` (`title_id`, `created_at`), INDEX `IDX_honor_pubs_app` (`application_id`), PRIMARY KEY (`id`)) ENGINE=InnoDB',
    );
    await q.query(
      'ALTER TABLE `honor_publications` ADD CONSTRAINT `FK_honor_pubs_template` FOREIGN KEY (`template_id`) REFERENCES `honor_templates`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION',
    );
    await q.query(
      'ALTER TABLE `honor_publications` ADD CONSTRAINT `FK_honor_pubs_title` FOREIGN KEY (`title_id`) REFERENCES `honor_titles`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION',
    );
    await q.query(
      'ALTER TABLE `honor_publications` ADD CONSTRAINT `FK_honor_pubs_app` FOREIGN KEY (`application_id`) REFERENCES `honor_applications`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION',
    );
    await q.query(
      "ALTER TABLE `honor_publications` ADD CONSTRAINT `CHK_honor_pubs_format` CHECK (`format` IN ('PNG', 'JPG', 'PDF'))",
    );

    await q.query(
      'INSERT INTO `system_settings` (`key`, `value_json`) VALUES (?, ?) ON DUPLICATE KEY UPDATE `value_json` = `system_settings`.`value_json`',
      ['honor_evidence_retention_months', JSON.stringify(24)],
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE `honor_publications`');
    await q.query('DROP TABLE `honor_review_logs`');
    await q.query('DROP TABLE `honor_evidences`');
    await q.query('DROP TABLE `honor_criterion_entries`');
    await q.query('DROP TABLE `honor_applications`');
    await q.query('DROP TABLE `honor_criteria`');
    await q.query('DROP TABLE `honor_titles`');
    await q.query('DROP TABLE `honor_profiles`');
    await q.query('DROP TABLE `honor_submission_files`');
  }
}
