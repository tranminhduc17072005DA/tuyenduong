// Danh hieu tuyen duong theo nam hoc va bo tieu chi xet chon (CN 2.1)
import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import { AcademicYear } from '../../activities/entities/academic-year.entity';

@Index('UQ_honor_titles_year_code', ['academicYearId', 'code'], { unique: true })
@Index('IDX_honor_titles_year', ['academicYearId'])
@Entity('honor_titles')
export class HonorTitle {
  @PrimaryColumn({ type: 'char', length: 36 })
  id: string;

  @Column({ name: 'academic_year_id', type: 'char', length: 36 })
  academicYearId: string;

  @ManyToOne(() => AcademicYear, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'academic_year_id' })
  academicYear?: AcademicYear;

  @Column({ type: 'varchar', length: 40 })
  code: string;

  @Column({ type: 'varchar', length: 180 })
  name: string;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  description: string | null;

  @Column({ name: 'submission_open_at', type: 'datetime', precision: 3, nullable: true })
  submissionOpenAt: Date | null;

  @Column({ name: 'submission_close_at', type: 'datetime', precision: 3, nullable: true })
  submissionCloseAt: Date | null;

  @Column({ name: 'review_close_at', type: 'datetime', precision: 3, nullable: true })
  reviewCloseAt: Date | null;

  @Column({ name: 'locked_at', type: 'datetime', precision: 3, nullable: true })
  lockedAt: Date | null;

  @Column({ name: 'locked_by', type: 'varchar', length: 36, nullable: true })
  lockedBy: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime', precision: 6 })
  updatedAt: Date;
}

@Index('IDX_honor_criteria_title_order', ['titleId', 'sortOrder'])
@Entity('honor_criteria')
export class HonorCriterion {
  @PrimaryColumn({ type: 'char', length: 36 })
  id: string;

  @Column({ name: 'title_id', type: 'char', length: 36 })
  titleId: string;

  @ManyToOne(() => HonorTitle, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'title_id' })
  title?: HonorTitle;

  @Column({ name: 'sort_order', type: 'int', default: 0 })
  sortOrder: number;

  @Column({ type: 'varchar', length: 200 })
  name: string;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  description: string | null;

  @Column({ name: 'is_required', type: 'boolean', default: true })
  isRequired: boolean;

  @Column({ name: 'is_hard', type: 'boolean', default: false })
  isHard: boolean;

  @Column({ name: 'max_files', type: 'int', default: 3 })
  maxFiles: number;

  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime', precision: 6 })
  updatedAt: Date;
}
