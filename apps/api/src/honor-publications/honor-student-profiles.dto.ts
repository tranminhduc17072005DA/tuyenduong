import { IsString, Length } from 'class-validator';
import { Transform } from 'class-transformer';
import { line } from '../common/dto/transforms';

export class UpdateHonorStudentProfileDto {
  @Transform(line) @IsString() @Length(1, 100) className: string;
}
