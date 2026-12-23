// Nghiep vu Vinh danh - Tuyen duong tren 10 bang M1 honor_* (CN 2.1, 2.2, 2.3)
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { DataSource, EntityManager, In } from 'typeorm';
import { AcademicYear } from '../activities/entities/academic-year.entity';
import { NotificationsService } from '../activities/notifications.service';
import { AuditService } from '../audit/audit.service';
import { CurrentUser } from '../common/current-user';
import { Page } from '../common/dto/pagination.dto';
import { Err, isDuplicateError } from '../common/errors';
import { escapeLike } from '../common/sql';
import { UnitScopeService } from '../common/unit-scope.service';
import { Student } from '../public/entities/student.entity';
import { PublicLookupService } from '../public/public-lookup.service';
import { Unit } from '../units/entities/unit.entity';
import {
  CreateHonorApplicationDto, CreateHonorTitleDto, CriterionEntryInputDto, DecideApplicationDto,
  FacultyReviewDto, HonorApplicationQuery, ReviewCriterionDto, UpdateHonorTitleDto, UpsertCriterionEntryDto,
} from './dto/honors.dto';
import {
  HonorApplication, HonorApplicationStatus, HonorCriterion, HonorCriterionEntry,
  HonorEvidence, HonorFile, HonorProfile, HonorReviewLog, HonorTitle,
} from './entities';
import { HonorAccessService } from './honor-access.service';
import { HonorFilesService } from './honor-files.service';
import { DEFAULT_MAX_FILES_PER_CRITERION } from './honors.constants';

