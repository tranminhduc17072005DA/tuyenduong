import { IsIn, IsUUID } from 'class-validator';

// Phat hanh chung nhan tu ho so da duyet. PNG/JPG duoc ve bang Canvas Studio nen o day chi cho phep PDF.
export class CreateHonorPublicationDto {
  @IsUUID()
  templateId: string;

  @IsIn(['PDF'])
  format: 'PDF';
}
