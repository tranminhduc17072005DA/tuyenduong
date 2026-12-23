// Ho so dien tu sinh vien phuc vu xet tuyen duong danh hieu (CN 1)
import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import { Unit } from '../../units/entities/unit.entity';
import { HonorFile } from '../../honor-templates/honor-file.entity';

@Index('UQ_honor_profiles_mssv', ['mssv'], { unique: true })
@Index('IDX_honor_profiles_faculty', ['facultyUnitId'])
@Index('IDX_honor_profiles_class', ['className'])
@Entity('honor_profiles')
export class HonorProfile {
  @PrimaryColumn({ type: 'char', length: 36 })
  id: string;

  @Column({ type: 'varchar', length: 20 })
  mssv: string;

  @Column({ name: 'full_name', type: 'varchar', length: 120 })
  fullName: string;

  @Column({ name: 'class_name', type: 'varchar', length: 50 })
  className: string;

  @Column({ name: 'faculty_unit_id', type: 'varchar', length: 36 })
  facultyUnitId: string;

  @ManyToOne(() => Unit, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'faculty_unit_id' })
  faculty?: Unit;

  @Column({ name: 'portrait_file_id', type: 'char', length: 36, nullable: true })
  portraitFileId: string | null;

  @ManyToOne(() => HonorFile, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'portrait_file_id' })
  portraitFile?: HonorFile | null;

  @Column({ name: 'created_by', type: 'varchar', length: 36, nullable: true })
  createdBy: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime', precision: 6 })
  updatedAt: Date;
}
