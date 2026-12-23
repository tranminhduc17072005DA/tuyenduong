// Lich su phat hanh san pham vinh danh (CN 4). Mot bang chung cho phat hanh tu Studio (nhieu sinh vien)
// va phat hanh tu ho so tuyen duong (application_id/title_id duoc gan).
import { Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm';

@Index('IDX_honor_publications_application', ['applicationId'])
@Entity('honor_publications')
export class HonorPublication {
  @PrimaryColumn({ type: 'char', length: 36 }) id: string;
  @Column({ name: 'template_id', type: 'char', length: 36 }) templateId: string;
  @Column({ name: 'template_name', type: 'varchar', length: 150 }) templateName: string;
  @Column({ name: 'template_type', type: 'varchar', length: 20 }) templateType: string;
  @Column({ type: 'varchar', length: 20 }) layout: string;
  @Column({ name: 'output_format', type: 'varchar', length: 5, default: 'PDF' }) outputFormat: 'PDF' | 'PNG' | 'JPG';
  @Column({ name: 'template_config', type: 'json' }) templateConfig: Record<string, unknown>;
  @Column({ name: 'background_file_id', type: 'char', length: 36, nullable: true }) backgroundFileId: string | null;
  @Column({ name: 'background_data', type: 'mediumblob', nullable: true, select: false }) backgroundData: Buffer | null;
  @Column({ name: 'background_mime_type', type: 'varchar', length: 30, nullable: true }) backgroundMimeType: string | null;
  @Column({ name: 'academic_year', type: 'varchar', length: 20 }) academicYear: string;
  @Column({ name: 'award_title', type: 'varchar', length: 150 }) awardTitle: string;
  @Column({ name: 'student_count', type: 'int' }) studentCount: number;
  @Column({ name: 'student_data', type: 'json' }) studentData: unknown[];
  // Gan khi phat hanh tu ho so tuyen duong da duyet (CN 2); null khi xuat hang loat tu Studio.
  @Column({ name: 'title_id', type: 'char', length: 36, nullable: true }) titleId: string | null;
  @Column({ name: 'application_id', type: 'char', length: 36, nullable: true }) applicationId: string | null;
  @Column({ name: 'created_by', type: 'char', length: 36 }) createdBy: string;
  @Column({ name: 'unit_id', type: 'varchar', length: 36 }) unitId: string;
  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 }) createdAt: Date;
}
