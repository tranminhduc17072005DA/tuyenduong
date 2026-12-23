import { Injectable } from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import { randomUUID } from "crypto";
import sharp from "sharp";
import { DataSource, In } from "typeorm";
import { AuditService } from "../audit/audit.service";
import { CurrentUser } from "../common/current-user";
import { Page } from "../common/dto/pagination.dto";
import { Err } from "../common/errors";
import { escapeLike } from "../common/sql";
import { UnitScopeService } from "../common/unit-scope.service";
import { Attendance } from "../public/entities/attendance.entity";
import { Student } from "../public/entities/student.entity";
import { HonorFile } from "../honor-templates/honor-file.entity";
import { HonorTemplate } from "../honor-templates/honor-template.entity";
import {
  HonorRenderFormat,
  HonorRenderStudent,
  HonorPdfService,
} from "./honor-pdf.service";
import {
  ApprovedApplicationQuery,
  CreateHonorPublicationDto,
  HonorPublicationListQuery,
} from "./honor-publications.dto";
import { HonorPublication } from "./honor-publication.entity";
import { sniffImageMime } from "../honor-templates/honor-files.service";
import { HonorStudentProfile } from "./honor-student-profile.entity";
import { HonorPublicationPhoto } from "./honor-publication-photo.entity";
import { HonorPublicationArtifact } from "./honor-publication-artifact.entity";

interface HonorProfileRow {
  mssv: string;
  fullName: string;
  className: string;
  facultyUnitId: string;
  facultyName: string;
  photoMime: string | null;
  photoData: Buffer | null;
}

