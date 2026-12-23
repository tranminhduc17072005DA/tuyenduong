// DTO quan tri mau vinh danh dung chung (CN 4.1). Moi truong con deu khai bao decorator vi ValidationPipe dung whitelist + forbidNonWhitelisted.
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean, IsDefined, IsIn, IsInt, IsNumber, IsObject, IsOptional, IsString, Length, Matches, Max, Min, ValidateIf, ValidateNested,
} from 'class-validator';
import { PaginationQuery } from '../common/dto/pagination.dto';
import { line } from '../common/dto/transforms';
import { HonorFile } from './honor-file.entity';
import { HonorTemplate, HonorTemplateConfig } from './honor-template.entity';
import {
  HonorTemplateLayout, HonorTemplateStatus, HonorTemplateType, TEMPLATE_FONTS, TEMPLATE_LAYOUTS, TEMPLATE_STATUSES, TEMPLATE_TYPES,
} from './honor-templates.constants';

const HEX = /^#[0-9a-fA-F]{6}$/;
const HEX_MSG = 'Màu phải theo dạng #RRGGBB';
const unit = { message: 'Tọa độ phải là số từ 0 đến 1' };
const optionalLine = ({ value }: { value: unknown }) => {
  const normalized = line({ value });
  return normalized === '' ? undefined : normalized;
};

// Signature placement is optional UI configuration. Old clients/templates can
// contain null or missing coordinates, so provide the standard safe box before
// nested validation instead of blocking template creation.
function normalizeSignatureBox(value: unknown): { x: number; y: number; w: number; h: number } {
  const input = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const coord = (key: string, fallback: number, min: number, max: number) => {
    const raw = input[key];
    const number = typeof raw === 'number' ? raw : Number.NaN;
    if (!Number.isFinite(number)) return fallback;
    const clamped = Math.min(Math.max(number, min), max);
    return Math.round(clamped * 10_000) / 10_000;
  };
  const x = coord('x', 0.25, 0, 0.95);
  const y = coord('y', 0.89, 0, 0.95);
  return {
    x,
    y,
    w: coord('w', 0.5, 0.01, Math.max(0.01, 0.96 - x)),
    h: coord('h', 0.07, 0.01, Math.max(0.01, 0.96 - y)),
  };
}

// Truong bat buoc dang object: @ValidateNested mot minh bo qua undefined / null
function RequiredObject(): PropertyDecorator {
  return (target, key) => {
    IsDefined({ message: `Thiếu ${String(key)}` })(target, key);
    IsObject({ message: `${String(key)} phải là object` })(target, key);
    ValidateNested()(target, key);
  };
}

// Co the bo trong, nhung da gui thi phai hop le (@IsOptional cho ca null lot qua)
const Maybe = () => ValidateIf((_, v) => v !== undefined);

export class BoxDto {
  @IsNumber({ maxDecimalPlaces: 4 }, unit) @Min(0, unit) @Max(1, unit) x: number;
  @IsNumber({ maxDecimalPlaces: 4 }, unit) @Min(0, unit) @Max(1, unit) y: number;
  @IsNumber({ maxDecimalPlaces: 4 }, unit) @Min(0.01, { message: 'Chiều rộng phải từ 0.01 đến 1' }) @Max(1, unit) w: number;
  @IsNumber({ maxDecimalPlaces: 4 }, unit) @Min(0.01, { message: 'Chiều cao phải từ 0.01 đến 1' }) @Max(1, unit) h: number;
}

export class TextFieldDto extends BoxDto {
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(1, { message: 'Cỡ chữ phải từ 1 đến 20 (% chiều cao trang)' }) @Max(20, { message: 'Cỡ chữ phải từ 1 đến 20 (% chiều cao trang)' })
  fontSize: number;

  @IsIn(['left', 'center', 'right'], { message: 'align phải là left, center hoặc right' })
  align: 'left' | 'center' | 'right';

  @Matches(HEX, { message: HEX_MSG })
  color: string;

  @IsOptional() @IsBoolean() bold?: boolean;
  @IsOptional() @IsInt() @Min(1) @Max(10) maxLines?: number;
}

export class PhotoFieldDto extends BoxDto {
  @IsIn(['RECT', 'CIRCLE'], { message: 'shape phải là RECT hoặc CIRCLE' })
  shape: 'RECT' | 'CIRCLE';
}

export class FontDto {
  @IsIn([...TEMPLATE_FONTS], { message: `Font phải thuộc danh sách: ${TEMPLATE_FONTS.join(', ')}` })
  family: string;
}

export class ColorsDto {
  @Matches(HEX, { message: HEX_MSG }) primary: string;
  @Matches(HEX, { message: HEX_MSG }) text: string;
  @Matches(HEX, { message: HEX_MSG }) accent: string;
}

