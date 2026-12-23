// Quan ly mau thiet ke vinh danh dung chung (CN 4.1).
// [BM] Quyen kiem tra o day: tao / sua / xoa / doi anh nen chi QTV truong; quan ly khoa chi xem mau da ACTIVE.
// Mau dung chung toan truong nen khong loc theo don vi.
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { DataSource, EntityManager } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { CurrentUser } from '../common/current-user';
import { Page } from '../common/dto/pagination.dto';
import { Err } from '../common/errors';
import { escapeLike } from '../common/sql';
import { HonorFile } from './honor-file.entity';
import { HonorFilesService, UploadedImage } from './honor-files.service';
import { HonorTemplate, HonorTemplateConfig, TemplateBox } from './honor-template.entity';
import {
  CreateHonorTemplateDto, HonorTemplateListQuery, HonorTemplateView, toTemplateView, UpdateHonorTemplateDto,
} from './honor-templates.dto';

const EPS = 1e-6;

// khung phai nam gon trong trang: x + w <= 1, y + h <= 1
export function assertConfigGeometry(config: HonorTemplateConfig): void {
  const boxes: [string, TemplateBox | undefined][] = [
    ...Object.entries(config.fields),
    ['signature', config.signature.enabled ? config.signature.box : undefined],
  ];
  for (const [name, b] of boxes) {
    if (!b) continue;
    if (b.x + b.w > 1 + EPS || b.y + b.h > 1 + EPS) {
      throw Err.bad('BOX_OUT_OF_PAGE', `Khung "${name}" vượt ra ngoài trang (x + w và y + h phải ≤ 1).`);
    }
  }
}

const summary = (t: HonorTemplate) => ({ name: t.name, type: t.type, layout: t.layout, status: t.status, backgroundFileId: t.backgroundFileId });

function withSignatureDefaults(input: HonorTemplateConfig): HonorTemplateConfig {
  const config = structuredClone(input);
  config.signature ??= { enabled: false };
  config.signature.box ??= { x: 0.25, y: 0.89, w: 0.5, h: 0.07 };
  return config;
}

