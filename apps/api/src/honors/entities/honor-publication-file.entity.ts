import { Column, CreateDateColumn, Entity, Index, JoinColumn, OneToOne, PrimaryColumn } from 'typeorm';
import { HonorPublication } from './honor-publication.entity';

@Index('UQ_honor_publication_files_publication', ['publicationId'], { unique: true })
@Entity('honor_publication_files')
export class HonorPublicationFile {
  @PrimaryColumn({ type: 'char', length: 36 })
  id: string;

  @Column({ name: 'publication_id', type: 'char', length: 36 })
  publicationId: string;

  @OneToOne(() => HonorPublication, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'publication_id' })
  publication?: HonorPublication;

  @Column({ name: 'mime_type', type: 'varchar', length: 40 })
  mimeType: string;

  @Column({ name: 'size_bytes', type: 'int', unsigned: true })
  sizeBytes: number;

  @Column({ type: 'char', length: 64 })
  sha256: string;

  @Column({ type: 'mediumblob', select: false })
  data: Buffer;

  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 })
  createdAt: Date;
}
