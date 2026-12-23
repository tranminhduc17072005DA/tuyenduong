import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { HonorPublication } from './honor-publication.entity';

@Entity('honor_publication_photos')
export class HonorPublicationPhoto {
  @PrimaryColumn({ name: 'publication_id', type: 'char', length: 36 }) publicationId: string;
  @PrimaryColumn({ type: 'varchar', length: 20 }) mssv: string;
  @ManyToOne(() => HonorPublication, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'publication_id' }) publication?: HonorPublication;
  @Column({ name: 'mime_type', type: 'varchar', length: 30 }) mimeType: string;
  @Column({ name: 'photo_data', type: 'mediumblob', select: false }) photoData: Buffer;
}
