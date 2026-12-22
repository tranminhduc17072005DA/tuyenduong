// Tep anh nen cua mau vinh danh (<= 500KB) luu thang trong DB: khong can volume rieng khi deploy, nam trong backup co san.
import { Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm';

@Index('IDX_honor_files_created_at', ['createdAt'])
@Entity('honor_files')
export class HonorFile {
  @PrimaryColumn({ type: 'char', length: 36 })
  id: string;

  @Column({ name: 'original_name', type: 'varchar', length: 255 })
  originalName: string;

  @Column({ name: 'mime_type', type: 'varchar', length: 30 })
  mimeType: string;

  @Column({ name: 'size_bytes', type: 'int', unsigned: true })
  sizeBytes: number;

  @Column({ type: 'char', length: 64 })
  sha256: string;

  // khong nap theo mac dinh de danh sach khong keo theo du lieu anh
  @Column({ type: 'mediumblob', select: false })
  data: Buffer;

  @Column({ name: 'uploaded_by', type: 'varchar', length: 36 })
  uploadedBy: string;

  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 })
  createdAt: Date;
}