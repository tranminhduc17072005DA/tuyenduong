// API quan tri danh hieu, dang ky ho so, minh chung va xet duyet (M1 10 bang honor_*)
import {
  Body, Controller, Delete, Get, Header, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query,
  Res, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { CurrentUser as CurrentUserType } from '../common/current-user';
import { CurrentUser, Roles } from '../common/decorators';
import { ReasonDto } from '../common/dto/reason.dto';
import { Err } from '../common/errors';
import { UploadCapacityInterceptor } from '../common/upload-capacity.interceptor';
import { CreateHonorPublicationDto } from './dto/honor-publication.dto';
import { HonorPublicationListQuery } from '../honor-publications/honor-publications.dto';
import {
  CreateHonorApplicationDto, CreateHonorTitleDto, DecideApplicationDto, FacultyReviewDto,
  HonorApplicationQuery, ReviewCriterionDto, UpdateHighlightDto, UpdateHonorTitleDto, UpsertCriterionEntryDto,
} from './dto/honors.dto';
import { ADMIN_EVIDENCE_UPLOAD_LIMITS } from './honors.constants';
import { HonorPublicationsService } from '../honor-publications/honor-publications.service';
import { HonorsService, UploadedImageInput } from './honors.service';

@Controller('admin/honors')
export class HonorsAdminController {
  constructor(
    private readonly honors: HonorsService,
    private readonly publications: HonorPublicationsService,
  ) {}

  // ---------- Ho so, minh chung, xet duyet (dat truoc :id de tranh xung dot route) ----------

  @Get('applications')
  listApplications(@CurrentUser() u: CurrentUserType, @Query() q: HonorApplicationQuery) {
    return this.honors.listApplications(u, q);
  }

  @Post('applications')
  registerApplication(@CurrentUser() u: CurrentUserType, @Body() dto: CreateHonorApplicationDto) {
    return this.honors.registerApplication(dto, { actor: u });
  }

  @Get('applications/:id')
  getApplication(@CurrentUser() u: CurrentUserType, @Param('id', ParseUUIDPipe) id: string) {
    return this.honors.getApplicationForAdmin(u, id);
  }

  // Phat hanh chung nhan PDF tu ho so da duyet: dung chung pipeline va lich su voi Studio (honor_publications).
  @Roles('SCHOOL_ADMIN')
  @Post('applications/:id/publications')
  async publishCertificate(
    @CurrentUser() u: CurrentUserType,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateHonorPublicationDto,
    @Res() res: Response,
  ) {
    const created = await this.publications.publishForApplication(u, id, dto.templateId);
    const file = await this.publications.download(u, created.id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="certificate-${created.id.slice(0, 8)}.pdf"`);
    res.setHeader('Content-Length', file.data.length);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.send(file.data);
  }

  @Roles('SCHOOL_ADMIN')
  @Get('applications/:id/publications')
  async listPublications(
    @CurrentUser() u: CurrentUserType,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const page = await this.publications.list(u, Object.assign(new HonorPublicationListQuery(), { applicationId: id, page: 1, limit: 50 }));
    return page.items.map((p) => ({
      id: p.id,
      templateId: p.templateId,
      templateName: p.templateName,
      format: p.outputFormat,
      studentCount: p.studentCount,
      sizeBytes: null,
      createdAt: p.createdAt,
    }));
  }

  @Roles('SCHOOL_ADMIN')
  @Get('publications/:id/download')
  @Header('Cache-Control', 'no-store')
  async downloadPublication(
    @CurrentUser() u: CurrentUserType,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    const file = await this.publications.download(u, id);
    const ext = file.format.toLowerCase();
    const type = file.format === 'PDF' ? 'application/pdf' : file.format === 'PNG' ? 'image/png' : 'image/jpeg';
    res.setHeader('Content-Type', type);
    res.setHeader('Content-Disposition', `attachment; filename="honor-${id.slice(0, 8)}.${ext}"`);
    res.setHeader('Content-Length', file.data.length);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(file.data);
  }

  @Put('applications/:id/criteria/:criterionId')
  upsertCriterion(
    @CurrentUser() u: CurrentUserType,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('criterionId', ParseUUIDPipe) criterionId: string,
    @Body() dto: UpsertCriterionEntryDto,
  ) {
    return this.honors.upsertCriterionEntry(id, criterionId, dto, { actor: u });
  }

  @Get('applications/:id/criteria/:criterionId/evidence')
  listEvidence(
    @CurrentUser() u: CurrentUserType,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('criterionId', ParseUUIDPipe) criterionId: string,
  ) {
    return this.honors.listCriterionEvidence(id, criterionId, { actor: u });
  }

  @Post('applications/:id/criteria/:criterionId/evidence')
  @UseInterceptors(UploadCapacityInterceptor, FileInterceptor('file', { limits: ADMIN_EVIDENCE_UPLOAD_LIMITS }))
  uploadEvidence(
    @CurrentUser() u: CurrentUserType,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('criterionId', ParseUUIDPipe) criterionId: string,
    @UploadedFile() file: UploadedImageInput | undefined,
  ) {
    if (!file) throw Err.bad('FILE_REQUIRED', 'Vui lòng chọn tệp ảnh minh chứng.');
    return this.honors.uploadEvidence(id, criterionId, file, { actor: u });
  }

  @Post('evidence/:fileId/replace')
  @HttpCode(200)
  @UseInterceptors(UploadCapacityInterceptor, FileInterceptor('file', { limits: ADMIN_EVIDENCE_UPLOAD_LIMITS }))
  replaceEvidence(
    @CurrentUser() u: CurrentUserType,
    @Param('fileId', ParseUUIDPipe) fileId: string,
    @UploadedFile() file: UploadedImageInput | undefined,
  ) {
    if (!file) throw Err.bad('FILE_REQUIRED', 'Vui lòng chọn tệp ảnh minh chứng.');
    return this.honors.replaceEvidence(fileId, file, { actor: u });
  }

  @Delete('evidence/:fileId')
  @HttpCode(204)
  async deleteEvidence(@CurrentUser() u: CurrentUserType, @Param('fileId', ParseUUIDPipe) fileId: string) {
    await this.honors.deleteEvidence(fileId, { actor: u });
  }

  @Get('evidence/:fileId')
  @Header('Cache-Control', 'no-store')
  async downloadEvidence(
    @CurrentUser() u: CurrentUserType,
    @Param('fileId', ParseUUIDPipe) fileId: string,
    @Res() res: Response,
  ) {
    const { file, buffer } = await this.honors.readEvidence(fileId, { actor: u });
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(buffer);
  }

  @Post('applications/:id/criteria/:criterionId/review')
  @HttpCode(200)
  reviewCriterion(
    @CurrentUser() u: CurrentUserType,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('criterionId', ParseUUIDPipe) criterionId: string,
    @Body() dto: ReviewCriterionDto,
  ) {
    return this.honors.reviewCriterion(u, id, criterionId, dto);
  }

  @Post('applications/:id/faculty-review')
  @HttpCode(200)
  facultyReview(
    @CurrentUser() u: CurrentUserType,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: FacultyReviewDto,
  ) {
    return this.honors.facultyReview(u, id, dto);
  }

  @Roles('SCHOOL_ADMIN')
  @Patch('applications/:id/highlight')
  updateHighlight(
    @CurrentUser() u: CurrentUserType,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateHighlightDto,
  ) {
    return this.honors.updateHighlight(u, id, dto.honorHighlight ?? null);
  }

  @Roles('SCHOOL_ADMIN')
  @Post('applications/:id/decide')
  @HttpCode(200)
  decideApplication(
    @CurrentUser() u: CurrentUserType,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DecideApplicationDto,
  ) {
    return this.honors.decideApplication(u, id, dto);
  }

  @Roles('SCHOOL_ADMIN')
  @Post('students/:mssv/reissue-access-code')
  @HttpCode(200)
  reissueAccessCode(@CurrentUser() u: CurrentUserType, @Param('mssv') mssv: string, @Body() dto: ReasonDto) {
    return this.honors.reissueAccessCode(u, mssv, dto.reason);
  }

  // ---------- Danh hieu & tieu chi (CN 2.1) ----------

  @Get()
  listTitles() {
    return this.honors.listTitles(false);
  }

  @Get(':id')
  getTitle(@Param('id', ParseUUIDPipe) id: string) {
    return this.honors.getTitle(id);
  }

  @Roles('SCHOOL_ADMIN')
  @Post()
  createTitle(@CurrentUser() u: CurrentUserType, @Body() dto: CreateHonorTitleDto) {
    return this.honors.createTitle(u, dto);
  }

  @Roles('SCHOOL_ADMIN')
  @Patch(':id')
  updateTitle(@CurrentUser() u: CurrentUserType, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateHonorTitleDto) {
    return this.honors.updateTitle(u, id, dto);
  }

  @Roles('SCHOOL_ADMIN')
  @Post(':id/lock')
  @HttpCode(200)
  lockTitle(@CurrentUser() u: CurrentUserType, @Param('id', ParseUUIDPipe) id: string) {
    return this.honors.setTitleLock(u, id, true);
  }

  @Roles('SCHOOL_ADMIN')
  @Post(':id/unlock')
  @HttpCode(200)
  unlockTitle(@CurrentUser() u: CurrentUserType, @Param('id', ParseUUIDPipe) id: string) {
    return this.honors.setTitleLock(u, id, false);
  }
}
