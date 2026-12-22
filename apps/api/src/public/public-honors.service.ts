// Dich vu cong khai cho sinh vien nop va tra cuu ho so tuyen duong - khop schema M1 10 bang
import { Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { appError } from '../common/errors';
import { HonorAccessService } from '../honors/honor-access.service';
import { HonorApplicationDetailDto, HonorsService, UploadedImageInput } from '../honors/honors.service';
import {
  PublicEvidenceAuthBodyDto, PublicHonorApplyDto, PublicHonorLookupDto, PublicSupplementCriterionDto,
} from './dto/public-honors.dto';
import { PublicLookupService } from './public-lookup.service';

const HEADER_MSSV = 'x-honor-mssv';
const HEADER_CODE = 'x-honor-access-code';

@Injectable()
export class PublicHonorsService {
  constructor(
    private readonly honors: HonorsService,
    private readonly access: HonorAccessService,
    private readonly lookup: PublicLookupService,
  ) {}

  listOpenHonors() {
    return this.honors.listTitles(true);
  }

  async apply(dto: PublicHonorApplyDto) {
    const mssv = await this.lookup.validMssv(dto.mssv);
    const hasExisting = await this.access.hasCode(mssv);
    if (hasExisting) {
      if (!dto.accessCode?.trim()) {
        throw appError(
          403,
          'ACCESS_CODE_REQUIRED',
          'MSSV này đã được cấp mã truy cập trước đó. Vui lòng nhập mã truy cập hiện tại để đăng ký thêm danh hiệu.',
        );
      }
      await this.access.verifyOrThrow(mssv, dto.accessCode);
    }

    const res = await this.honors.registerApplication(
      {
        titleId: dto.titleId,
        mssv,
        fullName: dto.fullName,
        className: dto.className,
        facultyUnitId: dto.facultyUnitId,
        criteria: dto.criteria,
      },
      { actor: null },
    );

    return {
      application: this.toPublicApplication(res.application),
      accessCode: res.accessCode,
      hasExistingAccessCode: res.accessCode === null,
    };
  }

  async lookupApplications(dto: PublicHonorLookupDto) {
    const mssv = await this.lookup.validMssv(dto.mssv);
    await this.access.verifyOrThrow(mssv, dto.accessCode);
    const apps = await this.honors.listApplicationsByMssv(mssv);
    return {
      mssv,
      applications: apps.map((a) => this.toPublicApplication(a)),
    };
  }

  async supplementCriterion(applicationId: string, criterionId: string, dto: PublicSupplementCriterionDto) {
    const mssv = await this.lookup.validMssv(dto.mssv);
    await this.access.verifyOrThrow(mssv, dto.accessCode);
    const app = await this.honors.upsertCriterionEntry(
      applicationId,
      criterionId,
      {
        content: dto.content,
        achievedPeriod: dto.achievedPeriod,
        confirmingUnit: dto.confirmingUnit,
        note: dto.note,
      },
      { actor: null, mssvScope: mssv },
    );
    return { application: this.toPublicApplication(app) };
  }

  async uploadEvidence(
    req: Request,
    applicationId: string,
    criterionId: string,
    body: PublicEvidenceAuthBodyDto,
    file: UploadedImageInput,
  ) {
    const mssv = await this.authenticateFromReq(req, body);
    const fallbackEntry =
      body.content && body.achievedPeriod && body.confirmingUnit
        ? {
            criterionId,
            content: body.content,
            achievedPeriod: body.achievedPeriod,
            confirmingUnit: body.confirmingUnit,
            note: body.note,
          }
        : undefined;
    const stored = await this.honors.uploadEvidence(applicationId, criterionId, file, {
      actor: null,
      mssvScope: mssv,
      fallbackEntry,
    });
    return {
      id: stored.id,
      originalName: stored.originalName,
      mimeType: stored.mimeType,
      sizeBytes: stored.sizeBytes,
    };
  }

  async replaceEvidence(req: Request, evidenceId: string, body: PublicEvidenceAuthBodyDto, file: UploadedImageInput) {
    const mssv = await this.authenticateFromReq(req, body);
    const stored = await this.honors.replaceEvidence(evidenceId, file, { actor: null, mssvScope: mssv });
    return {
      id: stored.id,
      originalName: stored.originalName,
      mimeType: stored.mimeType,
      sizeBytes: stored.sizeBytes,
    };
  }

  async deleteEvidence(req: Request, evidenceId: string, body?: PublicEvidenceAuthBodyDto) {
    const mssv = await this.authenticateFromReq(req, body);
    await this.honors.deleteEvidence(evidenceId, { actor: null, mssvScope: mssv });
  }

  async readEvidence(req: Request, evidenceId: string) {
    const mssv = await this.authenticateFromReq(req);
    return this.honors.readEvidence(evidenceId, { actor: null, mssvScope: mssv });
  }

  private async authenticateFromReq(req: Request, body?: PublicEvidenceAuthBodyDto): Promise<string> {
    const rawMssv = (body?.mssv || req.headers[HEADER_MSSV]) as string | undefined;
    const rawCode = (body?.accessCode || req.headers[HEADER_CODE]) as string | undefined;
    if (!rawMssv || !rawCode) {
      throw appError(401, 'ACCESS_CODE_REQUIRED', 'Cần cung cấp MSSV và mã truy cập hồ sơ.');
    }
    const mssv = await this.lookup.validMssv(String(rawMssv));
    await this.access.verifyOrThrow(mssv, String(rawCode));
    return mssv;
  }

  // [BM] Khong tra email, SDT, duong dan noi bo hay thong tin can bo xet duyet
  private toPublicApplication(app: HonorApplicationDetailDto) {
    return {
      id: app.id,
      titleId: app.titleId,
      titleCode: app.titleCode,
      titleName: app.titleName,
      academicYearName: app.academicYearName,
      isLocked: app.isLocked,
      submissionCloseAt: app.submissionCloseAt,
      mssv: app.mssv,
      fullName: app.fullName,
      className: app.className,
      facultyUnitId: app.facultyUnitId,
      facultyName: app.facultyName,
      status: app.status,
      submittedAt: app.submittedAt,
      reviewedAt: app.reviewedAt,
      decisionNote: app.decisionNote,
      criteria: app.criteria.map((c) => ({
        criterionId: c.criterionId,
        sortOrder: c.sortOrder,
        name: c.name,
        description: c.description,
        isRequired: c.isRequired,
        isHard: c.isHard,
        maxFiles: c.maxFiles,
        entry: c.entry
          ? {
              id: c.entry.id,
              content: c.entry.content,
              achievedPeriod: c.entry.achievedPeriod,
              confirmingUnit: c.entry.confirmingUnit,
              note: c.entry.note,
              reviewStatus: c.entry.reviewStatus,
              reviewNote: c.entry.reviewNote,
              reviewedAt: c.entry.reviewedAt,
              evidences: c.entry.evidences.map((f) => ({
                id: f.id,
                originalName: f.originalName,
                mimeType: f.mimeType,
                sizeBytes: f.sizeBytes,
                createdAt: f.createdAt,
              })),
            }
          : null,
      })),
    };
  }
}
