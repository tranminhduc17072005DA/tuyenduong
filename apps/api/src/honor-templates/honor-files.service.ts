// Luu anh nen mau vinh danh (<= 500KB). [BM] kiem tra kich thuoc, loai that cua tep (magic bytes), khong tin mimetype client gui.
import { Injectable } from "@nestjs/common";
import { createHash, randomUUID } from "crypto";
import { EntityManager } from "typeorm";
import { appError, Err } from "../common/errors";
import { HonorFile } from "./honor-file.entity";
import {
  BACKGROUND_MIMES,
  MAX_BACKGROUND_BYTES,
} from "./honor-templates.constants";

// kieu toi thieu cua tep multer (khong keo them @types/multer)
export interface UploadedImage {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

export function sniffImageMime(
  b: Buffer,
): (typeof BACKGROUND_MIMES)[number] | null {
  if (
    b.length >= 8 &&
    b
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return "image/png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff)
    return "image/jpeg";
  return null;
}

@Injectable()
export class HonorFilesService {
  async saveBackground(
    m: EntityManager,
    actorId: string,
    file: UploadedImage | undefined,
  ): Promise<HonorFile> {
    if (!file || !file.buffer?.length)
      throw Err.bad("FILE_REQUIRED", 'Vui lòng chọn ảnh nền (trường "file").');
    if (file.buffer.length > MAX_BACKGROUND_BYTES) {
      throw appError(413, "FILE_TOO_LARGE", "Ảnh nền tối đa 500KB.");
    }
    const real = sniffImageMime(file.buffer);
    if (!real || real !== file.mimetype) {
      throw Err.bad("INVALID_IMAGE", "Ảnh nền phải là PNG hoặc JPEG hợp lệ.");
    }
    // tên gốc chỉ để hiển thị: bỏ đường dẫn và ký tự điều khiển
    const originalName =
      (file.originalname.split(/[\\/]/).pop() ?? "anh-nen")
        .replace(/\p{Cc}/gu, "")
        .slice(0, 255) || "anh-nen";
    return m.save(HonorFile, {
      id: randomUUID(),
      originalName,
      mimeType: real,
      sizeBytes: file.buffer.length,
      sha256: createHash("sha256").update(file.buffer).digest("hex"),
      data: file.buffer,
      uploadedBy: actorId,
    });
  }

  async findWithData(m: EntityManager, id: string): Promise<HonorFile | null> {
    return m
      .getRepository(HonorFile)
      .createQueryBuilder("f")
      .addSelect("f.data")
      .where("f.id = :id", { id })
      .getOne();
  }

  async remove(m: EntityManager, id: string): Promise<void> {
    await m.delete(HonorFile, { id });
  }
}
