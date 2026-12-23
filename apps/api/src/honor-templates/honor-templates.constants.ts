// Hang so cua mau thiet ke vinh danh dung chung (CN 4.1)
export const TEMPLATE_TYPES = [
  "CERTIFICATE",
  "AVATAR_FRAME",
  "BANNER",
  "ROSTER_POSTER",
] as const;
export type HonorTemplateType = (typeof TEMPLATE_TYPES)[number];

// Bo cuc chuan: Chan dung 4:5, Vuong 1:1, Ngang 16:9, A4 in an
export const TEMPLATE_LAYOUTS = [
  "PORTRAIT_4_5",
  "SQUARE_1_1",
  "LANDSCAPE_16_9",
  "A4_PRINT",
] as const;
export type HonorTemplateLayout = (typeof TEMPLATE_LAYOUTS)[number];

export const TEMPLATE_STATUSES = ["DRAFT", "ACTIVE"] as const;
export type HonorTemplateStatus = (typeof TEMPLATE_STATUSES)[number];

// [BM] font chi duoc chon trong danh sach co san tren may chu (assets/fonts), khong nhan ten tuy y.
// TODO(hoi anh phu trach): them font nao nua? Font phai ho tro day du dau tieng Viet.
export const TEMPLATE_FONTS = ["OpenSans"] as const;

// PDFKit embed PNG/JPEG; anh nen toi da 500KB, KHONG nhan SVG/WebP
export const MAX_BACKGROUND_BYTES = 500 * 1024;
export const BACKGROUND_MIMES = ["image/png", "image/jpeg"] as const;
