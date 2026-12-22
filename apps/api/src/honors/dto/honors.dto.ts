// DTO vao / ra cho module Vinh danh - Tuyen duong (M1 10 bang honor_*)
import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize, IsArray, IsBoolean, IsDate, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateIf, ValidateNested,
} from 'class-validator';
import { PaginationQuery } from '../../common/dto/pagination.dto';
import { DATE_MSG, emptyToNull, isoDate, line, text } from '../../common/dto/transforms';
import {
  HONOR_APPLICATION_STATUSES, HONOR_CRITERION_STATUSES, HonorApplicationStatus, HonorCriterionStatus,
} from '../entities';

const REVIEW_STATUSES: Array<Exclude<HonorCriterionStatus, 'PENDING'>> = ['PASSED', 'FAILED', 'NEEDS_INFO'];

export class CreateHonorCriterionDto {
  @Transform(line) @IsString() @Length(1, 200, { message: 'Tên tiêu chí từ 1 đến 200 ký tự' })
  name: string;

  @IsOptional() @Transform(text) @Transform(emptyToNull) @IsString() @Length(1, 1000)
  description?: string | null;

  @IsOptional() @IsBoolean()
  isRequired?: boolean;

  @IsOptional() @IsBoolean()
  isHard?: boolean;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(5)
  maxFiles?: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(999)
  sortOrder?: number;
}

export class CreateHonorTitleDto {
  @IsUUID(undefined, { message: 'Năm học không hợp lệ' })
  academicYearId: string;

  @Transform(line) @IsString() @Length(1, 40, { message: 'Mã danh hiệu tối đa 40 ký tự' })
  code: string;

  @Transform(line) @IsString() @Length(1, 180, { message: 'Tên danh hiệu từ 1 đến 180 ký tự' })
  name: string;

  @IsOptional() @Transform(text) @Transform(emptyToNull) @IsString() @Length(1, 1000)
  description?: string | null;

  @IsOptional() @Transform(isoDate) @IsDate({ message: DATE_MSG })
  submissionOpenAt?: Date | null;

  @IsOptional() @Transform(isoDate) @IsDate({ message: DATE_MSG })
  submissionCloseAt?: Date | null;

  @IsOptional() @Transform(isoDate) @IsDate({ message: DATE_MSG })
  reviewCloseAt?: Date | null;

  @IsArray() @ArrayMinSize(1, { message: 'Danh hiệu phải có ít nhất 1 tiêu chí' })
  @ValidateNested({ each: true }) @Type(() => CreateHonorCriterionDto)
  criteria: CreateHonorCriterionDto[];
}

export class UpdateHonorTitleDto {
  @IsOptional() @Transform(line) @IsString() @Length(1, 180)
  name?: string;

  @IsOptional() @Transform(text) @Transform(emptyToNull) @IsString() @Length(1, 1000)
  description?: string | null;

  @IsOptional() @Transform(isoDate) @IsDate({ message: DATE_MSG })
  submissionOpenAt?: Date | null;

  @IsOptional() @Transform(isoDate) @IsDate({ message: DATE_MSG })
  submissionCloseAt?: Date | null;

  @IsOptional() @Transform(isoDate) @IsDate({ message: DATE_MSG })
  reviewCloseAt?: Date | null;
}

export class CriterionEntryInputDto {
  @IsUUID(undefined, { message: 'Mã tiêu chí không hợp lệ' })
  criterionId: string;

  @Transform(text) @IsString() @Length(1, 2000, { message: 'Nội dung đáp ứng tiêu chí từ 1 đến 2000 ký tự' })
  content: string;

  @Transform(line) @IsString() @Length(1, 120, { message: 'Thời gian / đợt đạt thành tích từ 1 đến 120 ký tự' })
  achievedPeriod: string;

  @Transform(line) @IsString() @Length(1, 200, { message: 'Đơn vị xác nhận từ 1 đến 200 ký tự' })
  confirmingUnit: string;

  @IsOptional() @Transform(text) @Transform(emptyToNull) @IsString() @Length(1, 500)
  note?: string | null;
}

export class CreateHonorApplicationDto {
  @IsUUID(undefined, { message: 'Danh hiệu không hợp lệ' })
  titleId: string;

  @Transform(line) @IsString() @Length(1, 20, { message: 'MSSV không hợp lệ' })
  mssv: string;

