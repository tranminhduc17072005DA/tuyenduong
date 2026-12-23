import { Module } from '@nestjs/common';
import { HonorPdfService } from './honor-pdf.service';
import { HonorPublicationsController } from './honor-publications.controller';
import { HonorPublicationsService } from './honor-publications.service';
import { HonorStudentProfilesController } from './honor-student-profiles.controller';
import { HonorStudentProfilesService } from './honor-student-profiles.service';

@Module({ controllers: [HonorPublicationsController, HonorStudentProfilesController], providers: [HonorPublicationsService, HonorStudentProfilesService, HonorPdfService], exports: [HonorPublicationsService] })
export class HonorPublicationsModule {}
