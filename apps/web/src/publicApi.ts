// Client cho API cong khai /api/public (khong can dang nhap). Dac ta 3.3, 4, 7.
// Ma thiet bi: cookie httpOnly la chinh; ban sao trong localStorage gui lai qua header khi cookie bi xoa (server van kiem chu ky).

const DEVICE_KEY = 'tdc_device_token';

export class PublicError extends Error {
  constructor(public status: number, public code: string, message: string, public body?: any) {
    super(message);
  }
}

export interface Faculty {
  id: string;
  name: string;
  code: string;
}

export interface Ticket {
  id: string;
  mssv: string;
  fullName: string;
  email: string | null;
  facultyUnitId: string;
  checkinAt: string;
  checkoutAt: string | null;
  timeliness: 'ON_TIME' | 'LATE';
  confirmCode: string;
  editsLeft: number;
  canEdit: boolean;
}

export interface TokenInfo {
  event: {
    title: string;
    description: string | null;
    locationName: string | null;
    startAt: string;
    endAt: string;
    checkinOpenAt: string;
    checkinCloseAt: string;
    requiresGps: boolean;
    requireCheckout: boolean;
  };
  purpose: 'CHECKIN' | 'CHECKOUT';
  state: 'OPEN' | 'NOT_YET' | 'CLOSED' | 'NOT_AVAILABLE';
  verifyCodeRequired: boolean;
  appeal: { open: boolean; deadlineAt: string };
  mssvRegex: string;
  attendance: Ticket | null;
  prefill: { mssv: string; fullName: string; facultyUnitId: string; email: string | null } | null;
  deviceToken: string;
}

export interface Position {
  lat: number;
  lng: number;
  accuracyM: number;
}

function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  const stored = localStorage.getItem(DEVICE_KEY);
  if (stored) headers['x-device-token'] = stored;
  return headers;
}

async function sendPublic(path: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(`/api/public${path}`, init);
  } catch {
    throw new PublicError(0, 'NETWORK', 'Mất kết nối mạng. Hãy kiểm tra mạng rồi bấm thử lại.');
  }
}

async function parsePublicJson<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new PublicError(res.status, data?.code ?? 'ERROR', data?.message ?? 'Có lỗi xảy ra, vui lòng thử lại.', data);
  return data as T;
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers = authHeaders();
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await sendPublic(path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return parsePublicJson<T>(res);
}

async function callForm<T>(method: string, path: string, form: FormData, extraHeaders?: Record<string, string>): Promise<T> {
  const headers = { ...authHeaders(), ...(extraHeaders ?? {}) };
  const res = await sendPublic(path, { method, headers, body: form });
  return parsePublicJson<T>(res);
}

export async function loadToken(token: string): Promise<TokenInfo> {
  const info = await call<TokenInfo>('GET', `/events/by-token/${encodeURIComponent(token)}`);
  localStorage.setItem(DEVICE_KEY, info.deviceToken);
  return info;
}

export const loadFaculties = () => call<Faculty[]>('GET', '/units');

export interface CheckinInput {
  token: string;
  idempotencyKey: string;
  mssv: string;
  fullName: string;
  facultyUnitId: string;
  email?: string;
  lat?: number;
  lng?: number;
  accuracyM?: number;
}

export const checkin = (input: CheckinInput) => call<{ attendance: Ticket }>('POST', '/checkin', input);

export const checkout = (input: { token: string; idempotencyKey: string; verifyCode?: string } & Partial<Position>) =>
  call<{ attendance: Ticket }>('POST', '/checkout', input);

export const editTicket = (id: string, body: Record<string, unknown>) => call<{ attendance: Ticket }>('PATCH', `/attendances/${id}`, body);

