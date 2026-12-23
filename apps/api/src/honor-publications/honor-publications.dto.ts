import { Transform } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  ValidateNested,
} from "class-validator";
import { Type } from "class-transformer";
import { PaginationQuery } from "../common/dto/pagination.dto";
import { TEMPLATE_TYPES } from "../honor-templates/honor-templates.constants";
import { line } from "../common/dto/transforms";

const optionalLine = ({ value }: { value: unknown }) => {
  const normalized = line({ value });
  return normalized === "" ? undefined : normalized;
};

export class HonorStudentOverrideDto {
  @Transform(({ value }) =>
    typeof value === "string" ? value.trim().toUpperCase() : value,
  )
  @IsString()
  @Matches(/^[0-9A-Z]{1,20}$/)
  mssv: string;
  @IsOptional()
  @Transform(optionalLine)
  @IsString()
  @Length(1, 100)
  fullName?: string;
  @IsOptional()
  @Transform(optionalLine)
  @IsString()
  @Length(1, 100)
  className?: string;
  @IsOptional()
  @Transform(optionalLine)
  @IsString()
  @Length(1, 150)
  faculty?: string;
  @IsOptional()
  @Transform(optionalLine)
  @IsString()
  @Length(1, 150)
  awardTitle?: string;
  @IsOptional()
  @Transform(optionalLine)
  @IsString()
  @Length(1, 1000)
  achievementContent?: string;
  @IsOptional()
  @IsString()
  @Matches(/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]{1,680000}$/)
  photoData?: string;
}

export class CreateHonorPublicationDto {
  @IsUUID() templateId: string;
  // Phat hanh tu ho so tuyen duong da duyet (CN 2): ho so phai APPROVED va chi gom dung sinh vien cua ho so.
  @IsOptional() @IsUUID() applicationId?: string;
  @Transform(line) @IsString() @Length(4, 20) academicYear: string;
  @Transform(line) @IsString() @Length(1, 150) awardTitle: string;
  @IsOptional() @IsIn(["PDF", "PNG", "JPG"]) format?: "PDF" | "PNG" | "JPG";
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => HonorStudentOverrideDto)
  students: HonorStudentOverrideDto[];
}

export class HonorPublicationListQuery extends PaginationQuery {
  @IsOptional() @IsUUID() applicationId?: string;
  @IsOptional() @IsUUID() templateId?: string;
  @IsOptional() @IsIn([...TEMPLATE_TYPES]) type?: string;
  @IsOptional() @Transform(line) @IsString() @Length(1, 100) q?: string;
  @IsOptional() @IsIn(["PDF", "PNG", "JPG"]) format?: "PDF" | "PNG" | "JPG";
  @IsOptional() @IsDateString({ strict: true }) from?: string;
  @IsOptional() @IsDateString({ strict: true }) to?: string;
}

export class ApprovedApplicationQuery extends PaginationQuery {
  @IsOptional() @Transform(line) @IsString() @Length(1, 100) q?: string;
  @IsOptional() @IsUUID() titleId?: string;
}
