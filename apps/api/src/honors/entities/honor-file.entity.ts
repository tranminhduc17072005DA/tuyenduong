// Bang luu tep minh chung / chan dung cua ho so tuyen duong trong DB
import { Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm';

@Index('IDX_honor_submission_files_sha256', ['sha256'])
@Entity('honor_submission_files')
export class HonorFile {
  @PrimaryColumn({ type: 'char', length: 36 })
  id: string;

  @Column({ name: 'logical_path', type: 'varchar', length: 300 })
  logicalPath: string;

  @Column({ name: 'mime_type', type: 'varchar', length: 40 })
  mimeType: string;

  @Column({ name: 'size_bytes', type: 'int' })
  sizeBytes: number;

  @Column({ type: 'char', length: 64 })
  sha256: string;

  @Column({ type: 'mediumblob', select: false })
  data: Buffer;

  @Column({ name: 'uploaded_by', type: 'varchar', length: 36, nullable: true })
  uploadedBy: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 })
  createdAt: Date;
}
