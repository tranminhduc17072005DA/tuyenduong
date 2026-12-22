import { Injectable, PayloadTooLargeException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { createHash, randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { CurrentUser } from '../common/current-user';
import { Err } from '../common/errors';
import { HonorFile } from '../honor-templates/honor-file.entity';
import { HonorTemplate } from '../honor-templates/honor-template.entity';
import { CreateHonorPublicationDto } from './dto/honor-publication.dto';
import { HonorApplication, HonorCriterion, HonorCriterionEntry, HonorFile as SubmissionFile } from './entities';
import { HonorPublication, HonorPublicationFormat } from './entities/honor-publication.entity';
import { HonorPublicationFile } from './entities/honor-publication-file.entity';
import { HonorCertificateRenderer } from './honor-certificate-renderer';

const FORMAT_INFO: Record<HonorPublicationFormat, { mimeType: string; extension: string }> = {
  PNG: { mimeType: 'image/png', extension: 'png' },
  JPG: { mimeType: 'image/jpeg', extension: 'jpg' },
  PDF: { mimeType: 'application/pdf', extension: 'pdf' },
};

interface PublicationHistoryRow {
  id: string;
  templateId: string;
  templateName: string;
  format: HonorPublicationFormat;
  batchCount: number;
  sizeBytes: number | null;
  mimeType: string | null;
  sha256: string | null;
  createdBy: string | null;
  createdAt: Date | string;
}

interface DownloadRow {
  data: Buffer;
  mimeType: string;
  format: HonorPublicationFormat;
  sha256: string;
}

export interface PublishedCertificate {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  data: Buffer;
}

@Injectable()
export class HonorPublicationsService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly renderer: HonorCertificateRenderer,
    private readonly audit: AuditService,
  ) {}

  async publish(actor: CurrentUser, applicationId: string, dto: CreateHonorPublicationDto): Promise<PublishedCertificate> {
    this.assertAdmin(actor);
    const application = await this.ds.getRepository(HonorApplication).findOne({
      where: { id: applicationId },
      relations: { profile: true, title: { academicYear: true }, faculty: true },
    });
    if (!application || !application.profile || !application.title) {
      throw Err.notFound('hồ sơ tuyên dương');
    }
    if (application.status !== 'APPROVED') {
      throw Err.conflict('APPLICATION_NOT_APPROVED', 'Chỉ có thể phát hành chứng nhận cho hồ sơ đã được duyệt.');
    }

    const template = await this.ds.getRepository(HonorTemplate).findOne({
      where: { id: dto.templateId, type: 'CERTIFICATE', status: 'ACTIVE' },
    });
    if (!template) throw Err.notFound('mẫu chứng nhận đang hoạt động');

    const [background, portrait, highlight] = await Promise.all([
      template.backgroundFileId ? this.readTemplateBackground(template.backgroundFileId) : null,
      application.profile.portraitFileId ? this.readPortrait(application.profile.portraitFileId) : null,
      this.getAchievementText(application.id, application.titleId, application.honorHighlight),
    ]);

    const page = await this.renderer.render({
      template,
      background,
      portrait,
      values: {
        fullName: application.profile.fullName,
        className: application.className,
        faculty: application.faculty?.name ?? '',
        awardTitle: application.title.name,
        achievementContent: highlight,
        mssv: application.profile.mssv,
        academicYear: application.title.academicYear?.name ?? '',
      },
    });
    const info = FORMAT_INFO[dto.format];
    const data = dto.format === 'PDF'
      ? await this.renderer.toPdf(page)
      : dto.format === 'JPG'
        ? await this.renderer.toJpeg(page)
        : page.png;
    if (data.length > 10 * 1024 * 1024) {
      throw new PayloadTooLargeException('Chứng nhận được tạo vượt quá giới hạn lưu trữ 10 MB.');
    }

    const publicationId = randomUUID();
    const fileId = randomUUID();
    const sha256 = createHash('sha256').update(data).digest('hex');
    await this.ds.transaction(async (manager) => {
      const currentApplication = await manager.findOne(HonorApplication, {
        where: { id: application.id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!currentApplication || currentApplication.status !== 'APPROVED') {
        throw Err.conflict('APPLICATION_NOT_APPROVED', 'Hồ sơ không còn ở trạng thái đã duyệt; hãy kiểm tra lại trước khi phát hành.');
      }
      const currentTemplate = await manager.findOne(HonorTemplate, {
        where: { id: template.id, type: 'CERTIFICATE', status: 'ACTIVE' },
        lock: { mode: 'pessimistic_write' },
      });
      if (!currentTemplate || currentApplication.updatedAt.getTime() !== application.updatedAt.getTime()
        || currentTemplate.updatedAt.getTime() !== template.updatedAt.getTime()) {
        throw Err.conflict('PUBLICATION_SOURCE_CHANGED', 'Hồ sơ hoặc mẫu đã thay đổi trong lúc tạo chứng nhận; vui lòng phát hành lại.');
      }
      await manager.insert(HonorPublication, {
        id: publicationId,
        templateId: template.id,
        titleId: application.titleId,
        applicationId: application.id,
        format: dto.format,
        batchCount: 1,
        overridesJson: null,
        createdBy: actor.id,
      });
      await manager.insert(HonorPublicationFile, {
        id: fileId,
        publicationId,
        mimeType: info.mimeType,
        sizeBytes: data.length,
        sha256,
        data,
      });
    });

    await this.audit.log(actor, 'HONOR_CERTIFICATE_ISSUE', 'honor_publication', publicationId, {
      after: { applicationId, templateId: template.id, format: dto.format, sizeBytes: data.length, sha256 },
    });
    const safeStudentId = application.profile.mssv.replace(/[^a-zA-Z0-9_-]/g, '_');
    return {
      id: publicationId,
      filename: `certificate-${safeStudentId}-${publicationId.slice(0, 8)}.${info.extension}`,
      mimeType: info.mimeType,
      sizeBytes: data.length,
      sha256,
      data,
    };
  }

  async listForApplication(actor: CurrentUser, applicationId: string) {
    this.assertAdmin(actor);
    const rows = await this.ds.createQueryBuilder()
      .select('p.id', 'id')
      .addSelect('p.template_id', 'templateId')
      .addSelect('t.name', 'templateName')
      .addSelect('p.format', 'format')
      .addSelect('p.batch_count', 'batchCount')
      .addSelect('f.size_bytes', 'sizeBytes')
      .addSelect('f.mime_type', 'mimeType')
      .addSelect('f.sha256', 'sha256')
      .addSelect('p.created_by', 'createdBy')
      .addSelect('p.created_at', 'createdAt')
      .from(HonorPublication, 'p')
      .innerJoin(HonorTemplate, 't', 't.id = p.template_id')
      .leftJoin(HonorPublicationFile, 'f', 'f.publication_id = p.id')
      .where('p.application_id = :applicationId', { applicationId })
      .orderBy('p.created_at', 'DESC')
      .getRawMany<PublicationHistoryRow>();
    return rows;
  }

  async download(actor: CurrentUser, publicationId: string) {
    this.assertAdmin(actor);
    const row = await this.ds.createQueryBuilder()
      .select('f.data', 'data')
      .addSelect('f.mime_type', 'mimeType')
      .addSelect('p.format', 'format')
      .addSelect('f.sha256', 'sha256')
      .from(HonorPublicationFile, 'f')
      .innerJoin(HonorPublication, 'p', 'p.id = f.publication_id')
      .where('p.id = :publicationId', { publicationId })
      .getRawOne<DownloadRow>();
    if (!row) throw Err.notFound('tệp chứng nhận');
    const info = FORMAT_INFO[row.format];
    return {
      filename: `certificate-${publicationId.slice(0, 8)}.${info.extension}`,
      mimeType: row.mimeType,
      sha256: row.sha256,
      data: row.data,
    };
  }

  private async getAchievementText(applicationId: string, titleId: string, highlight: string | null): Promise<string> {
    if (highlight?.trim()) return highlight.trim();
    const [criteria, entries] = await Promise.all([
      this.ds.getRepository(HonorCriterion).find({ where: { titleId }, order: { sortOrder: 'ASC' } }),
      this.ds.getRepository(HonorCriterionEntry).find({ where: { applicationId, reviewStatus: 'PASSED' } }),
    ]);
    const criterionNames = new Map(criteria.map((criterion) => [criterion.id, criterion.name]));
    return entries
      .filter((entry) => Boolean(entry.content?.trim()))
      .map((entry) => `${criterionNames.get(entry.criterionId) ?? 'Thành tích'}: ${entry.content!.trim()}`)
      .join('\n');
  }

  private async readTemplateBackground(fileId: string): Promise<Buffer> {
    const file = await this.ds.getRepository(HonorFile).createQueryBuilder('f')
      .addSelect('f.data')
      .where('f.id = :fileId', { fileId })
      .getOne();
    if (!file) throw Err.conflict('TEMPLATE_BACKGROUND_MISSING', 'Không tìm thấy ảnh nền của mẫu chứng nhận.');
    return file.data;
  }

  private async readPortrait(fileId: string): Promise<Buffer | null> {
    const file = await this.ds.getRepository(SubmissionFile).createQueryBuilder('f')
      .addSelect('f.data')
      .where('f.id = :fileId', { fileId })
      .getOne();
    return file?.data ?? null;
  }

  private assertAdmin(actor: CurrentUser): void {
    if (actor.role !== 'SCHOOL_ADMIN') throw Err.forbidden();
  }
}
