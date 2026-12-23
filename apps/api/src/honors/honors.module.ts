// Module Tuyen duong (CN 2.1, 2.2, 2.3)
import { forwardRef, Module } from '@nestjs/common';
import { ActivitiesModule } from '../activities/activities.module';
import { PublicModule } from '../public/public.module';
import { HonorAccessService } from './honor-access.service';
import { HonorPublicationsModule } from '../honor-publications/honor-publications.module';
import { HonorFilesService } from './honor-files.service';
import { HonorsAdminController } from './honors-admin.controller';
import { HonorsService } from './honors.service';

@Module({
  imports: [ActivitiesModule, HonorPublicationsModule, forwardRef(() => PublicModule)],
  controllers: [HonorsAdminController],
  providers: [HonorAccessService, HonorFilesService, HonorsService],
  exports: [HonorAccessService, HonorFilesService, HonorsService],
})
export class HonorsModule {}
