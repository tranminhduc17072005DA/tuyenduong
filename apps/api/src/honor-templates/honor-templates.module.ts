// Module mau thiet ke vinh danh dung chung (CN 4.1). Entity va migration dang ky trong database/data-source.ts.
import { Module } from '@nestjs/common';
import { HonorFilesService } from './honor-files.service';
import { HonorTemplatesController } from './honor-templates.controller';
import { HonorTemplatesService } from './honor-templates.service';

@Module({
  controllers: [HonorTemplatesController],
  providers: [HonorTemplatesService, HonorFilesService],
  exports: [HonorTemplatesService, HonorFilesService],
})
export class HonorTemplatesModule {}