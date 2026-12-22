import { IsIn, IsUUID } from 'class-validator';
import { HonorPublicationFormat } from '../entities/honor-publication.entity';

export class CreateHonorPublicationDto {
  @IsUUID()
  templateId: string;

  @IsIn(['PNG', 'JPG', 'PDF'])
  format: HonorPublicationFormat;
}