@Injectable()
export class HonorPublicationsService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly scope: UnitScopeService,
    private readonly audit: AuditService,
    private readonly pdf: HonorPdfService,
  ) {}

  private async prepare(actor: CurrentUser, dto: CreateHonorPublicationDto) {
    const template = await this.ds
      .getRepository(HonorTemplate)
      .findOneBy({ id: dto.templateId, status: "ACTIVE" });
    if (!template) throw Err.notFound("mẫu vinh danh");
    if (
      dto.format &&
      dto.format !== "PDF" &&
      dto.students.length > 1 &&
      template.type !== "ROSTER_POSTER"
    )
      throw Err.bad(
        "IMAGE_EXPORT_SINGLE_ONLY",
        "Xuất PNG/JPG cá nhân chỉ nhận một sinh viên mỗi lần; xuất hàng loạt dùng PDF nhiều trang hoặc chọn mẫu poster danh sách.",
      );
    const mssvs = dto.students.map((s) => s.mssv);
    if (new Set(mssvs).size !== mssvs.length)
      throw Err.bad("DUPLICATE_STUDENT", "Danh sách MSSV bị trùng.");
    const [profiles, attendances, extraProfiles, honorProfiles, approvedApps] =
      await Promise.all([
        this.ds
          .getRepository(Student)
          .find({ where: { mssv: In(mssvs) }, relations: { faculty: true } }),
        this.ds
          .getRepository(Attendance)
          .createQueryBuilder("a")
          .where("a.mssv IN (:...mssvs)", { mssvs })
          .andWhere("a.reviewStatus = 'APPROVED'")
          .andWhere("a.voidedAt IS NULL")
          .orderBy("a.checkinAt", "DESC")
          .getMany(),
        this.ds
          .getRepository(HonorStudentProfile)
          .createQueryBuilder("p")
          .addSelect("p.photoData")
          .where("p.mssv IN (:...mssvs)", { mssvs })
          .getMany(),
        // Ho so dien tu cua phan Tuyen duong (CN 1): lop, khoa va chan dung neu sinh vien da nop ho so.
        this.ds.query(
          `SELECT p.mssv AS mssv, p.full_name AS fullName, p.class_name AS className,
                  p.faculty_unit_id AS facultyUnitId, u.name AS facultyName,
                  f.mime_type AS photoMime, f.data AS photoData
           FROM honor_profiles p
           JOIN units u ON u.id = p.faculty_unit_id
           LEFT JOIN honor_files f ON f.id = p.portrait_file_id
           WHERE p.mssv IN (?)`,
          [mssvs],
        ) as Promise<HonorProfileRow[]>,
        this.ds.query(
          `SELECT a.id AS id, p.mssv AS mssv, a.title_id AS titleId
           FROM honor_applications a JOIN honor_profiles p ON p.id = a.profile_id
           WHERE a.status = 'APPROVED' AND p.mssv IN (?)`,
          [mssvs],
        ) as Promise<Array<{ id: string; mssv: string; titleId: string }>>,
      ]);
    const profileMap = new Map(profiles.map((s) => [s.mssv, s]));
    const attendanceMap = new Map<string, Attendance>();
    for (const a of attendances)
      if (!attendanceMap.has(a.mssv)) attendanceMap.set(a.mssv, a);
    const extraMap = new Map(extraProfiles.map((p) => [p.mssv, p]));
    const honorMap = new Map(honorProfiles.map((p) => [p.mssv, p]));
    const approvedMap = new Map(approvedApps.map((a) => [a.mssv, a]));

    let application: { id: string; titleId: string } | null = null;
    if (dto.applicationId) {
      if (dto.students.length !== 1)
        throw Err.bad(
          "APPLICATION_SINGLE_STUDENT",
          "Phát hành từ hồ sơ chỉ nhận đúng một sinh viên của hồ sơ đó.",
        );
      const found = approvedApps.find(
        (a) => a.id === dto.applicationId && a.mssv === dto.students[0].mssv,
      );
      if (!found)
        throw Err.conflict(
          "APPLICATION_NOT_APPROVED",
          "Hồ sơ không tồn tại, không thuộc sinh viên này hoặc chưa được duyệt.",
        );
      application = found;
    }

    const rows: HonorRenderStudent[] = await Promise.all(
      dto.students.map(async (input) => {
        const student = profileMap.get(input.mssv);
        const honorProfile = honorMap.get(input.mssv);
        const attendance = attendanceMap.get(input.mssv);
        const approved = approvedMap.get(input.mssv);
        if ((!student || student.mergedInto) && !honorProfile)
          throw Err.bad(
            "STUDENT_NOT_FOUND",
            `Không tìm thấy hồ sơ sinh viên ${input.mssv}.`,
          );
        const facultyUnitId =
          student && !student.mergedInto
            ? student.facultyUnitId
            : honorProfile!.facultyUnitId;
        if (!(await this.scope.canAccessUnit(actor, facultyUnitId)))
          throw Err.notFound("sinh viên");
        if (!attendance && !approved)
          throw Err.bad(
            "APPROVED_ATTENDANCE_REQUIRED",
            `Sinh viên ${input.mssv} chưa có điểm danh được duyệt hoặc hồ sơ tuyên dương được duyệt.`,
          );
        const extra = extraMap.get(input.mssv);
        let photoData: string | undefined =
          input.photoData ??
          (extra?.photoData && extra.photoMimeType
            ? `data:${extra.photoMimeType};base64,${extra.photoData.toString("base64")}`
            : undefined);
        if (!photoData && honorProfile?.photoData && honorProfile.photoMime) {
          // Chan dung ho so co the la WebP; Canvas/PDF chi nhan PNG/JPEG nen doi sang PNG.
          const png =
            honorProfile.photoMime === "image/webp"
              ? await sharp(honorProfile.photoData).png().toBuffer()
              : honorProfile.photoData;
          const mime =
            honorProfile.photoMime === "image/webp"
              ? "image/png"
              : honorProfile.photoMime;
          photoData = `data:${mime};base64,${png.toString("base64")}`;
        }
        const className =
          input.className ?? extra?.className ?? honorProfile?.className;
        if (!className)
          throw Err.bad(
            "CLASS_REQUIRED",
            `Chưa có lớp của sinh viên ${input.mssv}; cập nhật hồ sơ vinh danh trước khi phát hành.`,
          );
        if (input.photoData) {
          const photo = Buffer.from(input.photoData.split(",")[1], "base64");
          const match = input.photoData
            .slice(0, input.photoData.indexOf(";"))
            .slice("data:".length);
          if (photo.length > 500 * 1024 || sniffImageMime(photo) !== match)
            throw Err.bad(
              "INVALID_STUDENT_PHOTO",
              `Ảnh của sinh viên ${input.mssv} không hợp lệ hoặc vượt quá 500KB.`,
            );
        }
        return {
          mssv: input.mssv,
          fullName:
            input.fullName ??
            (student && !student.mergedInto
              ? student.fullNameLatest
              : honorProfile!.fullName),
          className,
          academicYear: dto.academicYear,
          faculty:
            input.faculty ??
            (student && !student.mergedInto ? student.faculty?.name : undefined) ??
            honorProfile?.facultyName ??
            "",
          awardTitle: input.awardTitle ?? dto.awardTitle,
          achievementContent: input.achievementContent ?? "",
          photoData,
        };
      }),
    );
    return { template, rows, unitId: actor.unitId, application };
  }

  async preview(
    actor: CurrentUser,
    dto: CreateHonorPublicationDto,
  ): Promise<Buffer> {
    const { template, rows } = await this.prepare(actor, dto);
    const bg = template.backgroundFileId
      ? await this.ds
          .getRepository(HonorFile)
          .createQueryBuilder("f")
          .addSelect("f.data")
          .where("f.id = :id", { id: template.backgroundFileId })
          .getOne()
      : null;
    const file = await this.pdf.renderOutput(
      template.config,
      template.layout,
      rows,
      dto.format ?? "PDF",
      bg ? { mimeType: bg.mimeType, data: bg.data } : null,
      template.type,
    );
    await this.audit.log(
      actor,
      "HONOR_PUBLICATION_PREVIEW",
      "honor_template",
      template.id,
      { after: { studentCount: rows.length } },
    );
    return file;
  }

  async create(
    actor: CurrentUser,
    dto: CreateHonorPublicationDto,
  ): Promise<{ id: string; studentCount: number; createdAt: Date }> {
    if ((dto.format ?? "PDF") !== "PDF")
      throw Err.bad(
        "CANVAS_FILE_REQUIRED",
        "PNG/JPG phải được tạo từ Canvas Studio.",
      );
    return this.createSaved(actor, dto);
  }

  async createRendered(
    actor: CurrentUser,
    dto: CreateHonorPublicationDto,
    artifact: Buffer,
    artifactMime: string,
  ): Promise<{ id: string; studentCount: number; createdAt: Date }> {
    const format = dto.format;
    if (
      !format ||
      format === "PDF" ||
      (format === "PNG"
        ? artifactMime !== "image/png"
        : artifactMime !== "image/jpeg")
    ) {
      throw Err.bad(
        "INVALID_RENDERED_FILE",
        "Ảnh Canvas không khớp với định dạng phát hành.",
      );
    }
    return this.createSaved(actor, dto, artifact, artifactMime);
  }

  private async createSaved(
    actor: CurrentUser,
    dto: CreateHonorPublicationDto,
    rendered?: Buffer,
    renderedMime?: string,
  ): Promise<{ id: string; studentCount: number; createdAt: Date }> {
    const { template, rows, unitId, application } = await this.prepare(actor, dto);
    const bg = template.backgroundFileId
      ? await this.ds
          .getRepository(HonorFile)
          .createQueryBuilder("f")
          .addSelect("f.data")
          .where("f.id = :id", { id: template.backgroundFileId })
          .getOne()
      : null;
    const outputFormat = dto.format ?? "PDF";
    const artifact =
      rendered ??
      (await this.pdf.renderOutput(
        template.config,
        template.layout,
        rows,
        outputFormat,
        bg ? { mimeType: bg.mimeType, data: bg.data } : null,
        template.type,
      ));
    const artifactMime = renderedMime ?? "application/pdf";
    const publication = await this.ds.transaction(async (m) => {
      const id = randomUUID();
      const saved = await m.getRepository(HonorPublication).save({
        id,
        templateId: template.id,
        templateName: template.name,
        templateType: template.type,
        layout: template.layout,
        outputFormat,
        templateConfig: template.config as unknown as Record<string, unknown>,
        backgroundFileId: template.backgroundFileId,
        backgroundData: bg?.data ?? null,
        backgroundMimeType: bg?.mimeType ?? null,
        academicYear: dto.academicYear,
        awardTitle: dto.awardTitle,
        studentCount: rows.length,
        studentData: rows.map(
          ({ photoData: _photo, ...row }) => row,
        ) as unknown as unknown[],
        titleId: application?.titleId ?? null,
        applicationId: application?.id ?? null,
        createdBy: actor.id,
        unitId,
      });
      const photos = rows.flatMap((row) => {
        if (!row.photoData) return [];
        const [header, encoded] = row.photoData.split(",");
        return [
          {
            publicationId: id,
            mssv: row.mssv,
            mimeType: header.slice("data:".length).replace(";base64", ""),
            photoData: Buffer.from(encoded, "base64"),
          },
        ];
      });
      for (let i = 0; i < photos.length; i += 20)
        await m
          .getRepository(HonorPublicationPhoto)
          .save(photos.slice(i, i + 20));
      await m
        .getRepository(HonorPublicationArtifact)
        .save({ publicationId: id, mimeType: artifactMime, data: artifact });
      return saved;
    });
    await this.audit.log(
      actor,
      "HONOR_PUBLICATION_CREATE",
      "honor_publication",
      publication.id,
      {
        after: {
          templateId: template.id,
          studentCount: rows.length,
          academicYear: dto.academicYear,
        },
      },
    );
    return {
      id: publication.id,
      studentCount: rows.length,
      createdAt: publication.createdAt,
    };
  }

  async download(
    actor: CurrentUser,
    id: string,
    forcedFormat?: HonorRenderFormat,
  ): Promise<{ data: Buffer; format: HonorRenderFormat }> {
    const row = await this.ds
      .getRepository(HonorPublication)
      .createQueryBuilder("p")
      .addSelect("p.backgroundData")
      .where("p.id = :id", { id })
      .getOne();
    if (!row) throw Err.notFound("lịch sử phát hành");
    await this.scope.assertCanAccessUnit(actor, row.unitId);
    const format = forcedFormat ?? row.outputFormat;
    if (!forcedFormat) {
      const saved = await this.ds
        .getRepository(HonorPublicationArtifact)
        .createQueryBuilder("a")
        .addSelect("a.data")
        .where("a.publicationId = :id", { id })
        .getOne();
      if (saved) {
        await this.audit.log(
          actor,
          "HONOR_PUBLICATION_DOWNLOAD",
          "honor_publication",
          id,
          { after: { studentCount: row.studentCount, format } },
        );
        return { data: saved.data, format };
      }
      if (format !== "PDF") throw Err.notFound("tệp ảnh phát hành");
    }
    const photos = await this.ds
      .getRepository(HonorPublicationPhoto)
      .createQueryBuilder("p")
      .addSelect("p.photoData")
      .where("p.publicationId = :id", { id })
      .getMany();
    const photoMap = new Map(
      photos.map((p) => [
        p.mssv,
        `data:${p.mimeType};base64,${p.photoData.toString("base64")}`,
      ]),
    );
    const students = (row.studentData as unknown as HonorRenderStudent[]).map(
      (s) => ({ ...s, photoData: photoMap.get(s.mssv) }),
    );
    const file = await this.pdf.renderOutput(
      row.templateConfig as any,
      row.layout,
      students,
      format,
      row.backgroundData && row.backgroundMimeType
        ? { mimeType: row.backgroundMimeType, data: row.backgroundData }
        : null,
      row.templateType,
    );
    await this.audit.log(
      actor,
      "HONOR_PUBLICATION_DOWNLOAD",
      "honor_publication",
      id,
      { after: { studentCount: row.studentCount, format } },
    );
    return { data: file, format };
  }

  async list(
    actor: CurrentUser,
    q: HonorPublicationListQuery,
  ): Promise<
    Page<
      Omit<HonorPublication, "studentData"> & {
        students: Omit<HonorRenderStudent, "photoData">[];
      }
    >
  > {
    if (q.from && q.to && q.from > q.to)
      throw Err.bad(
        "INVALID_DATE_RANGE",
        "Ngày bắt đầu phải nhỏ hơn hoặc bằng ngày kết thúc.",
      );
    const ids = await this.scope.visibleUnitIds(actor);
    const qb = this.ds.getRepository(HonorPublication).createQueryBuilder("p");
    if (ids) qb.andWhere("p.unitId IN (:...ids)", { ids });
    if (q.applicationId)
      qb.andWhere("p.applicationId = :applicationId", { applicationId: q.applicationId });
    if (q.templateId)
      qb.andWhere("p.templateId = :templateId", { templateId: q.templateId });
    if (q.type) qb.andWhere("p.templateType = :type", { type: q.type });
    if (q.format) qb.andWhere("p.outputFormat = :format", { format: q.format });
    if (q.from)
      qb.andWhere("p.createdAt >= :from", { from: `${q.from} 00:00:00` });
    if (q.to)
      qb.andWhere("p.createdAt < DATE_ADD(:to, INTERVAL 1 DAY)", {
        to: `${q.to} 00:00:00`,
      });
    if (q.q) {
      const term = `%${escapeLike(q.q)}%`;
      qb.andWhere(
        "(JSON_SEARCH(p.student_data, 'one', :studentQuery, '\\\\', '$[*].mssv') IS NOT NULL OR JSON_SEARCH(p.student_data, 'one', :studentQuery, '\\\\', '$[*].fullName') IS NOT NULL)",
        { studentQuery: term },
      );
    }
    const [rows, total] = await qb
      .orderBy("p.createdAt", "DESC")
      .skip((q.page - 1) * q.limit)
      .take(q.limit)
      .getManyAndCount();
    const items = rows.map(({ studentData, ...p }) => ({
      ...p,
      students: (studentData as HonorRenderStudent[]).map((s) => ({
        mssv: s.mssv,
        fullName: s.fullName,
        className: s.className,
        faculty: s.faculty,
        awardTitle: s.awardTitle,
        academicYear: s.academicYear,
        achievementContent: s.achievementContent,
      })),
    }));
    return { items, total, page: q.page, limit: q.limit };
  }

  // Danh sach ho so tuyen duong DA DUYET de Studio chon sinh vien (nguon thu hai ben canh diem danh).
  async approvedApplications(actor: CurrentUser, q: ApprovedApplicationQuery) {
    const ids = await this.scope.visibleUnitIds(actor);
    const where: string[] = ["a.status = 'APPROVED'"];
    const params: unknown[] = [];
    if (ids) {
      if (ids.length === 0) return { items: [], total: 0, page: q.page, limit: q.limit };
      where.push(`a.faculty_unit_id IN (${ids.map(() => "?").join(",")})`);
      params.push(...ids);
    }
    if (q.titleId) {
      where.push("a.title_id = ?");
      params.push(q.titleId);
    }
    if (q.q) {
      const term = `%${escapeLike(q.q)}%`;
      where.push("(p.mssv LIKE ? OR p.full_name LIKE ?)");
      params.push(term, term);
    }
    const from = `FROM honor_applications a
      JOIN honor_profiles p ON p.id = a.profile_id
      JOIN honor_titles t ON t.id = a.title_id
      JOIN academic_years y ON y.id = t.academic_year_id
      JOIN units u ON u.id = a.faculty_unit_id
      WHERE ${where.join(" AND ")}`;
    const [{ total }] = (await this.ds.query(
      `SELECT COUNT(*) AS total ${from}`,
      params,
    )) as Array<{ total: string | number }>;
    const items = (await this.ds.query(
      `SELECT a.id AS applicationId, p.mssv AS mssv, p.full_name AS fullName,
              a.class_name AS className, u.name AS faculty,
              t.id AS titleId, t.name AS awardTitle, y.name AS academicYear,
              a.honor_highlight AS achievementContent,
              (p.portrait_file_id IS NOT NULL) AS hasPortrait
       ${from}
       ORDER BY a.reviewed_at DESC, a.id ASC
       LIMIT ? OFFSET ?`,
      [...params, q.limit, (q.page - 1) * q.limit],
    )) as Array<Record<string, unknown>>;
    return {
      items: items.map((r) => ({ ...r, hasPortrait: Boolean(Number(r.hasPortrait)) })),
      total: Number(total),
      page: q.page,
      limit: q.limit,
    };
  }

  // Phat hanh chung nhan (PDF) cho mot ho so tuyen duong DA DUYET; luu chung bang lich su voi Studio.
  async publishForApplication(
    actor: CurrentUser,
    applicationId: string,
    templateId: string,
  ): Promise<{ id: string; studentCount: number; createdAt: Date }> {
    const rows = (await this.ds.query(
      `SELECT a.status AS status, a.honor_highlight AS highlight, p.mssv AS mssv,
              t.name AS awardTitle, t.id AS titleId, y.name AS academicYear
       FROM honor_applications a
       JOIN honor_profiles p ON p.id = a.profile_id
       JOIN honor_titles t ON t.id = a.title_id
       JOIN academic_years y ON y.id = t.academic_year_id
       WHERE a.id = ?`,
      [applicationId],
    )) as Array<{ status: string; highlight: string | null; mssv: string; awardTitle: string; titleId: string; academicYear: string }>;
    const app = rows[0];
    if (!app) throw Err.notFound("hồ sơ tuyên dương");
    if (app.status !== "APPROVED")
      throw Err.conflict(
        "APPLICATION_NOT_APPROVED",
        "Chỉ có thể phát hành chứng nhận cho hồ sơ đã được duyệt.",
      );
    let achievement = app.highlight?.trim() ?? "";
    if (!achievement) {
      const passed = (await this.ds.query(
        `SELECT c.name AS name, e.content AS content
         FROM honor_criterion_entries e JOIN honor_criteria c ON c.id = e.criterion_id
         WHERE e.application_id = ? AND e.review_status = 'PASSED'
         ORDER BY c.sort_order ASC`,
        [applicationId],
      )) as Array<{ name: string; content: string | null }>;
      achievement = passed
        .filter((r) => r.content?.trim())
        .map((r) => `${r.name}: ${r.content!.trim()}`)
        .join("\n")
        .slice(0, 1000);
    }
    const dto = Object.assign(new CreateHonorPublicationDto(), {
      templateId,
      applicationId,
      academicYear: app.academicYear,
      awardTitle: app.awardTitle,
      format: "PDF" as const,
      students: [{ mssv: app.mssv, achievementContent: achievement || undefined }],
    });
    return this.createSaved(actor, dto);
  }
}
