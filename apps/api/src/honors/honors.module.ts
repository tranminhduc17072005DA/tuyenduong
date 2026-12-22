// Module Tuyen duong (CN 2.1, 2.2, 2.3)
import { forwardRef, Module } from '@nestjs/common';
import { ActivitiesModule } from '../activities/activities.module';
import { PublicModule } from '../public/public.module';
import { HonorAccessService } from './honor-access.service';
import { HonorCertificateRenderer } from './honor-certificate-renderer';
import { HonorFilesService } from './honor-files.service';
import { HonorsAdminController } from './honors-admin.controller';
import { HonorPublicationsService } from './honor-publications.service';
import { HonorsService } from './honors.service';

@Module({
  imports: [ActivitiesModule, forwardRef(() => PublicModule)],
  controllers: [HonorsAdminController],
  providers: [HonorAccessService, HonorCertificateRenderer, HonorFilesService, HonorPublicationsService, HonorsService],
  exports: [HonorAccessService, HonorFilesService, HonorPublicationsService, HonorsService],
})
export class HonorsModule {}