  @IsOptional() @Transform(line) @IsString() @Length(1, 120, { message: 'Họ tên tối đa 120 ký tự' })
  fullName?: string;

  @IsOptional() @Transform(line) @IsString() @Length(1, 50, { message: 'Lớp tối đa 50 ký tự' })
  className?: string;

  @IsOptional() @IsUUID(undefined, { message: 'Khoa không hợp lệ' })
  facultyUnitId?: string;

  @IsOptional() @IsBoolean()
  asDraft?: boolean;

  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => CriterionEntryInputDto)
  criteria?: CriterionEntryInputDto[];
}

export class UpsertCriterionEntryDto {
  @Transform(text) @IsString() @Length(1, 2000, { message: 'Nội dung đáp ứng tiêu chí từ 1 đến 2000 ký tự' })
  content: string;

  @Transform(line) @IsString() @Length(1, 120, { message: 'Thời gian / đợt đạt thành tích từ 1 đến 120 ký tự' })
  achievedPeriod: string;

  @Transform(line) @IsString() @Length(1, 200, { message: 'Đơn vị xác nhận từ 1 đến 200 ký tự' })
  confirmingUnit: string;

  @IsOptional() @Transform(text) @Transform(emptyToNull) @IsString() @Length(1, 500)
  note?: string | null;
}

export class ReviewCriterionDto {
  @IsIn(REVIEW_STATUSES, { message: 'Trạng thái xét duyệt tiêu chí chỉ có thể là PASSED, FAILED hoặc NEEDS_INFO' })
  status: Exclude<HonorCriterionStatus, 'PENDING'>;

  @ValidateIf((o: ReviewCriterionDto) => o.status !== 'PASSED')
  @Transform(text) @IsString() @Length(1, 1000, { message: 'Cần nhập nhận xét khi chấm Chưa đạt hoặc Bổ sung thông tin' })
  reviewNote?: string;
}

export class FacultyReviewDto {
  @IsIn(['RECOMMEND_APPROVE', 'RECOMMEND_REJECT', 'NEEDS_INFO'], { message: 'Kết quả rà soát không hợp lệ' })
  result: 'RECOMMEND_APPROVE' | 'RECOMMEND_REJECT' | 'NEEDS_INFO';

  @ValidateIf((o: FacultyReviewDto) => o.result !== 'RECOMMEND_APPROVE')
  @Transform(text) @IsString() @Length(1, 1000, { message: 'Cần nhập ghi chú khi đề xuất chưa đạt hoặc yêu cầu bổ sung' })
  note?: string;
}

export class DecideApplicationDto {
  @IsIn(['APPROVED', 'REJECTED', 'NEEDS_INFO'], {
    message: 'Quyết định chỉ có thể là APPROVED (ĐẠT), REJECTED (CHƯA ĐẠT) hoặc NEEDS_INFO (BỔ SUNG THÔNG TIN)',
  })
  decision: 'APPROVED' | 'REJECTED' | 'NEEDS_INFO';

  @ValidateIf((o: DecideApplicationDto) => o.decision !== 'APPROVED')
  @Transform(text) @IsString() @Length(1, 1000, { message: 'Cần nhập nhận xét khi chưa đạt hoặc yêu cầu bổ sung' })
  note?: string;

  @IsOptional() @Transform(text) @Transform(emptyToNull) @IsString() @Length(1, 1000, { message: 'Nội dung vinh danh tối đa 1000 ký tự' })
  honorHighlight?: string | null;
}

export class UpdateHighlightDto {
  @IsOptional() @Transform(text) @Transform(emptyToNull) @IsString() @Length(1, 1000, { message: 'Nội dung vinh danh tối đa 1000 ký tự' })
  honorHighlight?: string | null;
}

export class HonorApplicationQuery extends PaginationQuery {
  @IsOptional() @IsUUID()
  titleId?: string;

  @IsOptional() @IsUUID()
  facultyUnitId?: string;

  @IsOptional() @IsIn(HONOR_APPLICATION_STATUSES)
  status?: HonorApplicationStatus;

  @IsOptional() @Transform(line) @IsString() @Length(1, 50)
  q?: string;
}

export const _CRITERION_STATUSES = HONOR_CRITERION_STATUSES;