@Injectable()
export class HonorTemplatesService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly audit: AuditService,
    private readonly files: HonorFilesService,
  ) {}

  private assertAdmin(actor: CurrentUser): void {
    if (actor.role !== 'SCHOOL_ADMIN') throw Err.forbidden();
  }

  // [BM] quan ly khoa chi thay mau ACTIVE; mau nhap tra 404 de khong lo su ton tai
  private async load(m: EntityManager, actor: CurrentUser, id: string, lock = false): Promise<HonorTemplate> {
    const t = await m.findOne(HonorTemplate, { where: { id }, ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}) });
    if (!t || (actor.role !== 'SCHOOL_ADMIN' && t.status !== 'ACTIVE')) throw Err.notFound('mẫu vinh danh');
    return t;
  }

  private async view(m: EntityManager, t: HonorTemplate): Promise<HonorTemplateView> {
    const f = t.backgroundFileId ? await m.findOneBy(HonorFile, { id: t.backgroundFileId }) : null;
    return toTemplateView(t, f);
  }

  async list(actor: CurrentUser, q: HonorTemplateListQuery): Promise<Page<HonorTemplateView>> {
    const qb = this.ds.getRepository(HonorTemplate).createQueryBuilder('t');
    if (actor.role !== 'SCHOOL_ADMIN') qb.andWhere("t.status = 'ACTIVE'");
    else if (q.status) qb.andWhere('t.status = :status', { status: q.status });
    if (q.type) qb.andWhere('t.type = :type', { type: q.type });
    if (q.layout) qb.andWhere('t.layout = :layout', { layout: q.layout });
    if (q.q) qb.andWhere('t.name LIKE :q', { q: `%${escapeLike(q.q)}%` });
    const [rows, total] = await qb.orderBy('t.updatedAt', 'DESC').addOrderBy('t.id', 'ASC')
      .skip((q.page - 1) * q.limit).take(q.limit).getManyAndCount();
    const items = await Promise.all(rows.map((t) => this.view(this.ds.manager, t)));
    return { items, total, page: q.page, limit: q.limit };
  }

  async get(actor: CurrentUser, id: string): Promise<HonorTemplateView> {
    return this.view(this.ds.manager, await this.load(this.ds.manager, actor, id));
  }

  async create(actor: CurrentUser, dto: CreateHonorTemplateDto): Promise<HonorTemplateView> {
    this.assertAdmin(actor);
    const config = withSignatureDefaults(dto.config as unknown as HonorTemplateConfig);
    assertConfigGeometry(config);
    await this.assertNameFree(dto.name);
    const t = await this.ds.getRepository(HonorTemplate).save({
      id: randomUUID(), name: dto.name, type: dto.type, layout: dto.layout, status: dto.status ?? 'DRAFT',
      backgroundFileId: null, config, createdBy: actor.id, updatedBy: actor.id,
    });
    await this.audit.log(actor, 'HONOR_TEMPLATE_CREATE', 'honor_template', t.id, { after: summary(t) });
    return toTemplateView(t);
  }

  async update(actor: CurrentUser, id: string, dto: UpdateHonorTemplateDto): Promise<HonorTemplateView> {
    this.assertAdmin(actor);
    const nextConfig = dto.config ? withSignatureDefaults(dto.config as unknown as HonorTemplateConfig) : undefined;
    if (nextConfig) assertConfigGeometry(nextConfig);
    const out = await this.ds.transaction(async (m) => {
      const t = await this.load(m, actor, id, true);
      const before = summary(t);
      if (dto.name !== undefined && dto.name !== t.name) {
        await this.assertNameFree(dto.name, t.id);
        t.name = dto.name;
      }
      if (dto.type !== undefined) t.type = dto.type;
      if (dto.layout !== undefined) t.layout = dto.layout;
      if (dto.status !== undefined) t.status = dto.status;
      if (nextConfig) t.config = nextConfig;
      t.updatedBy = actor.id;
      await m.save(t);
      return { t, before, view: await this.view(m, t) };
    });
    await this.audit.log(actor, 'HONOR_TEMPLATE_UPDATE', 'honor_template', id, {
      before: out.before, after: { ...summary(out.t), configChanged: dto.config !== undefined },
    });
    return out.view;
  }

  // xoa mem. TODO(CN 4.3): khi co bang san pham da phat hanh thi chan xoa neu mau dang duoc dung (409 TEMPLATE_IN_USE)
  async remove(actor: CurrentUser, id: string, reason: string): Promise<void> {
    this.assertAdmin(actor);
    const before = await this.ds.transaction(async (m) => {
      const t = await this.load(m, actor, id, true);
      t.updatedBy = actor.id;
      await m.save(t);
      await m.softRemove(t);
      return summary(t);
    });
    await this.audit.log(actor, 'HONOR_TEMPLATE_DELETE', 'honor_template', id, { before, reason });
  }

  async setBackground(actor: CurrentUser, id: string, file: UploadedImage | undefined): Promise<HonorTemplateView> {
    this.assertAdmin(actor);
    const out = await this.ds.transaction(async (m) => {
      const t = await this.load(m, actor, id, true);
      const oldId = t.backgroundFileId;
      const saved = await this.files.saveBackground(m, actor.id, file);
      t.backgroundFileId = saved.id;
      t.updatedBy = actor.id;
      await m.save(t);
      if (oldId) await this.files.remove(m, oldId);
      return { oldId, saved, view: await this.view(m, t) };
    });
    await this.audit.log(actor, 'HONOR_TEMPLATE_BACKGROUND_SET', 'honor_template', id, {
      before: { backgroundFileId: out.oldId }, after: { backgroundFileId: out.saved.id, sizeBytes: out.saved.sizeBytes, sha256: out.saved.sha256 },
    });
    return out.view;
  }

  async removeBackground(actor: CurrentUser, id: string): Promise<void> {
    this.assertAdmin(actor);
    const oldId = await this.ds.transaction(async (m) => {
      const t = await this.load(m, actor, id, true);
      const old = t.backgroundFileId;
      if (!old) return null;
      t.backgroundFileId = null;
      t.updatedBy = actor.id;
      await m.save(t);
      await this.files.remove(m, old);
      return old;
    });
    if (oldId) {
      await this.audit.log(actor, 'HONOR_TEMPLATE_BACKGROUND_REMOVE', 'honor_template', id, {
        before: { backgroundFileId: oldId }, after: { backgroundFileId: null },
      });
    }
  }

  // anh nen de xem truoc / ve; quan ly khoa chi lay duoc cua mau ACTIVE (load() da chan)
  async getBackground(actor: CurrentUser, id: string): Promise<{ mimeType: string; data: Buffer }> {
    const t = await this.load(this.ds.manager, actor, id);
    const f = t.backgroundFileId ? await this.files.findWithData(this.ds.manager, t.backgroundFileId) : null;
    if (!f) throw Err.notFound('ảnh nền');
    return { mimeType: f.mimeType, data: f.data };
  }

  private async assertNameFree(name: string, exceptId?: string): Promise<void> {
    const dup = await this.ds.getRepository(HonorTemplate).findOne({ where: { name }, select: ['id'] });
    if (dup && dup.id !== exceptId) throw Err.conflict('TEMPLATE_NAME_TAKEN', 'Đã có mẫu trùng tên này.');
  }
}
