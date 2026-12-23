import { Column, Entity, JoinColumn, OneToOne, PrimaryColumn } from 'typeorm';
import { HonorPublication } from './honor-publication.entity';

@Entity('honor_publication_artifacts')
export class HonorPublicationArtifact {
  @PrimaryColumn({ name: 'publication_id', type: 'char', length: 36 }) publicationId: string;
  @OneToOne(() => HonorPublication, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'publication_id' }) publication?: HonorPublication;
  @Column({ name: 'mime_type', type: 'varchar', length: 30 }) mimeType: string;
  @Column({ type: 'longblob', select: false }) data: Buffer;
}