// uuid v4: crypto.randomUUID chi co o ngu canh bao mat (https / localhost), nen tu dung getRandomValues
export function uuid4(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

// Chi goi khi sinh vien bam diem danh (dac ta 8.7: chi xin quyen vi tri luc can)
export function getPosition(): Promise<Position> {
  return new Promise((resolve, reject) => {
    const fail = (code: string, msg: string) => reject(new PublicError(0, code, msg));
    if (!navigator.geolocation) {
      return fail('GPS_UNSUPPORTED', 'Thiết bị không hỗ trợ định vị. Hãy dùng điện thoại và mở bằng liên kết https.');
    }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracyM: p.coords.accuracy }),
      (e) =>
        e.code === e.PERMISSION_DENIED
          ? fail('GPS_DENIED', 'Bạn chưa cho phép truy cập vị trí. Hãy bật quyền vị trí cho trình duyệt (Cài đặt → Quyền riêng tư → Vị trí) rồi thử lại.')
          : fail('GPS_UNAVAILABLE', 'Không lấy được vị trí. Hãy bật GPS, ra nơi thoáng rồi thử lại.'),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  });
}

export type AppealType = 'WRONG_INFO' | 'NO_CHECKIN' | 'PROXY_CHECKIN' | 'DUPLICATE_MSSV';

export interface MyAppeal {
  id: string;
  type: AppealType;
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED';
  deadlineAt: string;
  createdAt: string;
  resolutionNote: string | null;
  eventTitle?: string;
}

export interface AppealInput {
  token: string;
  idempotencyKey: string;
  type: AppealType;
  content: string;
  mssv?: string;
  fullName?: string;
  facultyUnitId?: string;
}

export const sendAppeal = (input: AppealInput) => call<MyAppeal>('POST', '/appeals', input);
export const myAppeals = () => call<{ items: MyAppeal[] }>('GET', '/me/appeals');

// ---------- tra cuu lich su (P06) ----------

export interface HistoryItem {
  eventTitle: string;
  eventStartAt: string;
  checkinAt: string;
  checkoutAt: string | null;
  timeliness: 'ON_TIME' | 'LATE';
  // false = luot do thiet bi KHAC diem danh cho MSSV dang gan voi may nay (dau hieu bi diem danh ho)
  viaThisDevice: boolean;
  confirmCode: string | null;
}

export const myHistory = () => call<{ items: HistoryItem[] }>('GET', '/me/history');

// ---------- Cong sinh vien Tuyen duong (/api/public/honors/* - schema M1 10 bang) ----------

export type HonorApplicationStatus = 'DRAFT' | 'SUBMITTED' | 'FACULTY_REVIEWED' | 'NEEDS_INFO' | 'APPROVED' | 'REJECTED';
export type CriterionReviewStatus = 'PENDING' | 'PASSED' | 'FAILED' | 'NEEDS_INFO';

export interface PublicHonorCriterion {
  id: string;
  sortOrder: number;
  name: string;
  description: string | null;
  isRequired: boolean;
  isHard: boolean;
  maxFiles: number;
}

export interface PublicHonorTitle {
  id: string;
  academicYearId: string;
  academicYearName: string | null;
  code: string;
  name: string;
  description: string | null;
  submissionOpenAt: string | null;
  submissionCloseAt: string | null;
  reviewCloseAt: string | null;
  isLocked: boolean;
  criteria: PublicHonorCriterion[];
}

