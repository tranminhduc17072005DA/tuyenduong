import { MigrationInterface, QueryRunner } from 'typeorm';

// CN 4.2-4.3: lich su phat hanh san pham vinh danh (Studio + phat hanh tu ho so), anh chup tung sinh vien,
// tep da xuat va ho so Studio. Chi them bang moi; moi bang moi deu viet tay vi co CHECK/FK.
export class AddHonorPublications1795000000000 implements MigrationInterface {
  name = 'AddHonorPublications1795000000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query("CREATE TABLE `honor_publications` (`id` char(36) NOT NULL, `template_id` char(36) NOT NULL, `template_name` varchar(150) NOT NULL, `template_type` varchar(20) NOT NULL, `layout` varchar(20) NOT NULL, `output_format` varchar(5) NOT NULL DEFAULT 'PDF', `template_config` json NOT NULL, `background_file_id` char(36) NULL, `background_data` mediumblob NULL, `background_mime_type` varchar(30) NULL, `academic_year` varchar(20) NOT NULL, `award_title` varchar(150) NOT NULL, `student_count` int NOT NULL, `student_data` json NOT NULL, `title_id` char(36) NULL, `application_id` char(36) NULL, `created_by` char(36) NOT NULL, `unit_id` varchar(36) NOT NULL, `created_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), INDEX `IDX_honor_publications_created_at` (`created_at`), INDEX `IDX_honor_publications_template_created` (`template_id`, `created_at`), INDEX `IDX_honor_publications_unit_created` (`unit_id`, `created_at`), INDEX `IDX_honor_publications_application` (`application_id`), PRIMARY KEY (`id`)) ENGINE=InnoDB");
    await q.query("ALTER TABLE `honor_publications` ADD CONSTRAINT `FK_honor_publications_title` FOREIGN KEY (`title_id`) REFERENCES `honor_titles`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION");
    await q.query("ALTER TABLE `honor_publications` ADD CONSTRAINT `FK_honor_publications_application` FOREIGN KEY (`application_id`) REFERENCES `honor_applications`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION");
    await q.query("ALTER TABLE `honor_publications` ADD CONSTRAINT `CHK_honor_publications_format` CHECK (`output_format` IN ('PDF', 'PNG', 'JPG'))");
    await q.query("ALTER TABLE `honor_publications` ADD CONSTRAINT `CHK_honor_publications_type` CHECK (`template_type` IN ('CERTIFICATE', 'AVATAR_FRAME', 'BANNER', 'ROSTER_POSTER'))");

    await q.query("CREATE TABLE `honor_publication_photos` (`publication_id` char(36) NOT NULL, `mssv` varchar(20) NOT NULL, `mime_type` varchar(30) NOT NULL, `photo_data` mediumblob NOT NULL, PRIMARY KEY (`publication_id`, `mssv`), CONSTRAINT `FK_honor_publication_photos_publication` FOREIGN KEY (`publication_id`) REFERENCES `honor_publications`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION) ENGINE=InnoDB");
    await q.query("CREATE TABLE `honor_publication_artifacts` (`publication_id` char(36) NOT NULL, `mime_type` varchar(30) NOT NULL, `data` longblob NOT NULL, PRIMARY KEY (`publication_id`), CONSTRAINT `FK_honor_publication_artifacts_publication` FOREIGN KEY (`publication_id`) REFERENCES `honor_publications`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION) ENGINE=InnoDB");

    await q.query("CREATE TABLE `honor_student_profiles` (`mssv` varchar(20) NOT NULL, `unit_id` varchar(36) NOT NULL, `class_name` varchar(100) NOT NULL, `photo_mime_type` varchar(30) NULL, `photo_data` mediumblob NULL, `updated_by` char(36) NOT NULL, `created_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), `updated_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), INDEX `IDX_honor_student_profiles_unit` (`unit_id`), PRIMARY KEY (`mssv`)) ENGINE=InnoDB");
    await q.query("ALTER TABLE `honor_student_profiles` ADD CONSTRAINT `FK_honor_student_profiles_student` FOREIGN KEY (`mssv`) REFERENCES `students`(`mssv`) ON DELETE CASCADE ON UPDATE NO ACTION");
    await q.query("ALTER TABLE `honor_student_profiles` ADD CONSTRAINT `FK_honor_student_profiles_unit` FOREIGN KEY (`unit_id`) REFERENCES `units`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION");
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE `honor_student_profiles` DROP FOREIGN KEY `FK_honor_student_profiles_unit`');
    await q.query('ALTER TABLE `honor_student_profiles` DROP FOREIGN KEY `FK_honor_student_profiles_student`');
    await q.query('DROP TABLE `honor_student_profiles`');
    await q.query('DROP TABLE `honor_publication_artifacts`');
    await q.query('DROP TABLE `honor_publication_photos`');
    await q.query('DROP TABLE `honor_publications`');
  }
}
