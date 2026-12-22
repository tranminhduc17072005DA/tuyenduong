// /api/admin/honor-templates - controller mong; quyen kiem tra trong service. @Roles de route-sweep test tu phat hien.
import {
  Body, Controller, Delete, Get, Header, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, StreamableFile, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CurrentUser as CurrentUserType } from '../common/current-user';
import { CurrentUser, Roles } from '../common/decorators';
import { UploadCapacityInterceptor } from '../common/upload-capacity.interceptor';
import { ReasonDto } from '../common/dto/reason.dto';
import { UploadedImage } from './honor-files.service';
import { MAX_BACKGROUND_BYTES } from './honor-templates.constants';
import { CreateHonorTemplateDto, HonorTemplateListQuery, UpdateHonorTemplateDto } from './honor-templates.dto';
import { HonorTemplatesService } from './honor-templates.service';

@Controller('admin/honor-templates')
export class HonorTemplatesController {
  constructor(private readonly templates: HonorTemplatesService) {}

  @Header('Cache-Control', 'no-store')
  @Get()
  list(@CurrentUser() u: CurrentUserType, @Query() q: HonorTemplateListQuery) {
    return this.templates.list(u, q);
  }

  @Header('Cache-Control', 'no-store')
  @Get(':id')
  get(@CurrentUser() u: CurrentUserType, @Param('id', ParseUUIDPipe) id: string) {
    return this.templates.get(u, id);
  }

  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @Get(':id/background')
  async background(@CurrentUser() u: CurrentUserType, @Param('id', ParseUUIDPipe) id: string) {
    const f = await this.templates.getBackground(u, id);
    return new StreamableFile(f.data, { type: f.mimeType });
  }

  @Roles('SCHOOL_ADMIN')
  @Post()
  create(@CurrentUser() u: CurrentUserType, @Body() dto: CreateHonorTemplateDto) {
    return this.templates.create(u, dto);
  }

  @Roles('SCHOOL_ADMIN')
  @Patch(':id')
  update(@CurrentUser() u: CurrentUserType, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateHonorTemplateDto) {
    return this.templates.update(u, id, dto);
  }

  @Roles('SCHOOL_ADMIN')
  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() u: CurrentUserType, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto) {
    await this.templates.remove(u, id, dto.reason);
  }

  @Roles('SCHOOL_ADMIN')
  @Post(':id/background')
  @UseInterceptors(UploadCapacityInterceptor, FileInterceptor('file', {
    limits: { fileSize: MAX_BACKGROUND_BYTES, files: 1, fields: 0, fieldSize: 8 * 1024, parts: 1 },
  }))
  setBackground(@CurrentUser() u: CurrentUserType, @Param('id', ParseUUIDPipe) id: string, @UploadedFile() file: UploadedImage | undefined) {
    return this.templates.setBackground(u, id, file);
  }

  @Roles('SCHOOL_ADMIN')
  @Delete(':id/background')
  @HttpCode(204)
  async removeBackground(@CurrentUser() u: CurrentUserType, @Param('id', ParseUUIDPipe) id: string) {
    await this.templates.removeBackground(u, id);
  }
}