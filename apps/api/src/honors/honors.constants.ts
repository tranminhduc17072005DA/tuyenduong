// Hang so nghiep vu va bao mat cho tinh nang Tuyen duong (CN 2.1, 2.2, 2.3)
export const ACCESS_CODE_LEN = 8;
// Bo ky tu tranh nham lan (bo 0, O, 1, I)
export const ACCESS_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ACCESS_CODE_RE = /^[A-Z0-9]{8}$/;
export const ACCESS_CODE_MAX_FAILS = 5;
export const ACCESS_CODE_LOCK_MS = 15 * 60_000;

export const MAX_EVIDENCE_BYTES = 500 * 1024; // 500KB = 512000 bytes
export const MAX_EVIDENCE_PIXELS = 12_000_000;
export const ADMIN_EVIDENCE_UPLOAD_LIMITS = {
  fileSize: MAX_EVIDENCE_BYTES,
  files: 1,
  fields: 0,
  fieldSize: 8 * 1024,
  parts: 1,
};
export const PUBLIC_EVIDENCE_UPLOAD_LIMITS = {
  fileSize: MAX_EVIDENCE_BYTES,
  files: 1,
  fields: 6,
  fieldSize: 8 * 1024,
  parts: 7,
};
export const DEFAULT_MAX_FILES_PER_CRITERION = 5;
