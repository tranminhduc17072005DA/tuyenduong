// Ho so dang ky danh hieu, ket qua tung tieu chi, anh minh chung va nhat ky xet duyet (CN 2.2, 2.3, 3, 5)
import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import { Unit } from '../../units/entities/unit.entity';
import { HonorFile } from '../../honor-templates/honor-file.entity';
import { HonorProfile } from './honor-profile.entity';
import { HonorCriterion, HonorTitle } from './honor-title.entity';

export const HONOR_APPLICATION_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'FACULTY_REVIEWED',
  'NEEDS_INFO',
  'APPROVED',
  'REJECTED',
] as const;
export type HonorApplicationStatus = (typeof HONOR_APPLICATION_STATUSES)[number];

export const HONOR_CRITERION_STATUSES = ['PENDING', 'PASSED', 'FAILED', 'NEEDS_INFO'] as const;
export type HonorCriterionStatus = (typeof HONOR_CRITERION_STATUSES)[number];

@Index('UQ_honor_apps_profile_title', ['profileId', 'titleId'], { unique: true })
@Index('IDX_honor_apps_title_status', ['titleId', 'status'])
@Index('IDX_honor_apps_faculty_status', ['facultyUnitId', 'status'])
@Index('IDX_honor_apps_class', ['className'])
@Entity('honor_applications')
export class HonorApplication {
  @PrimaryColumn({ type: 'char', length: 36 })
  id: string;

  @Column({ name: 'profile_id', type: 'char', length: 36 })
  profileId: string;

  @ManyToOne(() => HonorProfile, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'profile_id' })
  profile?: HonorProfile;

  @Column({ name: 'title_id', type: 'char', length: 36 })
  titleId: string;

  @ManyToOne(() => HonorTitle, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'title_id' })
  title?: HonorTitle;

  @Column({ name: 'faculty_unit_id', type: 'varchar', length: 36 })
  facultyUnitId: string;

  @ManyToOne(() => Unit, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'faculty_unit_id' })
  faculty?: Unit;

  @Column({ name: 'class_name', type: 'varchar', length: 50 })
  className: string;

  @Column({ type: 'varchar', length: 20, default: 'DRAFT' })
  status: HonorApplicationStatus;

  @Column({ name: 'access_code_hash', type: 'char', length: 64, nullable: true, select: false })
  accessCodeHash: string | null;

  @Column({ name: 'honor_highlight', type: 'varchar', length: 1000, nullable: true })
  honorHighlight: string | null;

  @Column({ name: 'decision_note', type: 'varchar', length: 1000, nullable: true })
  decisionNote: string | null;

  @Column({ name: 'submitted_at', type: 'datetime', precision: 3, nullable: true })
  submittedAt: Date | null;

  @Column({ name: 'reviewed_by', type: 'varchar', length: 36, nullable: true })
  reviewedBy: string | null;

  @Column({ name: 'reviewed_at', type: 'datetime', precision: 3, nullable: true })
  reviewedAt: Date | null;

  @Column({ name: 'created_by', type: 'varchar', length: 36, nullable: true })
  createdBy: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime', precision: 6 })
  updatedAt: Date;
}

@Index('UQ_honor_entries_app_criterion', ['applicationId', 'criterionId'], { unique: true })
@Index('IDX_honor_entries_app_status', ['applicationId', 'reviewStatus'])
@Entity('honor_criterion_entries')
export class HonorCriterionEntry {
  @PrimaryColumn({ type: 'char', length: 36 })
  id: string;

  @Column({ name: 'application_id', type: 'char', length: 36 })
  applicationId: string;

  @ManyToOne(() => HonorApplication, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'application_id' })
  application?: HonorApplication;

  @Column({ name: 'criterion_id', type: 'char', length: 36 })
  criterionId: string;

  @ManyToOne(() => HonorCriterion, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'criterion_id' })
  criterion?: HonorCriterion;

  @Column({ type: 'text', nullable: true })
  content: string | null;

  @Column({ name: 'achieved_period', type: 'varchar', length: 120, nullable: true })
  achievedPeriod: string | null;

  @Column({ name: 'confirming_unit', type: 'varchar', length: 200, nullable: true })
  confirmingUnit: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  note: string | null;

  @Column({ name: 'review_status', type: 'varchar', length: 20, default: 'PENDING' })
  reviewStatus: HonorCriterionStatus;

  @Column({ name: 'review_note', type: 'varchar', length: 1000, nullable: true })
  reviewNote: string | null;

  @Column({ name: 'reviewed_by', type: 'varchar', length: 36, nullable: true })
  reviewedBy: string | null;

  @Column({ name: 'reviewed_at', type: 'datetime', precision: 3, nullable: true })
  reviewedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime', precision: 6 })
  updatedAt: Date;
}

@Index('IDX_honor_evidences_entry', ['entryId'])
@Entity('honor_evidences')
export class HonorEvidence {
  @PrimaryColumn({ type: 'char', length: 36 })
  id: string;

  @Column({ name: 'entry_id', type: 'char', length: 36 })
  entryId: string;

  @ManyToOne(() => HonorCriterionEntry, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'entry_id' })
  entry?: HonorCriterionEntry;

  @Column({ name: 'file_id', type: 'char', length: 36 })
  fileId: string;

  @ManyToOne(() => HonorFile, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'file_id' })
  file?: HonorFile;

  @Column({ type: 'varchar', length: 255, nullable: true })
  caption: string | null;

  @Column({ name: 'sort_order', type: 'int', default: 0 })
  sortOrder: number;

  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 })
  createdAt: Date;
}

@Index('IDX_honor_logs_app_time', ['applicationId', 'createdAt'])
@Entity('honor_review_logs')
export class HonorReviewLog {
  @PrimaryColumn({ type: 'char', length: 36 })
  id: string;

  @Column({ name: 'application_id', type: 'char', length: 36 })
  applicationId: string;

  @ManyToOne(() => HonorApplication, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'application_id' })
  application?: HonorApplication;

  @Column({ name: 'criterion_id', type: 'char', length: 36, nullable: true })
  criterionId: string | null;

  @Column({ name: 'actor_id', type: 'varchar', length: 36, nullable: true })
  actorId: string | null;

  @Column({ name: 'from_status', type: 'varchar', length: 20, nullable: true })
  fromStatus: string | null;

  @Column({ name: 'to_status', type: 'varchar', length: 20 })
  toStatus: string;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  comment: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 })
  createdAt: Date;
}
