// DTO cong khai cho Cong sinh vien Tuyen duong (/api/public/honors/*) - khop schema M1 10 bang
import { Transform, Type } from 'class-transformer';
import {
  IsArray, IsOptional, IsString, IsUUID, Length, MaxLength, ValidateNested,
} from 'class-validator';
import { emptyToNull, line, text } from '../../common/dto/transforms';
import { CriterionEntryInputDto } from '../../honors/dto/honors.dto';

export class PublicHonorApplyDto {
  @IsUUID(undefined, { message: 'Danh hiệu không hợp lệ' })
  titleId: string;

  @Transform(line) @IsString() @Length(1, 20, { message: 'MSSV không hợp lệ' })
  mssv: string;

  @Transform(line) @IsString() @Length(2, 120, { message: 'Họ tên từ 2 đến 120 ký tự' })
  fullName: string;

  @IsOptional() @Transform(line) @IsString() @Length(1, 50, { message: 'Lớp tối đa 50 ký tự' })
  className?: string;

  @IsUUID(undefined, { message: 'Khoa không hợp lệ' })
  facultyUnitId: string;

  // Bat buoc neu MSSV nay da tung co AccessCode o ho so truoc
  @IsOptional() @Transform(line) @IsString() @MaxLength(20)
  accessCode?: string;

  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => CriterionEntryInputDto)
  criteria?: CriterionEntryInputDto[];
}

export class PublicHonorLookupDto {
  @Transform(line) @IsString() @Length(1, 20, { message: 'MSSV không hợp lệ' })
  mssv: string;

  @Transform(line) @IsString() @Length(1, 20, { message: 'Mã truy cập không hợp lệ' })
  accessCode: string;
}

export class PublicSupplementCriterionDto {
  @Transform(line) @IsString() @Length(1, 20, { message: 'MSSV không hợp lệ' })
  mssv: string;

  @Transform(line) @IsString() @Length(1, 20, { message: 'Mã truy cập không hợp lệ' })
  accessCode: string;

  @Transform(text) @IsString() @Length(1, 2000, { message: 'Nội dung đáp ứng tiêu chí từ 1 đến 2000 ký tự' })
  content: string;

  @Transform(line) @IsString() @Length(1, 120, { message: 'Thời gian / đợt đạt thành tích từ 1 đến 120 ký tự' })
  achievedPeriod: string;

  @Transform(line) @IsString() @Length(1, 200, { message: 'Đơn vị xác nhận từ 1 đến 200 ký tự' })
  confirmingUnit: string;

  @IsOptional() @Transform(text) @Transform(emptyToNull) @IsString() @Length(1, 500)
  note?: string | null;
}

export class PublicEvidenceAuthBodyDto {
  @IsOptional() @Transform(line) @IsString() @Length(1, 20)
  mssv?: string;

  @IsOptional() @Transform(line) @IsString() @Length(1, 20)
  accessCode?: string;

  @IsOptional() @Transform(text) @IsString() @Length(1, 2000)
  content?: string;

  @IsOptional() @Transform(line) @IsString() @Length(1, 120)
  achievedPeriod?: string;

  @IsOptional() @Transform(line) @IsString() @Length(1, 200)
  confirmingUnit?: string;

  @IsOptional() @Transform(text) @Transform(emptyToNull) @IsString() @Length(1, 500)
  note?: string | null;
}
