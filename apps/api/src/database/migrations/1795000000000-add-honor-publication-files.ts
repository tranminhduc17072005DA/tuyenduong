import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddHonorPublicationFiles1795000000000 implements MigrationInterface {
  name = 'AddHonorPublicationFiles1795000000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      'CREATE TABLE `honor_publication_files` (`id` char(36) NOT NULL, `publication_id` char(36) NOT NULL, `mime_type` varchar(40) NOT NULL, `size_bytes` int unsigned NOT NULL, `sha256` char(64) NOT NULL, `data` mediumblob NOT NULL, `created_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), UNIQUE INDEX `UQ_honor_publication_files_publication` (`publication_id`), PRIMARY KEY (`id`)) ENGINE=InnoDB',
    );
    await q.query(
      'ALTER TABLE `honor_publication_files` ADD CONSTRAINT `FK_honor_publication_files_publication` FOREIGN KEY (`publication_id`) REFERENCES `honor_publications`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION',
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    const [{ count }] = await q.query(
      'SELECT COUNT(*) AS count FROM `honor_publication_files`',
    ) as Array<{ count: number | string }>;
    if (Number(count) > 0) {
      throw new Error('Cannot roll back publication file storage while issued certificate files exist; back them up first.');
    }
    await q.query('DROP TABLE `honor_publication_files`');
  }
}
