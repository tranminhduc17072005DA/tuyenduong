// API cong khai cho sinh vien nop va tra cuu ho so tuyen duong - /api/public/honors/*
import {
  Body, Controller, Delete, Get, Header, HttpCode, Param, ParseUUIDPipe, Patch, Post, Req, Res,
  UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { Public } from '../common/decorators';
import { Err } from '../common/errors';
import { UploadCapacityInterceptor } from '../common/upload-capacity.interceptor';
import { UploadedImageInput } from '../honors/honors.service';
import { PUBLIC_EVIDENCE_UPLOAD_LIMITS } from '../honors/honors.constants';
import {
  PublicEvidenceAuthBodyDto, PublicHonorApplyDto, PublicHonorLookupDto, PublicSupplementCriterionDto,
} from './dto/public-honors.dto';
import { PublicContextService } from './public-context.service';
import { PublicHonorsService } from './public-honors.service';
import { PublicGuard } from './public.guard';

const NO_STORE = 'no-store';

@Public()
@SkipThrottle()
@UseGuards(PublicGuard)
@Controller('public/honors')
export class PublicHonorsController {
  constructor(
    private readonly ctx: PublicContextService,
    private readonly svc: PublicHonorsService,
  ) {}

  @Get()
  @Header('Cache-Control', NO_STORE)
  async listOpen(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.ctx.begin(req, res, { issue: true });
    return this.svc.listOpenHonors();
  }

  @Post('applications')
  @Header('Cache-Control', NO_STORE)
  async apply(
    @Body() dto: PublicHonorApplyDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.ctx.begin(req, res, { issue: true, limit: 'checkin' });
    return this.svc.apply(dto);
  }

  @Post('lookup')
  @HttpCode(200)
  @Header('Cache-Control', NO_STORE)
  async lookup(
    @Body() dto: PublicHonorLookupDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.ctx.begin(req, res, { limit: 'checkin' });
    return this.svc.lookupApplications(dto);
  }

  @Patch('applications/:id/criteria/:criterionId')
  @Header('Cache-Control', NO_STORE)
  async supplementCriterion(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('criterionId', ParseUUIDPipe) criterionId: string,
    @Body() dto: PublicSupplementCriterionDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.ctx.begin(req, res, { limit: 'edit' });
    return this.svc.supplementCriterion(id, criterionId, dto);
  }

  @Post('applications/:id/criteria/:criterionId/evidence')
  @Header('Cache-Control', NO_STORE)
  @UseInterceptors(UploadCapacityInterceptor, FileInterceptor('file', { limits: PUBLIC_EVIDENCE_UPLOAD_LIMITS }))
  async uploadEvidence(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('criterionId', ParseUUIDPipe) criterionId: string,
    @Body() body: PublicEvidenceAuthBodyDto,
    @UploadedFile() file: UploadedImageInput | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.ctx.begin(req, res, { limit: 'checkin' });
    if (!file) throw Err.bad('FILE_REQUIRED', 'Vui lòng chọn tệp ảnh minh chứng.');
    return this.svc.uploadEvidence(req, id, criterionId, body, file);
  }

  @Post('evidence/:fileId/replace')
  @HttpCode(200)
  @Header('Cache-Control', NO_STORE)
  @UseInterceptors(UploadCapacityInterceptor, FileInterceptor('file', { limits: PUBLIC_EVIDENCE_UPLOAD_LIMITS }))
  async replaceEvidence(
    @Param('fileId', ParseUUIDPipe) fileId: string,
    @Body() body: PublicEvidenceAuthBodyDto,
    @UploadedFile() file: UploadedImageInput | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.ctx.begin(req, res, { limit: 'edit' });
    if (!file) throw Err.bad('FILE_REQUIRED', 'Vui lòng chọn tệp ảnh minh chứng.');
    return this.svc.replaceEvidence(req, fileId, body, file);
  }

  @Delete('evidence/:fileId')
  @HttpCode(204)
  @Header('Cache-Control', NO_STORE)
  async deleteEvidence(
    @Param('fileId', ParseUUIDPipe) fileId: string,
    @Body() body: PublicEvidenceAuthBodyDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.ctx.begin(req, res, { limit: 'edit' });
    await this.svc.deleteEvidence(req, fileId, body);
  }

  @Get('evidence/:fileId')
  @Header('Cache-Control', NO_STORE)
  async readEvidence(
    @Param('fileId', ParseUUIDPipe) fileId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.ctx.begin(req, res);
    const { file, buffer } = await this.svc.readEvidence(req, fileId);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(buffer);
  }
}