export interface PublicHonorEvidenceFile {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

export interface PublicHonorCriterionEntry {
  id: string;
  content: string;
  achievedPeriod: string;
  confirmingUnit: string;
  note: string | null;
  reviewStatus: CriterionReviewStatus;
  reviewNote: string | null;
  reviewedAt: string | null;
  evidences: PublicHonorEvidenceFile[];
}

export interface PublicHonorApplicationCriterion {
  criterionId: string;
  sortOrder: number;
  name: string;
  description: string | null;
  isRequired: boolean;
  isHard: boolean;
  maxFiles: number;
  entry: PublicHonorCriterionEntry | null;
}

export interface PublicHonorApplication {
  id: string;
  titleId: string;
  titleCode: string;
  titleName: string;
  academicYearName: string | null;
  isLocked: boolean;
  submissionCloseAt: string | null;
  mssv: string;
  fullName: string;
  className: string;
  facultyUnitId: string;
  facultyName: string | null;
  status: HonorApplicationStatus;
  submittedAt: string | null;
  reviewedAt: string | null;
  decisionNote: string | null;
  criteria: PublicHonorApplicationCriterion[];
}

export interface HonorCriterionEntryInput {
  criterionId: string;
  content: string;
  achievedPeriod: string;
  confirmingUnit: string;
  note?: string;
}

export interface HonorApplyInput {
  titleId: string;
  mssv: string;
  fullName: string;
  className?: string;
  facultyUnitId: string;
  accessCode?: string;
  criteria?: HonorCriterionEntryInput[];
}

export interface HonorApplyResult {
  application: PublicHonorApplication;
  accessCode: string | null;
  hasExistingAccessCode: boolean;
}

export interface HonorAuth {
  mssv: string;
  accessCode: string;
}

export const listOpenHonors = () => call<PublicHonorTitle[]>('GET', '/honors');

export const applyHonorApplication = (input: HonorApplyInput) =>
  call<HonorApplyResult>('POST', '/honors/applications', input);

export const lookupHonorApplications = (mssv: string, accessCode: string) =>
  call<{ mssv: string; applications: PublicHonorApplication[] }>('POST', '/honors/lookup', { mssv, accessCode });

export const supplementHonorCriterion = (
  applicationId: string,
  criterionId: string,
  input: HonorAuth & { content: string; achievedPeriod: string; confirmingUnit: string; note?: string },
) =>
  call<{ application: PublicHonorApplication }>(
    'PATCH',
    `/honors/applications/${encodeURIComponent(applicationId)}/criteria/${encodeURIComponent(criterionId)}`,
    input,
  );

export function uploadHonorEvidence(
  applicationId: string,
  criterionId: string,
  file: File,
  auth: HonorAuth,
  entry?: { content: string; achievedPeriod: string; confirmingUnit: string; note?: string },
): Promise<PublicHonorEvidenceFile> {
  const form = new FormData();
  form.append('file', file);
  form.append('mssv', auth.mssv);
  form.append('accessCode', auth.accessCode);
  if (entry) {
    form.append('content', entry.content);
    form.append('achievedPeriod', entry.achievedPeriod);
    form.append('confirmingUnit', entry.confirmingUnit);
    if (entry.note) form.append('note', entry.note);
  }
  return callForm<PublicHonorEvidenceFile>(
    'POST',
    `/honors/applications/${encodeURIComponent(applicationId)}/criteria/${encodeURIComponent(criterionId)}/evidence`,
    form,
  );
}

export function replaceHonorEvidence(fileId: string, file: File, auth: HonorAuth): Promise<PublicHonorEvidenceFile> {
  const form = new FormData();
  form.append('file', file);
  form.append('mssv', auth.mssv);
  form.append('accessCode', auth.accessCode);
  return callForm<PublicHonorEvidenceFile>('POST', `/honors/evidence/${encodeURIComponent(fileId)}/replace`, form);
}

export const deleteHonorEvidence = (fileId: string, auth: HonorAuth) =>
  call<void>('DELETE', `/honors/evidence/${encodeURIComponent(fileId)}`, auth);

export async function fetchHonorEvidenceBlob(fileId: string, auth: HonorAuth): Promise<Blob> {
  const headers = {
    ...authHeaders(),
    'x-honor-mssv': auth.mssv,
    'x-honor-access-code': auth.accessCode,
  };
  const res = await sendPublic(`/honors/evidence/${encodeURIComponent(fileId)}`, { method: 'GET', headers });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new PublicError(res.status, data?.code ?? 'ERROR', data?.message ?? 'Không tải được ảnh minh chứng.', data);
  }
  return res.blob();
}