export class FieldsDto {
  @RequiredObject() @Type(() => TextFieldDto) fullName: TextFieldDto;
  @RequiredObject() @Type(() => TextFieldDto) className: TextFieldDto;
  @RequiredObject() @Type(() => TextFieldDto) faculty: TextFieldDto;
  @RequiredObject() @Type(() => TextFieldDto) awardTitle: TextFieldDto;
  @RequiredObject() @Type(() => TextFieldDto) achievementContent: TextFieldDto;
  @Maybe() @IsObject() @ValidateNested() @Type(() => TextFieldDto) mssv?: TextFieldDto;
  @Maybe() @IsObject() @ValidateNested() @Type(() => TextFieldDto) academicYear?: TextFieldDto;
  @Maybe() @IsObject() @ValidateNested() @Type(() => PhotoFieldDto) studentPhoto?: PhotoFieldDto;
}

export class SignatureDto {
  @IsBoolean() enabled: boolean;
  @IsOptional() @Transform(optionalLine) @IsString() @Length(1, 100) label?: string;
  @IsOptional() @Transform(optionalLine) @IsString() @Length(1, 100) signerName?: string;
  @IsOptional() @Transform(optionalLine) @IsString() @Length(1, 100) signerTitle?: string;
  @Maybe()
  @Transform(({ value }) => Object.assign(new BoxDto(), normalizeSignatureBox(value)))
  @IsObject() @ValidateNested() @Type(() => BoxDto)
  box?: BoxDto;
}

export class TemplateConfigDto {
  @RequiredObject() @Type(() => FontDto) font: FontDto;
  @RequiredObject() @Type(() => ColorsDto) colors: ColorsDto;
  @RequiredObject() @Type(() => FieldsDto) fields: FieldsDto;
  @RequiredObject() @Type(() => SignatureDto) signature: SignatureDto;
}

const nameRule = { message: 'Tên mẫu phải từ 3 đến 150 ký tự' };

export class CreateHonorTemplateDto {
  @Transform(line) @IsString() @Length(3, 150, nameRule) name: string;
  @IsIn([...TEMPLATE_TYPES], { message: `type phải thuộc: ${TEMPLATE_TYPES.join(', ')}` }) type: HonorTemplateType;
  @IsIn([...TEMPLATE_LAYOUTS], { message: `layout phải thuộc: ${TEMPLATE_LAYOUTS.join(', ')}` }) layout: HonorTemplateLayout;
  @Maybe() @IsIn([...TEMPLATE_STATUSES], { message: 'status phải là DRAFT hoặc ACTIVE' }) status?: HonorTemplateStatus;
  @RequiredObject() @Type(() => TemplateConfigDto) config: TemplateConfigDto;
}

export class UpdateHonorTemplateDto {
  @Maybe() @Transform(line) @IsString() @Length(3, 150, nameRule) name?: string;
  @Maybe() @IsIn([...TEMPLATE_TYPES]) type?: HonorTemplateType;
  @Maybe() @IsIn([...TEMPLATE_LAYOUTS]) layout?: HonorTemplateLayout;
  @Maybe() @IsIn([...TEMPLATE_STATUSES]) status?: HonorTemplateStatus;
  @Maybe() @IsObject() @ValidateNested() @Type(() => TemplateConfigDto) config?: TemplateConfigDto;
}

export class HonorTemplateListQuery extends PaginationQuery {
  @IsOptional() @IsIn([...TEMPLATE_TYPES]) type?: HonorTemplateType;
  @IsOptional() @IsIn([...TEMPLATE_LAYOUTS]) layout?: HonorTemplateLayout;
  @IsOptional() @IsIn([...TEMPLATE_STATUSES]) status?: HonorTemplateStatus;
  @IsOptional() @Transform(line) @IsString() @Length(1, 100) q?: string;
}

export interface HonorTemplateView {
  id: string;
  name: string;
  type: HonorTemplateType;
  layout: HonorTemplateLayout;
  status: HonorTemplateStatus;
  hasBackground: boolean;
  background: { id: string; mimeType: string; sizeBytes: number } | null;
  config: HonorTemplateConfig;
  createdAt: Date;
  updatedAt: Date;
}

export function toTemplateView(t: HonorTemplate, f?: HonorFile | null): HonorTemplateView {
  return {
    id: t.id, name: t.name, type: t.type, layout: t.layout, status: t.status,
    hasBackground: !!t.backgroundFileId,
    background: f ? { id: f.id, mimeType: f.mimeType, sizeBytes: f.sizeBytes } : null,
    config: t.config, createdAt: t.createdAt, updatedAt: t.updatedAt,
  };
}
