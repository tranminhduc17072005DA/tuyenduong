import { Injectable } from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import sharp from "sharp";
import { DataSource } from "typeorm";
import { AuditService } from "../audit/audit.service";
import { CurrentUser } from "../common/current-user";
import { Err } from "../common/errors";
import { UnitScopeService } from "../common/unit-scope.service";
import { Student } from "../public/entities/student.entity";
import { sniffImageMime } from "../honor-templates/honor-files.service";
import { HonorStudentProfile } from "./honor-student-profile.entity";
import { UpdateHonorStudentProfileDto } from "./honor-student-profiles.dto";
import { UploadedImage } from "../honor-templates/honor-files.service";

interface HonorProfileLookup {
  className: string;
  facultyUnitId: string;
  hasPortrait: number | boolean;
}

@Injectable()
export class HonorStudentProfilesService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly scope: UnitScopeService,
    private readonly audit: AuditService,
  ) {}

  // Ho so dien tu tu phan Tuyen duong (CN 1): lop va chan dung dung lam du phong cho sinh vien chua co ho so Studio.
  private async honorProfile(mssv: string): Promise<HonorProfileLookup | null> {
    const rows = (await this.ds.query(
      `SELECT class_name AS className, faculty_unit_id AS facultyUnitId,
              (portrait_file_id IS NOT NULL) AS hasPortrait
       FROM honor_profiles WHERE mssv = ?`,
      [mssv],
    )) as HonorProfileLookup[];
    return rows[0] ?? null;
  }

  private async unitOf(mssv: string): Promise<{ unitId: string; honor: HonorProfileLookup | null }> {
    const student = await this.ds.getRepository(Student).findOneBy({ mssv });
    const honor = await this.honorProfile(mssv);
    if ((!student || student.mergedInto) && !honor) throw Err.notFound("sinh viên");
    return { unitId: student && !student.mergedInto ? student.facultyUnitId : honor!.facultyUnitId, honor };
  }

  async get(
    actor: CurrentUser,
    rawMssv: string,
  ): Promise<{ mssv: string; className: string; hasPhoto: boolean }> {
    const mssv = rawMssv.trim().toUpperCase();
    if (!/^[0-9A-Z]{1,20}$/.test(mssv))
      throw Err.bad("INVALID_MSSV", "MSSV không hợp lệ.");
    const { unitId, honor } = await this.unitOf(mssv);
    await this.scope.assertCanAccessUnit(actor, unitId);
    const profile = await this.ds
      .getRepository(HonorStudentProfile)
      .findOneBy({ mssv });
    return {
      mssv,
      className: profile?.className || honor?.className || "",
      hasPhoto: !!profile?.photoMimeType || Boolean(Number(honor?.hasPortrait ?? 0)),
    };
  }

  async photo(
    actor: CurrentUser,
    rawMssv: string,
  ): Promise<{ data: Buffer; mimeType: string }> {
    const mssv = rawMssv.trim().toUpperCase();
    if (!/^[0-9A-Z]{1,20}$/.test(mssv))
      throw Err.bad("INVALID_MSSV", "MSSV không hợp lệ.");
    const { unitId } = await this.unitOf(mssv);
    await this.scope.assertCanAccessUnit(actor, unitId);
    const profile = await this.ds
      .getRepository(HonorStudentProfile)
      .createQueryBuilder("p")
      .addSelect("p.photoData")
      .where("p.mssv = :mssv", { mssv })
      .getOne();
    if (profile?.photoData && profile.photoMimeType)
      return { data: profile.photoData, mimeType: profile.photoMimeType };
    const portrait = (await this.ds.query(
      `SELECT f.mime_type AS mimeType, f.data AS data
       FROM honor_profiles p JOIN honor_files f ON f.id = p.portrait_file_id
       WHERE p.mssv = ?`,
      [mssv],
    )) as Array<{ mimeType: string; data: Buffer }>;
    if (!portrait[0]) throw Err.notFound("ảnh sinh viên");
    // Canvas/PDF chi nhan PNG/JPEG: chan dung WebP cua ho so duoc doi sang PNG.
    if (portrait[0].mimeType === "image/webp")
      return { data: await sharp(portrait[0].data).png().toBuffer(), mimeType: "image/png" };
    return { data: portrait[0].data, mimeType: portrait[0].mimeType };
  }

  async update(
    actor: CurrentUser,
    mssv: string,
    dto: UpdateHonorStudentProfileDto,
    file?: UploadedImage,
  ) {
    if (!/^[0-9A-Z]{1,20}$/.test(mssv))
      throw Err.bad("INVALID_MSSV", "MSSV không hợp lệ.");
    const student = await this.ds.getRepository(Student).findOneBy({ mssv });
    if (!student || student.mergedInto) throw Err.notFound("sinh viên");
    await this.scope.assertCanAccessUnit(actor, student.facultyUnitId);
    let photoData: Buffer | null = null;
    let photoMimeType: string | null = null;
    if (file) {
      photoData = file.buffer;
      photoMimeType = sniffImageMime(photoData);
      if (
        photoData.length > 500 * 1024 ||
        !photoMimeType ||
        file.mimetype !== photoMimeType
      )
        throw Err.bad(
          "INVALID_STUDENT_PHOTO",
          "Ảnh phải là PNG hoặc JPEG hợp lệ, tối đa 500KB.",
        );
    }
    const repo = this.ds.getRepository(HonorStudentProfile);
    const before = await repo
      .createQueryBuilder("p")
      .addSelect("p.photoData")
      .where("p.mssv = :mssv", { mssv })
      .getOne();
    if (!file && before) {
      photoData = before.photoData;
      photoMimeType = before.photoMimeType;
    }
    await repo.save({
      mssv,
      unitId: student.facultyUnitId,
      className: dto.className,
      photoMimeType,
      photoData,
      updatedBy: actor.id,
    });
    await this.audit.log(
      actor,
      "HONOR_STUDENT_PROFILE_UPDATE",
      "honor_student_profile",
      mssv,
      {
        before: before
          ? { className: before.className, hasPhoto: !!before.photoMimeType }
          : null,
        after: { className: dto.className, hasPhoto: !!photoMimeType },
      },
    );
    return { mssv, className: dto.className, hasPhoto: !!photoMimeType };
  }
}
