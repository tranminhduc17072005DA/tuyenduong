import { Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

@Entity('honor_student_profiles')
export class HonorStudentProfile {
  @PrimaryColumn({ type: 'varchar', length: 20 }) mssv: string;
  @Column({ name: 'unit_id', type: 'varchar', length: 36 }) unitId: string;
  @Column({ name: 'class_name', type: 'varchar', length: 100 }) className: string;
  @Column({ name: 'photo_mime_type', type: 'varchar', length: 30, nullable: true }) photoMimeType: string | null;
  @Column({ name: 'photo_data', type: 'mediumblob', nullable: true, select: false }) photoData: Buffer | null;
  @Column({ name: 'updated_by', type: 'char', length: 36 }) updatedBy: string;
  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'datetime', precision: 6 }) updatedAt: Date;
}
