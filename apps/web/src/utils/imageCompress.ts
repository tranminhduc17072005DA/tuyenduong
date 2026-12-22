// Nen anh minh chung phia trinh duyet xuong <= 500KB, uu tien giu do ro chu cho tai lieu
export const MAX_EVIDENCE_BYTES = 500 * 1024;
const ALLOWED_RAW_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export interface CompressedImageResult {
  file: File;
  originalBytes: number;
  compressedBytes: number;
  wasCompressed: boolean;
}

interface LoadedImage {
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  cleanup: () => void;
}

async function loadImage(file: File): Promise<LoadedImage> {
  if (typeof createImageBitmap === 'function') {
    const bmp = await createImageBitmap(file);
    return {
      width: bmp.width,
      height: bmp.height,
      draw: (ctx, w, h) => ctx.drawImage(bmp, 0, 0, w, h),
      cleanup: () => bmp.close?.(),
    };
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
        cleanup: () => URL.revokeObjectURL(url),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Không thể đọc tệp ảnh đã chọn.'));
    };
    img.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), mime, quality));
}

function renameExt(name: string, ext: 'webp' | 'jpg'): string {
  const base = name.replace(/\.[^.]+$/, '') || 'minh-chung';
  return `${base}.${ext}`;
}

export async function compressEvidenceImage(file: File, maxBytes = MAX_EVIDENCE_BYTES): Promise<CompressedImageResult> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Vui lòng chỉ chọn tệp hình ảnh (JPEG, PNG hoặc WebP).');
  }
  if (file.size <= 0) {
    throw new Error('Tệp ảnh rỗng, vui lòng chọn ảnh khác.');
  }
  if (file.size <= maxBytes && ALLOWED_RAW_MIMES.has(file.type)) {
    return {
      file,
      originalBytes: file.size,
      compressedBytes: file.size,
      wasCompressed: false,
    };
  }

  const loaded = await loadImage(file);
  try {
    // Giu do phan giai cao truoc de chu trong tai lieu van doc duoc ro
    const maxDims = [1800, 1500, 1280, 1024];
    const qualities = [0.85, 0.75, 0.65, 0.55];
    const mimes: Array<{ mime: 'image/webp' | 'image/jpeg'; ext: 'webp' | 'jpg' }> = [
      { mime: 'image/webp', ext: 'webp' },
      { mime: 'image/jpeg', ext: 'jpg' },
    ];

    for (const maxDim of maxDims) {
      const scale = Math.min(1, maxDim / Math.max(loaded.width, loaded.height, 1));
      const w = Math.max(1, Math.round(loaded.width * scale));
      const h = Math.max(1, Math.round(loaded.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Trình duyệt không hỗ trợ xử lý ảnh.');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      loaded.draw(ctx, w, h);

      for (const q of qualities) {
        let best: { blob: Blob; mime: string; ext: 'webp' | 'jpg' } | null = null;
        for (const fmt of mimes) {
          const blob = await canvasToBlob(canvas, fmt.mime, q);
          if (blob && blob.size > 0 && blob.size <= maxBytes) {
            if (!best || blob.size < best.blob.size) {
              best = { blob, mime: fmt.mime, ext: fmt.ext };
            }
          }
        }
        if (best) {
          const out = new File([best.blob], renameExt(file.name, best.ext), { type: best.mime });
          return {
            file: out,
            originalBytes: file.size,
            compressedBytes: out.size,
            wasCompressed: true,
          };
        }
      }
    }

    throw new Error(
      'Ảnh vượt quá 500KB và không thể nén thêm mà vẫn giữ đủ độ rõ để đọc. Vui lòng chọn ảnh khác hoặc chia nhỏ minh chứng.',
    );
  } finally {
    loaded.cleanup();
  }
}