export interface UploadedImageInput {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

@Injectable()
export class HonorsService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly scope: UnitScopeService,
    private readonly lookup: PublicLookupService,
    private readonly audit: AuditService,
    private readonly access: HonorAccessService,
    private readonly files: HonorFilesService,
    private readonly notify: NotificationsService,
  ) {}

  // ---------- CN 2.1: Danh hieu & tieu chi (honor_titles, honor_criteria) ----------

  async listTitles(onlyOpen = false) {
    const now = new Date();
    const qb = this.ds
      .createQueryBuilder(HonorTitle, 't')
      .leftJoinAndSelect('t.academicYear', 'y')
      .orderBy('y.startDate', 'DESC')
      .addOrderBy('t.code', 'ASC');

    if (onlyOpen) {
      qb.where(
        't.lockedAt IS NULL AND y.lockedAt IS NULL AND (t.submissionOpenAt IS NULL OR t.submissionOpenAt <= :now) AND (t.submissionCloseAt IS NULL OR t.submissionCloseAt >= :now)',
        { now },
      );
    }

    const titles = await qb.getMany();
    if (titles.length === 0) return [];
    const criteria = await this.ds.getRepository(HonorCriterion).find({
      where: { titleId: In(titles.map((t) => t.id)) },
      order: { sortOrder: 'ASC', name: 'ASC' },
    });
    const byTitle = new Map<string, HonorCriterion[]>();
    for (const c of criteria) {
      const arr = byTitle.get(c.titleId) ?? [];
      arr.push(c);
      byTitle.set(c.titleId, arr);
    }
    return titles.map((t) => this.toTitleDto(t, byTitle.get(t.id) ?? []));
  }

  async getTitle(id: string) {
    const title = await this.ds.getRepository(HonorTitle).findOne({
      where: { id },
      relations: { academicYear: true },
    });
    if (!title) throw Err.notFound('danh hiệu');
    const criteria = await this.ds.getRepository(HonorCriterion).find({
      where: { titleId: id },
      order: { sortOrder: 'ASC', name: 'ASC' },
    });
    return this.toTitleDto(title, criteria);
  }

  async createTitle(actor: CurrentUser, dto: CreateHonorTitleDto) {
    if (dto.submissionOpenAt && dto.submissionCloseAt && dto.submissionCloseAt <= dto.submissionOpenAt) {
      throw Err.bad('INVALID_DATE_RANGE', 'Thời gian đóng sổ phải sau thời gian mở đăng ký.');
    }
    const year = await this.ds.getRepository(AcademicYear).findOne({ where: { id: dto.academicYearId } });
    if (!year) throw Err.notFound('năm học');
    if (year.lockedAt) throw Err.conflict('ACADEMIC_YEAR_LOCKED', 'Năm học đã khóa sổ.');

    const titleId = randomUUID();
    try {
      await this.ds.transaction(async (m) => {
        await m.insert(HonorTitle, {
          id: titleId,
          academicYearId: dto.academicYearId,
          code: dto.code.toUpperCase(),
          name: dto.name,
          description: dto.description ?? null,
          submissionOpenAt: dto.submissionOpenAt ?? null,
          submissionCloseAt: dto.submissionCloseAt ?? null,
          reviewCloseAt: dto.reviewCloseAt ?? null,
          lockedAt: null,
          lockedBy: null,
        });
        for (const [idx, c] of dto.criteria.entries()) {
          await m.insert(HonorCriterion, {
            id: randomUUID(),
            titleId,
            sortOrder: c.sortOrder ?? idx + 1,
            name: c.name,
            description: c.description ?? null,
            isRequired: c.isRequired ?? true,
            isHard: c.isHard ?? false,
            maxFiles: Math.min(c.maxFiles ?? DEFAULT_MAX_FILES_PER_CRITERION, DEFAULT_MAX_FILES_PER_CRITERION),
          });
        }
      });
    } catch (e) {
      if (isDuplicateError(e)) {
        throw Err.conflict('DUPLICATE_HONOR_CODE', 'Mã danh hiệu đã tồn tại trong năm học này.');
      }
      throw e;
    }
    await this.audit.log(actor, 'HONOR_TITLE_CREATE', 'honor_title', titleId, { after: { code: dto.code, name: dto.name } });
    return this.getTitle(titleId);
  }

  async updateTitle(actor: CurrentUser, id: string, dto: UpdateHonorTitleDto) {
    const title = await this.ds.getRepository(HonorTitle).findOne({ where: { id } });
    if (!title) throw Err.notFound('danh hiệu');
    if (title.lockedAt) throw Err.conflict('HONOR_LOCKED', 'Danh hiệu đã khóa sổ, không thể chỉnh sửa.');

    const submissionOpenAt = dto.submissionOpenAt !== undefined ? dto.submissionOpenAt : title.submissionOpenAt;
    const submissionCloseAt = dto.submissionCloseAt !== undefined ? dto.submissionCloseAt : title.submissionCloseAt;
    if (submissionOpenAt && submissionCloseAt && submissionCloseAt <= submissionOpenAt) {
      throw Err.bad('INVALID_DATE_RANGE', 'Thời gian đóng sổ phải sau thời gian mở đăng ký.');
    }

    await this.ds.getRepository(HonorTitle).update({ id }, {
      name: dto.name ?? title.name,
      description: dto.description !== undefined ? dto.description : title.description,
      submissionOpenAt,
      submissionCloseAt,
      reviewCloseAt: dto.reviewCloseAt !== undefined ? dto.reviewCloseAt : title.reviewCloseAt,
    });
    await this.audit.log(actor, 'HONOR_TITLE_UPDATE', 'honor_title', id, { after: dto });
    return this.getTitle(id);
  }

  async setTitleLock(actor: CurrentUser, id: string, lock: boolean) {
    const title = await this.ds.getRepository(HonorTitle).findOne({ where: { id } });
    if (!title) throw Err.notFound('danh hiệu');
    const now = new Date();
    await this.ds.getRepository(HonorTitle).update({ id }, {
      lockedAt: lock ? now : null,
      lockedBy: lock ? actor.id : null,
    });
    await this.audit.log(actor, lock ? 'HONOR_TITLE_LOCK' : 'HONOR_TITLE_UNLOCK', 'honor_title', id);
    return this.getTitle(id);
  }

  // ---------- CN 2.2: Dang ky ho so & nhap tieu chi ----------

  async registerApplication(
    dto: CreateHonorApplicationDto,
    opts: { actor: CurrentUser | null; now?: Date },
  ) {
    const now = opts.now ?? new Date();
    const title = await this.ds.getRepository(HonorTitle).findOne({
      where: { id: dto.titleId },
      relations: { academicYear: true },
    });
    if (!title) throw Err.notFound('danh hiệu');
    this.assertTitleEditable(title, now, !opts.actor);

    const mssv = await this.lookup.validMssv(dto.mssv);
    const existingProfile = await this.ds.getRepository(HonorProfile).findOne({ where: { mssv } });
    const student = await this.ds.getRepository(Student).findOne({ where: { mssv } });

    const resolvedName = (dto.fullName?.trim() || existingProfile?.fullName || student?.fullNameLatest || '').trim();
    const resolvedFaculty = dto.facultyUnitId || existingProfile?.facultyUnitId || student?.facultyUnitId || '';
    const resolvedClass = (dto.className?.trim() || existingProfile?.className || 'Chưa cập nhật').slice(0, 50);

    if (!resolvedName) throw Err.bad('FULL_NAME_REQUIRED', 'Cần nhập họ tên sinh viên.');
    if (!resolvedFaculty) throw Err.bad('FACULTY_REQUIRED', 'Cần chọn khoa của sinh viên.');
    await this.lookup.assertFaculty(resolvedFaculty);
    if (opts.actor) await this.scope.assertCanAccessUnit(opts.actor, resolvedFaculty);

    const titleCriteria = await this.ds.getRepository(HonorCriterion).find({ where: { titleId: title.id } });
    const criteriaMap = new Map(titleCriteria.map((c) => [c.id, c]));
    const entries = dto.criteria ?? [];
    for (const item of entries) {
      if (!criteriaMap.has(item.criterionId)) {
        throw Err.bad('INVALID_CRITERION', 'Tiêu chí không thuộc danh hiệu đã chọn.');
      }
    }

    const appId = randomUUID();
    const initialStatus: HonorApplicationStatus = opts.actor && dto.asDraft ? 'DRAFT' : 'SUBMITTED';
    let issuedCode: string | null = null;

    try {
      await this.ds.transaction(async (m) => {
        const profile = await m.findOne(HonorProfile, { where: { mssv } });
        let profileId: string;
        if (!profile) {
          profileId = randomUUID();
          await m.insert(HonorProfile, {
            id: profileId,
            mssv,
            fullName: resolvedName,
            className: resolvedClass,
            facultyUnitId: resolvedFaculty,
            portraitFileId: null,
            createdBy: opts.actor?.id ?? null,
          });
        } else {
          profileId = profile.id;
          if (dto.className?.trim() && dto.className.trim() !== profile.className) {
            await m.update(HonorProfile, { id: profileId }, { className: resolvedClass });
          }
        }

        await m.insert(HonorApplication, {
          id: appId,
          profileId,
          titleId: title.id,
          facultyUnitId: resolvedFaculty,
          className: resolvedClass,
          status: initialStatus,
          accessCodeHash: null,
          honorHighlight: null,
          decisionNote: null,
          submittedAt: initialStatus === 'SUBMITTED' ? now : null,
          reviewedBy: null,
          reviewedAt: null,
          createdBy: opts.actor?.id ?? null,
        });

        for (const item of entries) {
          await m.insert(HonorCriterionEntry, {
            id: randomUUID(),
            applicationId: appId,
            criterionId: item.criterionId,
            content: item.content,
            achievedPeriod: item.achievedPeriod,
            confirmingUnit: item.confirmingUnit,
            note: item.note ?? null,
            reviewStatus: 'PENDING',
            reviewNote: null,
            reviewedBy: null,
            reviewedAt: null,
          });
        }

        const issued = await this.access.ensureIssued(m, profileId, mssv, appId);
        issuedCode = issued.code;

        await m.insert(HonorReviewLog, {
          id: randomUUID(),
          applicationId: appId,
          criterionId: null,
          actorId: opts.actor?.id ?? null,
          fromStatus: null,
          toStatus: initialStatus,
          comment: opts.actor ? 'Cán bộ tạo hồ sơ' : 'Sinh viên nộp hồ sơ trực tuyến',
          createdAt: now,
        });

        if (initialStatus === 'SUBMITTED') {
          await this.notify.send(
            m,
            await this.notifyFacultyAndAdmins(m, resolvedFaculty),
            '',
            'HONOR_APP_SUBMITTED',
            `Hồ sơ tuyên dương mới: ${resolvedName} (${mssv}) đăng ký ${title.name}`,
            'honor_application',
            appId,
          );
        }
      });
    } catch (e) {
      if (isDuplicateError(e)) {
        throw Err.conflict('HONOR_ALREADY_APPLIED', 'Sinh viên đã đăng ký danh hiệu này rồi.');
      }
      throw e;
    }

    if (opts.actor) {
      await this.audit.log(opts.actor, 'HONOR_APPLICATION_CREATE', 'honor_application', appId, {
        after: { titleId: title.id, mssv, facultyUnitId: resolvedFaculty, status: initialStatus },
      });
    }
    const app = await this.getApplicationDetail(appId);
    return { application: app, accessCode: issuedCode };
  }

  async listApplications(actor: CurrentUser, q: HonorApplicationQuery): Promise<Page<Record<string, unknown>>> {
    const visibleUnits = await this.scope.visibleUnitIds(actor);
    const where: string[] = ['1=1'];
    const args: unknown[] = [];

    if (visibleUnits) {
      where.push(`a.faculty_unit_id IN (${visibleUnits.map(() => '?').join(',') || "''"})`);
      args.push(...visibleUnits);
    }
    if (q.titleId) {
      where.push('a.title_id = ?');
      args.push(q.titleId);
    }
    if (q.facultyUnitId) {
      where.push('a.faculty_unit_id = ?');
      args.push(q.facultyUnitId);
    }
    if (q.status) {
      where.push('a.status = ?');
      args.push(q.status);
    }
    if (q.q) {
      where.push('(p.mssv LIKE ? OR p.full_name LIKE ? OR a.class_name LIKE ?)');
      const pat = `%${escapeLike(q.q)}%`;
      args.push(pat, pat, pat);
    }

    const cond = where.join(' AND ');
    const [{ n }] = await this.ds.query(
      `SELECT COUNT(*) AS n
         FROM honor_applications a
         JOIN honor_profiles p ON p.id = a.profile_id
        WHERE ${cond}`,
      args,
    );

    const rows = await this.ds.query(
      `SELECT a.id, a.title_id AS titleId, t.code AS titleCode, t.name AS titleName,
              y.name AS academicYearName, (t.locked_at IS NOT NULL) AS isLocked,
              p.mssv, p.full_name AS fullName, a.class_name AS className,
              a.faculty_unit_id AS facultyUnitId, u.name AS facultyName,
              a.status, a.submitted_at AS submittedAt, a.reviewed_at AS reviewedAt,
              a.honor_highlight AS honorHighlight, a.created_at AS createdAt
         FROM honor_applications a
         JOIN honor_profiles p ON p.id = a.profile_id
         JOIN honor_titles t ON t.id = a.title_id
         LEFT JOIN academic_years y ON y.id = t.academic_year_id
         JOIN units u ON u.id = a.faculty_unit_id
        WHERE ${cond}
        ORDER BY COALESCE(a.submitted_at, a.created_at) DESC
        LIMIT ? OFFSET ?`,
      [...args, q.limit, (q.page - 1) * q.limit],
    );

    return {
      items: rows.map((r: any) => ({ ...r, isLocked: Boolean(Number(r.isLocked)) })),
      total: Number(n),
      page: q.page,
      limit: q.limit,
    };
  }

  async getApplicationForAdmin(actor: CurrentUser, id: string) {
    const app = await this.ds.getRepository(HonorApplication).findOne({
      where: { id },
      relations: { profile: true },
    });
    if (!app || !app.profile) throw Err.notFound('hồ sơ tuyên dương');
    await this.scope.assertCanAccessUnit(actor, app.facultyUnitId);

    const detail = await this.getApplicationDetail(id);
    const [studentReference, hasAccessCode] = await Promise.all([
      this.loadStudentReference(app.profile.mssv),
      this.access.hasCode(app.profile.mssv),
    ]);
    return {
      ...detail,
      hasAccessCode,
      accessCodeLockedUntil: await this.access.lockedUntilFor(app.profile.mssv),
      studentReference,
    };
  }

  async getApplicationDetail(id: string) {
    const app = await this.ds.getRepository(HonorApplication).findOne({
      where: { id },
      relations: {
        profile: true,
        title: { academicYear: true },
        faculty: true,
      },
    });
    if (!app || !app.title || !app.profile) throw Err.notFound('hồ sơ tuyên dương');
    return this.buildApplicationDto(app);
  }

  async listApplicationsByMssv(mssv: string) {
    const clean = mssv.trim().toUpperCase();
    const profile = await this.ds.getRepository(HonorProfile).findOne({ where: { mssv: clean } });
    if (!profile) return [];

    const apps = await this.ds.getRepository(HonorApplication).find({
      where: { profileId: profile.id },
      relations: {
        profile: true,
        title: { academicYear: true },
        faculty: true,
      },
      order: { createdAt: 'DESC' },
    });
    return Promise.all(apps.map((a) => this.buildApplicationDto(a)));
  }

  private async buildApplicationDto(app: HonorApplication) {
    const [criteria, entries, logs] = await Promise.all([
      this.ds.getRepository(HonorCriterion).find({
        where: { titleId: app.titleId },
        order: { sortOrder: 'ASC', name: 'ASC' },
      }),
      this.ds.getRepository(HonorCriterionEntry).find({ where: { applicationId: app.id } }),
      this.ds.getRepository(HonorReviewLog).find({
        where: { applicationId: app.id },
        order: { createdAt: 'ASC' },
      }),
    ]);

    const entryIds = entries.map((e) => e.id);
    const evidences =
      entryIds.length > 0
        ? await this.ds.getRepository(HonorEvidence).find({
            where: { entryId: In(entryIds) },
            relations: { file: true },
            order: { sortOrder: 'ASC', createdAt: 'ASC' },
          })
        : [];

    const actorIds = [...new Set(logs.map((l) => l.actorId).filter((x): x is string => Boolean(x)))];
    const actorNames = new Map<string, string>();
    if (actorIds.length > 0) {
      const rows = await this.ds.query(
        `SELECT id, full_name AS fullName FROM admin_users WHERE id IN (${actorIds.map(() => '?').join(',')})`,
        actorIds,
      );
      for (const r of rows) actorNames.set(r.id, r.fullName);
    }

    const evidencesByEntry = new Map<string, HonorEvidence[]>();
    for (const ev of evidences) {
      const arr = evidencesByEntry.get(ev.entryId) ?? [];
      arr.push(ev);
      evidencesByEntry.set(ev.entryId, arr);
    }
    const entriesByCrit = new Map(entries.map((e) => [e.criterionId, e]));
    const facultyLog = [...logs].reverse().find((l) => l.toStatus === 'FACULTY_REVIEWED');

    return {
      id: app.id,
      titleId: app.titleId,
      titleCode: app.title!.code,
      titleName: app.title!.name,
      academicYearName: app.title!.academicYear?.name ?? null,
      isLocked: Boolean(app.title!.lockedAt),
      submissionCloseAt: app.title!.submissionCloseAt,
      reviewCloseAt: app.title!.reviewCloseAt,
      profileId: app.profileId,
      mssv: app.profile!.mssv,
      fullName: app.profile!.fullName,
      className: app.className,
      facultyUnitId: app.facultyUnitId,
      facultyName: app.faculty?.name ?? null,
      status: app.status,
      submittedAt: app.submittedAt,
      facultyReviewedAt: facultyLog?.createdAt ?? null,
      facultyNote: facultyLog?.comment ?? null,
      reviewedAt: app.reviewedAt,
      decisionNote: app.decisionNote,
      honorHighlight: app.honorHighlight,
      criteria: criteria.map((c) => {
        const entry = entriesByCrit.get(c.id);
        const evList = entry ? (evidencesByEntry.get(entry.id) ?? []) : [];
        return {
          criterionId: c.id,
          sortOrder: Number(c.sortOrder),
          name: c.name,
          description: c.description,
          isRequired: Boolean(c.isRequired),
          isHard: Boolean(c.isHard),
          maxFiles: Number(c.maxFiles),
          entry: entry
            ? {
                id: entry.id,
                content: entry.content ?? '',
                achievedPeriod: entry.achievedPeriod ?? '',
                confirmingUnit: entry.confirmingUnit ?? '',
                note: entry.note,
                reviewStatus: entry.reviewStatus,
                reviewNote: entry.reviewNote,
                reviewedAt: entry.reviewedAt,
                evidences: evList.map((ev) => ({
                  id: ev.id,
                  fileId: ev.fileId,
                  originalName: ev.caption || ev.file?.logicalPath?.split('/').pop() || 'minh-chung',
                  mimeType: ev.file?.mimeType ?? 'image/jpeg',
                  sizeBytes: Number(ev.file?.sizeBytes ?? 0),
                  logicalPath: ev.file?.logicalPath ?? '',
                  uploadedBy: ev.file?.uploadedBy ?? null,
                  createdAt: ev.createdAt,
                })),
              }
            : null,
        };
      }),
      logs: logs.map((l) => ({
        id: l.id,
        criterionId: l.criterionId,
        actorId: l.actorId,
        actorType: l.actorId
          ? ('ADMIN' as const)
          : l.comment?.startsWith('Tự động xóa')
            ? ('SYSTEM' as const)
            : ('STUDENT' as const),
        actorName: l.actorId ? (actorNames.get(l.actorId) ?? null) : null,
        fromStatus: l.fromStatus,
        toStatus: l.toStatus,
        comment: l.comment,
        createdAt: l.createdAt,
      })),
    };
  }

  async upsertCriterionEntry(
    applicationId: string,
    criterionId: string,
    dto: UpsertCriterionEntryDto,
    opts: { actor: CurrentUser | null; mssvScope?: string; now?: Date },
  ) {
    const now = opts.now ?? new Date();
    const { app, profile, title } = await this.loadAppAndCriterion(applicationId, criterionId, opts);
    this.assertTitleEditable(title, now, !opts.actor);

    const existing = await this.ds.getRepository(HonorCriterionEntry).findOne({
      where: { applicationId, criterionId },
    });
    if (!opts.actor && existing && existing.reviewStatus !== 'PENDING' && existing.reviewStatus !== 'NEEDS_INFO') {
      throw Err.conflict('CRITERION_NOT_EDITABLE', 'Tiêu chí đã được chấm dứt điểm, không thể tự chỉnh sửa.');
    }

    let entryId = existing?.id;
    const isSupplement = !opts.actor && (existing?.reviewStatus === 'NEEDS_INFO' || app.status === 'NEEDS_INFO');
    await this.ds.transaction(async (m) => {
      if (existing) {
        const patch: Partial<HonorCriterionEntry> = {
          content: dto.content,
          achievedPeriod: dto.achievedPeriod,
          confirmingUnit: dto.confirmingUnit,
          note: dto.note ?? null,
        };
        if (!opts.actor) {
          patch.reviewStatus = 'PENDING';
          patch.reviewNote = null;
          patch.reviewedBy = null;
          patch.reviewedAt = null;
        }
        await m.update(HonorCriterionEntry, { id: existing.id }, patch);
      } else {
        entryId = randomUUID();
        await m.insert(HonorCriterionEntry, {
          id: entryId,
          applicationId,
          criterionId,
          content: dto.content,
          achievedPeriod: dto.achievedPeriod,
          confirmingUnit: dto.confirmingUnit,
          note: dto.note ?? null,
          reviewStatus: 'PENDING',
          reviewNote: null,
          reviewedBy: null,
          reviewedAt: null,
        });
      }

      if (isSupplement) {
        await this.notifySupplementSubmitted(
          m,
          app,
          `Sinh viên ${profile.mssv} đã bổ sung thông tin hồ sơ ${title.name}`,
          now,
        );
      }

      await m.insert(HonorReviewLog, {
        id: randomUUID(),
        applicationId,
        criterionId,
        actorId: opts.actor?.id ?? null,
        fromStatus: existing?.reviewStatus ?? null,
        toStatus: 'PENDING',
        comment: existing ? 'Cập nhật / bổ sung nội dung tiêu chí' : 'Khai báo tiêu chí',
        createdAt: now,
      });
    });

    if (opts.actor) {
      await this.audit.log(opts.actor, 'HONOR_CRITERION_UPSERT', 'honor_criterion_entry', entryId ?? null, {
        after: { applicationId, criterionId, achievedPeriod: dto.achievedPeriod },
      });
    }
    return this.getApplicationDetail(applicationId);
  }

  // ---------- Upload / Replace / Delete / View anh minh chung ----------

  async uploadEvidence(
    applicationId: string,
    criterionId: string,
    file: UploadedImageInput,
    opts: { actor: CurrentUser | null; mssvScope?: string; now?: Date; fallbackEntry?: CriterionEntryInputDto },
  ) {
    const now = opts.now ?? new Date();
    const { app, profile, title, criterion } = await this.loadAppAndCriterion(applicationId, criterionId, opts);
    this.assertTitleEditable(title, now, !opts.actor);

    let entry = await this.ds.getRepository(HonorCriterionEntry).findOne({
      where: { applicationId, criterionId },
    });
    let createdFallback = false;
    if (!entry) {
      if (!opts.fallbackEntry) {
        throw Err.bad('CRITERION_ENTRY_REQUIRED', 'Cần nhập thông tin đáp ứng tiêu chí trước khi tải ảnh minh chứng.');
      }
      createdFallback = true;
      await this.upsertCriterionEntry(applicationId, criterionId, opts.fallbackEntry, opts);
      entry = await this.ds.getRepository(HonorCriterionEntry).findOneOrFail({
        where: { applicationId, criterionId },
      });
    }
    if (!opts.actor && entry.reviewStatus !== 'PENDING' && entry.reviewStatus !== 'NEEDS_INFO') {
      throw Err.conflict('CRITERION_NOT_EDITABLE', 'Tiêu chí này hiện không ở trạng thái cho phép tải bổ sung ảnh.');
    }

    const limit = Math.min(criterion.maxFiles || DEFAULT_MAX_FILES_PER_CRITERION, DEFAULT_MAX_FILES_PER_CRITERION);
    const count = await this.ds.getRepository(HonorEvidence).count({ where: { entryId: entry.id } });
    if (count >= limit) {
      throw Err.bad('MAX_FILES_REACHED', `Mỗi tiêu chí chỉ được tải tối đa ${limit} ảnh minh chứng.`);
    }

    const detected = await this.files.validateImage(file.buffer, file.mimetype, file.originalname);
    const evidenceId = randomUUID();
    let storedMeta!: Awaited<ReturnType<HonorFilesService['saveToDb']>>;

    await this.ds.transaction(async (m) => {
      storedMeta = await this.files.saveToDb(m, {
        mssv: profile.mssv,
        academicYear: title.academicYear?.name ?? 'year',
        titleCode: title.code,
        criterionKey: `tc-${criterion.sortOrder}`,
        originalName: file.originalname,
        buffer: file.buffer,
        uploadedBy: opts.actor?.id ?? null,
        detected,
      });

      await m.insert(HonorEvidence, {
        id: evidenceId,
        entryId: entry!.id,
        fileId: storedMeta.id,
        caption: storedMeta.originalName,
        sortOrder: count + 1,
      });

      const wasEntryNeedsInfo = entry!.reviewStatus === 'NEEDS_INFO';
      const isSupplement = !opts.actor && (wasEntryNeedsInfo || (!createdFallback && app.status === 'NEEDS_INFO'));
      if (isSupplement) {
        if (wasEntryNeedsInfo) {
          await m.update(HonorCriterionEntry, { id: entry!.id }, { reviewStatus: 'PENDING' });
        }
        await this.notifySupplementSubmitted(
          m,
          app,
          `Sinh viên ${profile.mssv} đã tải bổ sung ảnh minh chứng cho ${title.name}`,
          now,
        );
      }

      await m.insert(HonorReviewLog, {
        id: randomUUID(),
        applicationId,
        criterionId,
        actorId: opts.actor?.id ?? null,
        fromStatus: entry!.reviewStatus,
        toStatus: !opts.actor && wasEntryNeedsInfo ? 'PENDING' : entry!.reviewStatus,
        comment: `Tải ảnh minh chứng: ${storedMeta.originalName}`,
        createdAt: now,
      });
    });

    if (opts.actor) {
      await this.audit.log(opts.actor, 'HONOR_EVIDENCE_UPLOAD', 'honor_evidence', evidenceId, {
        after: { applicationId, criterionId, fileId: storedMeta.id, sizeBytes: storedMeta.sizeBytes, logicalPath: storedMeta.logicalPath },
      });
    }

    return {
      id: evidenceId,
      fileId: storedMeta.id,
      originalName: storedMeta.originalName,
      mimeType: storedMeta.mimeType,
      sizeBytes: storedMeta.sizeBytes,
      logicalPath: storedMeta.logicalPath,
    };
  }

  async replaceEvidence(
    evidenceId: string,
    file: UploadedImageInput,
    opts: { actor: CurrentUser | null; mssvScope?: string; now?: Date },
  ) {
    const now = opts.now ?? new Date();
    const ctx = await this.loadEvidenceWithScope(evidenceId, opts);
    this.assertTitleEditable(ctx.title, now, !opts.actor);
    if (!opts.actor && ctx.entry.reviewStatus !== 'PENDING' && ctx.entry.reviewStatus !== 'NEEDS_INFO') {
      throw Err.conflict('CRITERION_NOT_EDITABLE', 'Tiêu chí này hiện không cho phép thay thế ảnh.');
    }

    const detected = await this.files.validateImage(file.buffer, file.mimetype, file.originalname);
    const oldFileId = ctx.evidence.fileId;
    let storedMeta!: Awaited<ReturnType<HonorFilesService['saveToDb']>>;

    await this.ds.transaction(async (m) => {
      storedMeta = await this.files.saveToDb(m, {
        mssv: ctx.profile.mssv,
        academicYear: ctx.title.academicYear?.name ?? 'year',
        titleCode: ctx.title.code,
        criterionKey: `tc-${ctx.criterion.sortOrder}`,
        originalName: file.originalname,
        buffer: file.buffer,
        uploadedBy: opts.actor?.id ?? null,
        detected,
      });

      await m.update(HonorEvidence, { id: evidenceId }, {
        fileId: storedMeta.id,
        caption: storedMeta.originalName,
      });

      const wasNeedsInfo = ctx.entry.reviewStatus === 'NEEDS_INFO';
      const nextCriterionStatus = !opts.actor && wasNeedsInfo ? 'PENDING' : ctx.entry.reviewStatus;
      if (!opts.actor && (wasNeedsInfo || ctx.app.status === 'NEEDS_INFO')) {
        if (wasNeedsInfo) {
          await m.update(HonorCriterionEntry, { id: ctx.entry.id }, { reviewStatus: 'PENDING' });
        }
        await this.notifySupplementSubmitted(
          m,
          ctx.app,
          `Sinh viên ${ctx.profile.mssv} đã thay thế ảnh minh chứng bổ sung cho ${ctx.title.name}`,
          now,
        );
      }

      await m.insert(HonorReviewLog, {
        id: randomUUID(),
        applicationId: ctx.app.id,
        criterionId: ctx.criterion.id,
        actorId: opts.actor?.id ?? null,
        fromStatus: ctx.entry.reviewStatus,
        toStatus: nextCriterionStatus,
        comment: `Thay thế ảnh minh chứng: ${storedMeta.originalName}`,
        createdAt: now,
      });

      const refsLeft = await m.count(HonorEvidence, { where: { fileId: oldFileId } });
      if (refsLeft === 0) {
        await m.delete(HonorFile, { id: oldFileId });
      }
    });

    if (opts.actor) {
      await this.audit.log(opts.actor, 'HONOR_EVIDENCE_REPLACE', 'honor_evidence', evidenceId, {
        before: { fileId: oldFileId },
        after: { fileId: storedMeta.id, logicalPath: storedMeta.logicalPath },
      });
    }

    return {
      id: evidenceId,
      fileId: storedMeta.id,
      originalName: storedMeta.originalName,
      mimeType: storedMeta.mimeType,
      sizeBytes: storedMeta.sizeBytes,
      logicalPath: storedMeta.logicalPath,
    };
  }

  async deleteEvidence(
    evidenceId: string,
    opts: { actor: CurrentUser | null; mssvScope?: string; now?: Date },
  ) {
    const now = opts.now ?? new Date();
    const ctx = await this.loadEvidenceWithScope(evidenceId, opts);
    this.assertTitleEditable(ctx.title, now, !opts.actor);
    if (!opts.actor && ctx.entry.reviewStatus !== 'PENDING' && ctx.entry.reviewStatus !== 'NEEDS_INFO') {
      throw Err.conflict('CRITERION_NOT_EDITABLE', 'Tiêu chí này hiện không cho phép xóa ảnh.');
    }

    await this.ds.transaction(async (m) => {
      await m.delete(HonorEvidence, { id: evidenceId });
      await m.insert(HonorReviewLog, {
        id: randomUUID(),
        applicationId: ctx.app.id,
        criterionId: ctx.criterion.id,
        actorId: opts.actor?.id ?? null,
        fromStatus: ctx.entry.reviewStatus,
        toStatus: ctx.entry.reviewStatus,
        comment: `Xóa ảnh minh chứng: ${ctx.evidence.caption || ctx.file.logicalPath?.split('/').pop() || 'minh-chung'}`,
        createdAt: now,
      });
      const refsLeft = await m.count(HonorEvidence, { where: { fileId: ctx.evidence.fileId } });
      if (refsLeft === 0) {
        await m.delete(HonorFile, { id: ctx.evidence.fileId });
      }
    });

    if (opts.actor) {
      await this.audit.log(opts.actor, 'HONOR_EVIDENCE_DELETE', 'honor_evidence', evidenceId, {
        before: { fileId: ctx.evidence.fileId, logicalPath: ctx.file.logicalPath },
      });
    }
  }

  async readEvidence(evidenceId: string, opts: { actor: CurrentUser | null; mssvScope?: string }) {
    const ctx = await this.loadEvidenceWithScope(evidenceId, opts);
    const fileWithData = await this.ds
      .createQueryBuilder(HonorFile, 'f')
      .addSelect('f.data')
      .where('f.id = :id', { id: ctx.file.id })
      .getOne();
    if (!fileWithData || !fileWithData.data) throw Err.notFound('tệp minh chứng');
    return { evidence: ctx.evidence, file: fileWithData, buffer: fileWithData.data };
  }

  async listCriterionEvidence(
    applicationId: string,
    criterionId: string,
    opts: { actor: CurrentUser | null; mssvScope?: string },
  ) {
    await this.loadAppAndCriterion(applicationId, criterionId, opts);
    const entry = await this.ds.getRepository(HonorCriterionEntry).findOne({
      where: { applicationId, criterionId },
    });
    if (!entry) return [];
    const evidences = await this.ds.getRepository(HonorEvidence).find({
      where: { entryId: entry.id },
      relations: { file: true },
      order: { sortOrder: 'ASC', createdAt: 'ASC' },
    });
    return evidences.map((ev) => ({
      id: ev.id,
      fileId: ev.fileId,
      originalName: ev.caption || 'minh-chung',
      mimeType: ev.file?.mimeType ?? 'image/jpeg',
      sizeBytes: Number(ev.file?.sizeBytes ?? 0),
      logicalPath: ev.file?.logicalPath ?? '',
      createdAt: ev.createdAt,
    }));
  }

  // ---------- CN 2.3: Xet duyet tung tieu chi & ket luan ho so (6 trang thai M1) ----------

  async reviewCriterion(
    actor: CurrentUser,
    applicationId: string,
    criterionId: string,
    dto: ReviewCriterionDto,
  ) {
    const now = new Date();
    const { app, profile, title, criterion } = await this.loadAppAndCriterion(applicationId, criterionId, { actor });
    if (title.lockedAt) throw Err.conflict('HONOR_LOCKED', 'Danh hiệu đã khóa sổ, không thể xét duyệt.');

    const entry = await this.ds.getRepository(HonorCriterionEntry).findOne({
      where: { applicationId, criterionId },
    });
    if (!entry) throw Err.notFound('nội dung tiêu chí trong hồ sơ');

    await this.ds.transaction(async (m) => {
      await m.update(HonorCriterionEntry, { id: entry.id }, {
        reviewStatus: dto.status,
        reviewNote: dto.reviewNote ?? null,
        reviewedBy: actor.id,
        reviewedAt: now,
      });

      const entries = await m.find(HonorCriterionEntry, { where: { applicationId } });
      const hasNeedsInfo = entries.some((e) => (e.id === entry.id ? dto.status : e.reviewStatus) === 'NEEDS_INFO');
      if (hasNeedsInfo) {
        await m.update(HonorApplication, { id: applicationId }, { status: 'NEEDS_INFO' });
      } else if (app.status === 'NEEDS_INFO' || app.status === 'DRAFT') {
        await m.update(HonorApplication, { id: applicationId }, { status: 'SUBMITTED', submittedAt: app.submittedAt ?? now });
      }

      await m.insert(HonorReviewLog, {
        id: randomUUID(),
        applicationId,
        criterionId: criterion.id,
        actorId: actor.id,
        fromStatus: entry.reviewStatus,
        toStatus: dto.status,
        comment: dto.reviewNote ?? `Chấm tiêu chí "${criterion.name}"`,
        createdAt: now,
      });

      const recipients =
        dto.status === 'NEEDS_INFO'
          ? await this.notifyFacultyAndAdmins(m, app.facultyUnitId)
          : actor.role === 'FACULTY_MANAGER'
            ? await this.notify.admins(m)
            : await this.notify.unitManagers(m, app.facultyUnitId);
      const statusLabel = dto.status === 'PASSED' ? 'ĐẠT' : dto.status === 'FAILED' ? 'CHƯA ĐẠT' : 'BỔ SUNG THÔNG TIN';
      await this.notify.send(
        m,
        recipients,
        dto.status === 'NEEDS_INFO' ? '' : actor.id,
        dto.status === 'NEEDS_INFO' ? 'HONOR_NEED_SUPPLEMENT' : 'HONOR_CRITERION_REVIEWED',
        `Tiêu chí "${criterion.name}" của SV ${profile.mssv} được chấm ${statusLabel}`,
        'honor_application',
        applicationId,
      );
    });

    await this.audit.log(actor, 'HONOR_CRITERION_REVIEW', 'honor_criterion_entry', entry.id, {
      before: { reviewStatus: entry.reviewStatus },
      after: { reviewStatus: dto.status, reviewNote: dto.reviewNote ?? null },
    });
    return this.getApplicationForAdmin(actor, applicationId);
  }

  async facultyReview(actor: CurrentUser, applicationId: string, dto: FacultyReviewDto) {
    const now = new Date();
    const app = await this.ds.getRepository(HonorApplication).findOne({
      where: { id: applicationId },
      relations: { profile: true, title: true },
    });
    if (!app || !app.title || !app.profile) throw Err.notFound('hồ sơ tuyên dương');
    await this.scope.assertCanAccessUnit(actor, app.facultyUnitId);
    if (app.title.lockedAt) throw Err.conflict('HONOR_LOCKED', 'Danh hiệu đã khóa sổ, không thể rà soát.');

    const nextStatus: HonorApplicationStatus = dto.result === 'NEEDS_INFO' ? 'NEEDS_INFO' : 'FACULTY_REVIEWED';
    const label =
      dto.result === 'RECOMMEND_APPROVE'
        ? 'Đề xuất Đạt'
        : dto.result === 'RECOMMEND_REJECT'
          ? 'Đề xuất Chưa đạt'
          : 'Yêu cầu bổ sung thông tin';
    const commentText = dto.note ? `${label}: ${dto.note}` : label;

    await this.ds.transaction(async (m) => {
      await m.update(HonorApplication, { id: applicationId }, {
        status: nextStatus,
        reviewedAt: now,
        reviewedBy: actor.id,
        ...(dto.result === 'NEEDS_INFO' && dto.note ? { decisionNote: dto.note } : {}),
      });
      await m.insert(HonorReviewLog, {
        id: randomUUID(),
        applicationId,
        criterionId: null,
        actorId: actor.id,
        fromStatus: app.status,
        toStatus: nextStatus,
        comment: commentText.slice(0, 1000),
        createdAt: now,
      });
      const isNeedsInfo = dto.result === 'NEEDS_INFO';
      await this.notify.send(
        m,
        isNeedsInfo ? await this.notifyFacultyAndAdmins(m, app.facultyUnitId) : await this.notify.admins(m),
        isNeedsInfo ? '' : actor.id,
        isNeedsInfo ? 'HONOR_NEED_SUPPLEMENT' : 'HONOR_FACULTY_REVIEWED',
        `Khoa đã rà soát hồ sơ SV ${app.profile!.mssv} (${app.title!.name}): ${label}`,
        'honor_application',
        applicationId,
      );
    });

    await this.audit.log(actor, 'HONOR_FACULTY_REVIEW', 'honor_application', applicationId, {
      before: { status: app.status },
      after: { result: dto.result, status: nextStatus, note: dto.note ?? null },
    });
    return this.getApplicationForAdmin(actor, applicationId);
  }

  async updateHighlight(actor: CurrentUser, applicationId: string, honorHighlight: string | null) {
    const now = new Date();
    const app = await this.ds.getRepository(HonorApplication).findOne({
      where: { id: applicationId },
      relations: { title: true },
    });
    if (!app || !app.title) throw Err.notFound('hồ sơ tuyên dương');
    if (app.title.lockedAt) throw Err.conflict('HONOR_LOCKED', 'Danh hiệu đã khóa sổ, không thể sửa nội dung vinh danh.');

    await this.ds.transaction(async (m) => {
      await m.update(HonorApplication, { id: applicationId }, { honorHighlight });
      await m.insert(HonorReviewLog, {
        id: randomUUID(),
        applicationId,
        criterionId: null,
        actorId: actor.id,
        fromStatus: app.status,
        toStatus: app.status,
        comment: honorHighlight ? `Cập nhật nội dung vinh danh: ${honorHighlight}`.slice(0, 1000) : 'Xóa nội dung vinh danh',
        createdAt: now,
      });
    });

    await this.audit.log(actor, 'HONOR_HIGHLIGHT_UPDATE', 'honor_application', applicationId, {
      before: { honorHighlight: app.honorHighlight },
      after: { honorHighlight },
    });
    return this.getApplicationForAdmin(actor, applicationId);
  }

  async decideApplication(actor: CurrentUser, applicationId: string, dto: DecideApplicationDto) {
    const now = new Date();
    const app = await this.ds.getRepository(HonorApplication).findOne({
      where: { id: applicationId },
      relations: { profile: true, title: true },
    });
    if (!app || !app.title || !app.profile) throw Err.notFound('hồ sơ tuyên dương');
    if (app.title.lockedAt) throw Err.conflict('HONOR_LOCKED', 'Danh hiệu đã khóa sổ, không thể thay đổi quyết định.');

    if (dto.decision === 'APPROVED') {
      const [criteria, entries] = await Promise.all([
        this.ds.getRepository(HonorCriterion).find({ where: { titleId: app.titleId } }),
        this.ds.getRepository(HonorCriterionEntry).find({ where: { applicationId } }),
      ]);
      const entriesByCrit = new Map(entries.map((e) => [e.criterionId, e]));
      const failedHard = criteria.filter((c) => {
        if (!c.isHard) return false;
        const entry = entriesByCrit.get(c.id);
        return !entry || entry.reviewStatus !== 'PASSED';
      });
      if (failedHard.length > 0) {
        const names = failedHard.map((c) => c.name).join(', ');
        throw Err.conflict(
          'REQUIRED_CRITERIA_NOT_PASSED',
          `Chưa đạt đủ điều kiện tiêu chí cứng: ${names}.`,
        );
      }
    }

    const nextHighlight = dto.honorHighlight !== undefined ? dto.honorHighlight : app.honorHighlight;

    await this.ds.transaction(async (m) => {
      await m.update(HonorApplication, { id: applicationId }, {
        status: dto.decision,
        reviewedAt: now,
        reviewedBy: actor.id,
        decisionNote: dto.note ?? null,
        honorHighlight: nextHighlight,
      });
      await m.insert(HonorReviewLog, {
        id: randomUUID(),
        applicationId,
        criterionId: null,
        actorId: actor.id,
        fromStatus: app.status,
        toStatus: dto.decision,
        comment: dto.note ?? null,
        createdAt: now,
      });
      const label = dto.decision === 'APPROVED' ? 'ĐẠT' : dto.decision === 'REJECTED' ? 'CHƯA ĐẠT' : 'BỔ SUNG THÔNG TIN';
      await this.notify.send(
        m,
        await this.notifyFacultyAndAdmins(m, app.facultyUnitId),
        '',
        dto.decision === 'NEEDS_INFO' ? 'HONOR_NEED_SUPPLEMENT' : 'HONOR_DECIDED',
        `Đoàn trường kết luận hồ sơ SV ${app.profile!.mssv} (${app.title!.name}): ${label}`,
        'honor_application',
        applicationId,
      );
    });

    await this.audit.log(actor, 'HONOR_APPLICATION_DECIDE', 'honor_application', applicationId, {
      before: { status: app.status, honorHighlight: app.honorHighlight },
      after: { status: dto.decision, note: dto.note ?? null, honorHighlight: nextHighlight },
    });
    return this.getApplicationForAdmin(actor, applicationId);
  }

  async reissueAccessCode(actor: CurrentUser, rawMssv: string, reason: string) {
    const mssv = await this.lookup.validMssv(rawMssv);
    const hasApp = await this.ds.query(
      `SELECT 1 FROM honor_applications a JOIN honor_profiles p ON p.id = a.profile_id WHERE p.mssv = ? LIMIT 1`,
      [mssv],
    );
    if (!hasApp.length) throw Err.notFound('hồ sơ tuyên dương của sinh viên');

    let code = '';
    await this.ds.transaction(async (m) => {
      code = await this.access.reissue(m, mssv);
    });
    await this.audit.log(actor, 'HONOR_ACCESS_CODE_REISSUE', 'honor_profile', mssv, { reason });
    return { mssv, accessCode: code };
  }

  // ---------- Helpers ----------

  private async notifyFacultyAndAdmins(m: EntityManager, facultyUnitId: string): Promise<string[]> {
    return [
      ...(await this.notify.unitManagers(m, facultyUnitId)),
      ...(await this.notify.admins(m)),
    ];
  }

  private async notifySupplementSubmitted(
    m: EntityManager,
    app: HonorApplication,
    message: string,
    now: Date,
  ): Promise<void> {
    if (app.status === 'NEEDS_INFO') {
      const stillNeed = await m.count(HonorCriterionEntry, {
        where: { applicationId: app.id, reviewStatus: 'NEEDS_INFO' },
      });
      if (stillNeed === 0) {
        await m.update(HonorApplication, { id: app.id }, { status: 'SUBMITTED', submittedAt: app.submittedAt ?? now });
      }
    }
    await this.notify.send(
      m,
      await this.notifyFacultyAndAdmins(m, app.facultyUnitId),
      '',
      'HONOR_SUPPLEMENT_SUBMITTED',
      message,
      'honor_application',
      app.id,
    );
  }

  private assertTitleEditable(title: HonorTitle, now: Date, checkWindow: boolean) {
    if (title.lockedAt) {
      throw Err.conflict('HONOR_LOCKED', 'Danh hiệu đã khóa sổ, không thể đăng ký hoặc chỉnh sửa.');
    }
    if (checkWindow) {
      if (title.submissionOpenAt && now < title.submissionOpenAt) {
        throw Err.conflict('HONOR_NOT_OPEN', 'Danh hiệu chưa mở thời gian tiếp nhận hồ sơ.');
      }
      if (title.submissionCloseAt && now > title.submissionCloseAt) {
        throw Err.conflict('HONOR_CLOSED', 'Danh hiệu đã hết hạn tiếp nhận hồ sơ.');
      }
    }
  }

  private async loadAppAndCriterion(
    applicationId: string,
    criterionId: string,
    opts: { actor: CurrentUser | null; mssvScope?: string },
  ) {
    const app = await this.ds.getRepository(HonorApplication).findOne({
      where: { id: applicationId },
      relations: { profile: true, title: { academicYear: true } },
    });
    if (!app || !app.title || !app.profile) throw Err.notFound('hồ sơ tuyên dương');
    if (opts.mssvScope && app.profile.mssv !== opts.mssvScope) throw Err.notFound('hồ sơ tuyên dương');
    if (opts.actor) await this.scope.assertCanAccessUnit(opts.actor, app.facultyUnitId);

    const criterion = await this.ds.getRepository(HonorCriterion).findOne({
      where: { id: criterionId, titleId: app.titleId },
    });
    if (!criterion) throw Err.notFound('tiêu chí danh hiệu');
    return { app, profile: app.profile, title: app.title, criterion };
  }

  private async loadEvidenceWithScope(
    evidenceId: string,
    opts: { actor: CurrentUser | null; mssvScope?: string },
  ) {
    const evidence = await this.ds.getRepository(HonorEvidence).findOne({
      where: { id: evidenceId },
      relations: { file: true },
    });
    if (!evidence || !evidence.file) throw Err.notFound('tệp minh chứng');

    const entry = await this.ds.getRepository(HonorCriterionEntry).findOne({
      where: { id: evidence.entryId },
    });
    if (!entry) throw Err.notFound('tệp minh chứng');

    const app = await this.ds.getRepository(HonorApplication).findOne({
      where: { id: entry.applicationId },
      relations: { profile: true, title: { academicYear: true } },
    });
    if (!app || !app.title || !app.profile) throw Err.notFound('hồ sơ tuyên dương');
    if (opts.mssvScope && app.profile.mssv !== opts.mssvScope) throw Err.notFound('tệp minh chứng');
    if (opts.actor) await this.scope.assertCanAccessUnit(opts.actor, app.facultyUnitId);

    const criterion = await this.ds.getRepository(HonorCriterion).findOneOrFail({ where: { id: entry.criterionId } });
    return { evidence, file: evidence.file, entry, app, profile: app.profile, title: app.title, criterion };
  }

  toTitleDto(t: HonorTitle, criteria: HonorCriterion[]) {
    const sorted = [...criteria].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
    return {
      id: t.id,
      academicYearId: t.academicYearId,
      academicYearName: t.academicYear?.name ?? null,
      code: t.code,
      name: t.name,
      description: t.description,
      submissionOpenAt: t.submissionOpenAt,
      submissionCloseAt: t.submissionCloseAt,
      reviewCloseAt: t.reviewCloseAt,
      isLocked: Boolean(t.lockedAt),
      lockedAt: t.lockedAt,
      criteria: sorted.map((c) => ({
        id: c.id,
        sortOrder: Number(c.sortOrder),
        name: c.name,
        description: c.description,
        isRequired: Boolean(c.isRequired),
        isHard: Boolean(c.isHard),
        maxFiles: Number(c.maxFiles),
      })),
    };
  }

  private async loadStudentReference(mssv: string) {
    const student = await this.ds.getRepository(Student).findOne({ where: { mssv } });
    const [summary] = await this.ds.query(
      `SELECT COUNT(*) AS attendanceCount, COALESCE(SUM(a.drl_awarded), 0) AS totalDrl
         FROM attendances a
        WHERE a.voided_at IS NULL AND a.review_status = 'APPROVED'
          AND (a.mssv = ? OR a.mssv IN (SELECT m.mssv FROM students m WHERE m.merged_into = ?))`,
      [mssv, mssv],
    );
    const flagRows = await this.ds.query(
      `SELECT f.code AS code, COUNT(*) AS count
         FROM attendance_flags f
         JOIN attendances a ON a.id = f.attendance_id
        WHERE a.voided_at IS NULL
          AND (a.mssv = ? OR a.mssv IN (SELECT m.mssv FROM students m WHERE m.merged_into = ?))
        GROUP BY f.code
        ORDER BY count DESC, f.code ASC`,
      [mssv, mssv],
    );
    const flags = flagRows.map((r: any) => ({ code: String(r.code), count: Number(r.count) }));
    return {
      foundInAttendance: Boolean(student),
      profileLocked: Boolean(student?.profileLocked),
      mergedInto: student?.mergedInto ?? null,
      attendanceCount: Number(summary?.attendanceCount ?? 0),
      totalDrl: Number(summary?.totalDrl ?? 0),
      flagCount: flags.reduce((sum: number, f: { count: number }) => sum + f.count, 0),
      flags,
    };
  }
}

export type HonorApplicationDetailDto = Awaited<ReturnType<HonorsService['getApplicationDetail']>>;
export type _Unit = Unit;
