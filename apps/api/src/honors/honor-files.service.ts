// Giai ma anh minh chung va luu vao bang rieng cua ho so
import { Injectable } from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import { extname } from 'path';
import sharp from 'sharp';
import { EntityManager } from 'typeorm';
import { Err } from '../common/errors';
import { HonorFile } from './entities';
import { MAX_EVIDENCE_BYTES, MAX_EVIDENCE_PIXELS } from './honors.constants';

export interface DetectedImage {
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
  ext: 'jpg' | 'png' | 'webp';
}

export interface StoredHonorFileMeta {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  logicalPath: string;
  sha256: string;
}

function hasCompletePngChunks(buffer: Buffer): boolean {
  let offset = 8;
  let hasImageData = false;
  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    if (length > buffer.length - offset - 12) return false;
    const chunkType = buffer.toString('ascii', offset + 4, offset + 8);
    offset += length + 12;
    if (chunkType === 'IDAT') hasImageData = true;
    if (chunkType === 'IEND') return length === 0 && hasImageData && offset === buffer.length;
  }
  return false;
}

@Injectable()
export class HonorFilesService {
  private sanitizeSeg(s: string): string {
    const clean = s.trim().replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '');
    return clean || 'item';
  }

  async validateImage(buffer: Buffer, mimetype: string, originalName: string): Promise<DetectedImage> {
    if (!buffer || buffer.length === 0) {
      throw Err.bad('EMPTY_FILE', 'Tệp ảnh minh chứng rỗng.');
    }
    if (buffer.length > MAX_EVIDENCE_BYTES) {
      throw Err.bad('FILE_TOO_LARGE', 'Ảnh minh chứng vượt quá giới hạn 500KB. Vui lòng nén hoặc chọn ảnh khác.');
    }

    let metadata: sharp.Metadata;
    try {
      metadata = await sharp(buffer, { failOn: 'warning', limitInputPixels: false }).metadata();
    } catch {
      throw Err.bad('INVALID_IMAGE_FORMAT', 'Tệp không phải ảnh JPEG, PNG hoặc WebP có thể giải mã hoàn chỉnh.');
    }

    const detectedByFormat: Record<string, DetectedImage> = {
      jpeg: { mime: 'image/jpeg', ext: 'jpg' },
      png: { mime: 'image/png', ext: 'png' },
      webp: { mime: 'image/webp', ext: 'webp' },
    };
    const detected = metadata.format ? detectedByFormat[metadata.format] : undefined;
    if (!detected || !metadata.width || !metadata.height || (metadata.pages ?? 1) !== 1) {
      throw Err.bad('INVALID_IMAGE_FORMAT', 'Chỉ chấp nhận ảnh JPEG, PNG hoặc WebP tĩnh hợp lệ.');
    }
    if (
      (detected.mime === 'image/png' && !hasCompletePngChunks(buffer)) ||
      (detected.mime === 'image/jpeg' && !(buffer[buffer.length - 2] === 0xff && buffer[buffer.length - 1] === 0xd9)) ||
      (detected.mime === 'image/webp' && (buffer.length < 12 || buffer.readUInt32LE(4) + 8 !== buffer.length))
    ) {
      throw Err.bad('INVALID_IMAGE_FORMAT', 'Tệp ảnh bị cắt cụt hoặc cấu trúc không hoàn chỉnh.');
    }
    if (metadata.width * metadata.height > MAX_EVIDENCE_PIXELS) {
      throw Err.bad('IMAGE_TOO_LARGE', 'Ảnh minh chứng vượt quá giới hạn 12 megapixel.');
    }

    const extension = extname(originalName.replace(/[\\/]/g, '/')).toLowerCase();
    const compatibleExtension = detected.mime === 'image/jpeg'
      ? extension === '.jpg' || extension === '.jpeg'
      : extension === `.${detected.ext}`;
    if (mimetype.toLowerCase() !== detected.mime || !compatibleExtension) {
      throw Err.bad('INVALID_IMAGE_FORMAT', 'Loại nội dung và phần mở rộng phải khớp với định dạng ảnh thực tế.');
    }

    try {
      await sharp(buffer, { failOn: 'warning', limitInputPixels: MAX_EVIDENCE_PIXELS })
        .resize({ width: 1, height: 1, fit: 'inside' })
        .toBuffer();
    } catch {
      throw Err.bad('INVALID_IMAGE_FORMAT', 'Tệp ảnh bị lỗi hoặc không thể giải mã hoàn chỉnh.');
    }
    return detected;
  }

  buildLogicalPath(params: {
    mssv: string;
    academicYear: string;
    titleCode: string;
    criterionKey: string;
    fileId: string;
    ext: string;
  }): string {
    return [
      this.sanitizeSeg(params.mssv.toUpperCase()),
      this.sanitizeSeg(params.academicYear),
      this.sanitizeSeg(params.titleCode),
      this.sanitizeSeg(params.criterionKey),
      `${params.fileId}.${params.ext}`,
    ]
      .join('/')
      .slice(0, 300);
  }

  async saveToDb(
    m: EntityManager,
    params: {
      mssv: string;
      academicYear: string;
      titleCode: string;
      criterionKey: string;
      originalName: string;
      buffer: Buffer;
      uploadedBy: string | null;
      detected: DetectedImage;
    },
  ): Promise<StoredHonorFileMeta> {
    const id = randomUUID();
    const logicalPath = this.buildLogicalPath({
      mssv: params.mssv,
      academicYear: params.academicYear,
      titleCode: params.titleCode,
      criterionKey: params.criterionKey,
      fileId: id,
      ext: params.detected.ext,
    });
    const sha256 = createHash('sha256').update(params.buffer).digest('hex');

    await m.insert(HonorFile, {
      id,
      logicalPath,
      mimeType: params.detected.mime,
      sizeBytes: params.buffer.length,
      sha256,
      data: params.buffer,
      uploadedBy: params.uploadedBy,
    });

    return {
      id,
      originalName: (params.originalName || `evidence.${params.detected.ext}`).slice(0, 255),
      mimeType: params.detected.mime,
      sizeBytes: params.buffer.length,
      logicalPath,
      sha256,
    };
  }
}
