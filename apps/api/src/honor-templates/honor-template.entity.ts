// Mau thiet ke vinh danh dung chung toan truong (CN 4.1). Bang moi, khong sua bang cu.
// Rang buoc CHECK cho type / layout / status nam trong migration (TypeORM khong sinh CHECK cho MySQL).
import { Column, CreateDateColumn, DeleteDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import { HonorFile } from './honor-file.entity';
import { HonorTemplateLayout, HonorTemplateStatus, HonorTemplateType } from './honor-templates.constants';

// Cau hinh bo cuc: toa do tuong doi 0..1 theo kich thuoc trang de mot mau co gian dung moi do phan giai
export interface TemplateBox { x: number; y: number; w: number; h: number }
export interface TemplateTextField extends TemplateBox {
  fontSize: number; // % chieu cao trang (1..20)
  align: 'left' | 'center' | 'right';
  color: string; // #RRGGBB
  bold?: boolean;
  maxLines?: number;
}
export interface TemplatePhotoField extends TemplateBox { shape: 'RECT' | 'CIRCLE' }
export interface HonorTemplateConfig {
  font: { family: string };
  colors: { primary: string; text: string; accent: string };
  fields: {
    fullName: TemplateTextField;
    className: TemplateTextField;
    faculty: TemplateTextField;
    awardTitle: TemplateTextField;
    achievementContent: TemplateTextField;
    mssv?: TemplateTextField;
    academicYear?: TemplateTextField;
    studentPhoto?: TemplatePhotoField;
  };
  signature: { enabled: boolean; label?: string; signerName?: string; signerTitle?: string; box?: TemplateBox };
}

@Index('IDX_honor_templates_type_status', ['type', 'status'])
@Index('IDX_honor_templates_deleted_at', ['deletedAt'])
@Entity('honor_templates')
export class HonorTemplate {
  @PrimaryColumn({ type: 'char', length: 36 })
  id: string;

  @Column({ type: 'varchar', length: 150 })
  name: string;

  @Column({ type: 'varchar', length: 20 })
  type: HonorTemplateType;

  @Column({ type: 'varchar', length: 20 })
  layout: HonorTemplateLayout;

  @Column({ type: 'varchar', length: 10, default: 'DRAFT' })
  status: HonorTemplateStatus;

  @Column({ name: 'background_file_id', type: 'char', length: 36, nullable: true })
  backgroundFileId: string | null;

  @ManyToOne(() => HonorFile, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'background_file_id' })
  backgroundFile?: HonorFile | null;

  @Column({ type: 'json' })
  config: HonorTemplateConfig;

  @Column({ name: 'created_by', type: 'varchar', length: 36 })
  createdBy: string;

  @Column({ name: 'updated_by', type: 'varchar', length: 36, nullable: true })
  updatedBy: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime', precision: 6 })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'datetime', precision: 6, nullable: true })
  deletedAt: Date | null;
}