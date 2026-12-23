import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HonorApplicationDetail as DetailDto, HonorTemplateView } from './api';

const calls: Array<{ fn: string; args: unknown[] }> = [];
let role: 'SCHOOL_ADMIN' | 'FACULTY_MANAGER' = 'SCHOOL_ADMIN';
let mockApp: DetailDto;
let onApi: ((method: string, path: string, body?: unknown) => Promise<unknown>) | null = null;
let onApiForm: ((method: string, path: string, form: FormData) => Promise<unknown>) | null = null;
let onApiBlob: ((method: string, path: string, body?: unknown) => Promise<Blob>) | null = null;
let mockCertificateTemplates: HonorTemplateView[] = [];
let mockPublications: Array<Record<string, unknown>> = [];

vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  api: (method: string, path: string, body?: unknown) => {
    calls.push({ fn: 'api', args: [method, path, body] });
    if (method === 'GET' && path.startsWith('/admin/honor-templates?')) {
      return Promise.resolve({ items: mockCertificateTemplates, total: mockCertificateTemplates.length, page: 1, limit: 100 });
    }
    if (method === 'GET' && path.endsWith('/publications')) return Promise.resolve(mockPublications);
    if (onApi) return onApi(method, path, body);
    return Promise.resolve(undefined);
  },
  apiForm: (method: string, path: string, form: FormData) => {
    calls.push({ fn: 'apiForm', args: [method, path, form] });
    if (onApiForm) return onApiForm(method, path, form);
    return Promise.resolve({});
  },
  fetchBlobUrl: (path: string) => {
    calls.push({ fn: 'fetchBlobUrl', args: [path] });
    return Promise.resolve(`blob:mock${path}`);
  },
  apiBlob: (method: string, path: string, body?: unknown) => {
    calls.push({ fn: 'apiBlob', args: [method, path, body] });
    return onApiBlob?.(method, path, body) ?? Promise.resolve(new Blob(['certificate']));
  },
}));

vi.mock('./auth', () => ({
  useAuth: () => ({ user: { id: 'u1', email: 'admin@tdc.edu.vn', fullName: 'Cán bộ Đoàn', role, unitId: 'unit-1', mustChangePassword: false } }),
}));

const { ApiError } = await import('./api');
const { HonorApplications } = await import('./pages/HonorApplications');
const { HonorApplicationDetail } = await import('./pages/HonorApplicationDetail');
const { Notifications } = await import('./pages/Notifications');

function makeApp(overrides: Partial<DetailDto> = {}): DetailDto {
  return {
    id: 'app-1',
    titleId: 'h-1',
    titleCode: 'SV5T',
    titleName: 'Sinh viên 5 tốt',
    academicYearName: '2025-2026',
    isLocked: false,
    submissionCloseAt: '2026-12-30T16:59:59Z',
    reviewCloseAt: null,
    profileId: 'prof-1',
    mssv: '24211TM0001',
    fullName: 'Nguyễn Minh An',
    className: 'CD24TT1',
    facultyUnitId: 'fac-cntt',
    facultyName: 'Khoa CNTT',
    status: 'SUBMITTED',
    submittedAt: '2026-12-10T02:00:00Z',
    facultyReviewedAt: null,
    facultyNote: null,
    reviewedAt: null,
    decisionNote: null,
    honorHighlight: 'Thành tích học tập và rèn luyện xuất sắc',
    hasAccessCode: true,
    accessCodeLockedUntil: null,
    studentReference: {
      foundInAttendance: true,
      profileLocked: false,
      mergedInto: null,
      attendanceCount: 4,
      totalDrl: 18,
      flagCount: 3,
      flags: [
        { code: 'DUPLICATE_MSSV', count: 2 },
        { code: 'GPS_OUTSIDE', count: 1 },
      ],
    },
    criteria: [
      {
        criterionId: 'c1',
        sortOrder: 1,
        name: 'Đạo đức tốt',
        description: 'Điểm rèn luyện >= 80',
        isRequired: true,
        isHard: true,
        maxFiles: 5,
        entry: {
          id: 'e1',
          content: 'Đạt ĐRL 92 điểm HK1',
          achievedPeriod: 'Học kỳ 1 2025-2026',
          confirmingUnit: 'Khoa CNTT',
          note: null,
          reviewStatus: 'PENDING',
          reviewNote: null,
          reviewedAt: null,
          evidences: [
            {
              id: 'ev1',
              fileId: 'f1',
              originalName: 'bang-diem-drl.jpg',
              mimeType: 'image/jpeg',
              sizeBytes: 120_000,
              logicalPath: '24211TM0001/2025-2026/SV5T/tc-1/1.jpg',
              uploadedBy: null,
              createdAt: '2026-12-10T02:01:00Z',
            },
          ],
        },
      },
      {
        criterionId: 'c2',
        sortOrder: 2,
        name: 'Tình nguyện tốt',
        description: null,
        isRequired: true,
        isHard: false,
        maxFiles: 3,
        entry: null,
      },
    ],
    logs: [
      {
        id: 'l1',
        criterionId: null,
        actorId: null,
        actorType: 'STUDENT',
        actorName: null,
        fromStatus: null,
        toStatus: 'SUBMITTED',
        comment: 'Sinh viên nộp hồ sơ trực tuyến',
        createdAt: '2026-12-10T02:00:00Z',
      },
      {
        id: 'l2',
        criterionId: 'c1',
        actorId: 'u2',
        actorType: 'ADMIN',
        actorName: 'Trưởng khoa CNTT',
        fromStatus: 'PENDING',
        toStatus: 'NEEDS_INFO',
        comment: 'Cần bổ sung dấu xác nhận của Khoa',
        createdAt: '2026-12-11T03:00:00Z',
      },
    ],
    ...overrides,
  };
}

describe('Quan tri xet duyet ho so tuyen duong - Schema M1 (CN 2.2 & 2.3)', () => {
  beforeEach(() => {
    calls.length = 0;
    role = 'SCHOOL_ADMIN';
    mockApp = makeApp();
    onApiForm = null;
    onApiBlob = null;
    mockCertificateTemplates = [];
    mockPublications = [];
    onApi = async (method, path, body) => {
      if (method === 'GET' && path === '/admin/honors') {
        return [{
          id: 'h-1', academicYearId: 'y1', academicYearName: '2025-2026', code: 'SV5T',
          name: 'Sinh viên 5 tốt', description: null, submissionOpenAt: '2026-12-01T00:00:00Z',
          submissionCloseAt: '2026-12-30T16:59:59Z', reviewCloseAt: null, isLocked: false, lockedAt: null, criteria: [],
        }];
      }
      if (method === 'GET' && path.startsWith('/admin/units')) {
        return { items: [{ id: 'fac-cntt', name: 'Khoa CNTT', code: 'CNTT', type: 'FACULTY' }], total: 1, page: 1, limit: 100 };
      }
      if (method === 'GET' && path.startsWith('/admin/honors/applications?')) {
        return {
          items: [{
            id: 'app-1', titleId: 'h-1', titleCode: 'SV5T', titleName: 'Sinh viên 5 tốt', academicYearName: '2025-2026', isLocked: false,
            mssv: '24211TM0001', fullName: 'Nguyễn Minh An', className: 'CD24TT1', facultyUnitId: 'fac-cntt', facultyName: 'Khoa CNTT',
            status: 'SUBMITTED', submittedAt: '2026-12-10T02:00:00Z', reviewedAt: null, honorHighlight: 'Thành tích xuất sắc', createdAt: '2026-12-10T02:00:00Z',
          }],
          total: 1, page: 1, limit: 20,
        };
      }
      if (method === 'GET' && path === '/admin/honors/applications/app-1') return mockApp;
      if (method === 'POST' && path.endsWith('/review')) {
        const b = body as { status: 'PASSED' | 'FAILED' | 'NEEDS_INFO'; reviewNote?: string };
        mockApp = {
          ...mockApp,
          status: b.status === 'NEEDS_INFO' ? 'NEEDS_INFO' : 'SUBMITTED',
          criteria: mockApp.criteria.map((c) => (c.criterionId === 'c1' && c.entry
            ? { ...c, entry: { ...c.entry, reviewStatus: b.status, reviewNote: b.reviewNote ?? null, reviewedAt: '2026-12-12T01:00:00Z' } }
            : c)),
        };
        return mockApp;
      }
      if (method === 'POST' && path.endsWith('/faculty-review')) {
        const b = body as { result: string; note?: string };
        mockApp = {
          ...mockApp,
          status: b.result === 'NEEDS_INFO' ? 'NEEDS_INFO' : 'FACULTY_REVIEWED',
          facultyReviewedAt: '2026-12-12T04:00:00Z',
          facultyNote: b.note ?? null,
        };
        return mockApp;
      }
      if (method === 'PATCH' && path.endsWith('/highlight')) {
        const b = body as { honorHighlight: string | null };
        mockApp = { ...mockApp, honorHighlight: b.honorHighlight };
        return mockApp;
      }
      if (method === 'POST' && path.endsWith('/decide')) {
        const b = body as { decision: 'APPROVED' | 'REJECTED' | 'NEEDS_INFO'; note?: string; honorHighlight?: string | null };
        mockApp = {
          ...mockApp,
          status: b.decision,
          reviewedAt: '2026-12-12T06:00:00Z',
          decisionNote: b.note ?? null,
          honorHighlight: b.honorHighlight ?? mockApp.honorHighlight,
        };
        return mockApp;
      }
      if (method === 'POST' && path.includes('/reissue-access-code')) {
        return { mssv: '24211TM0001', accessCode: 'K7M9P2Q4' };
      }
      return {};
    };
  });

  function renderDetail() {
    return render(
      <MemoryRouter initialEntries={['/tuyen-duong/ho-so/app-1']}>
        <Routes>
          <Route path="/tuyen-duong/ho-so/:id" element={<HonorApplicationDetail />} />
        </Routes>
      </MemoryRouter>,
    );
  }

  it('danh sach /tuyen-duong tai va loc ho so 6 trang thai, co lien ket sang chi tiet xet duyet', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/tuyen-duong']}>
        <Routes>
          <Route path="/tuyen-duong" element={<HonorApplications />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText('Nguyễn Minh An')).toBeInTheDocument();
    expect(screen.getByText(/Lớp CD24TT1/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Xét duyệt' })).toHaveAttribute('href', '/tuyen-duong/ho-so/app-1');

    await user.selectOptions(screen.getByLabelText('Trạng thái'), 'NEEDS_INFO');
    await waitFor(() => expect(calls.some((c) => c.fn === 'api' && String(c.args[1]).includes('status=NEEDS_INFO'))).toBe(true));
  });

  it('hien doi chieu DRL, co canh bao, stepper, lich su va xem / tai / xoa anh minh chung qua lightbox', async () => {
    const user = userEvent.setup();
    renderDetail();
    expect(await screen.findByRole('heading', { name: /Nguyễn Minh An/ })).toBeInTheDocument();
    expect(screen.getByText('Đã duyệt: 4 sự kiện')).toBeInTheDocument();
    expect(screen.getByText('Tổng ĐRL: 18 điểm')).toBeInTheDocument();
    expect(screen.getByText(/Trùng MSSV × 2/)).toBeInTheDocument();
    expect(screen.getByText(/Ngoài vùng GPS × 1/)).toBeInTheDocument();
    expect(screen.getByText(/Trưởng khoa CNTT/)).toBeInTheDocument();
    expect(screen.getByText('Cần bổ sung dấu xác nhận của Khoa')).toBeInTheDocument();

    const zoomBtn = await screen.findByRole('button', { name: 'Phóng to bang-diem-drl.jpg' });
    await waitFor(() => expect(zoomBtn).not.toBeDisabled());
    await user.click(zoomBtn);
    const lb = screen.getByRole('dialog', { name: 'Xem ảnh bang-diem-drl.jpg' });
    expect(within(lb).getByRole('img', { name: 'bang-diem-drl.jpg' })).toHaveAttribute('src', 'blob:mock/admin/honors/evidence/ev1');
    await user.click(within(lb).getByRole('button', { name: 'Đóng' }));
    expect(screen.queryByRole('dialog', { name: 'Xem ảnh bang-diem-drl.jpg' })).toBeNull();

    const tc1 = screen.getByRole('region', { name: 'Tiêu chí TC1' });
    const fileInput = within(tc1).getByLabelText('+ Tải ảnh') as HTMLInputElement;
    await user.upload(fileInput, new File(['abc'], 'minh-chung-moi.jpg', { type: 'image/jpeg' }));
    await waitFor(() => expect(calls.some((c) => c.fn === 'apiForm' && c.args[1] === '/admin/honors/applications/app-1/criteria/c1/evidence')).toBe(true));

    await user.click(within(tc1).getByRole('button', { name: 'Xóa ảnh' }));
    await waitFor(() => expect(calls.some((c) => c.fn === 'api' && c.args[0] === 'DELETE' && c.args[1] === '/admin/honors/evidence/ev1')).toBe(true));
  });

  it('cham 3 trang thai tieu chi, bat buoc nhan xet khi Bo sung / Chua dat', async () => {
    const user = userEvent.setup();
    renderDetail();
    const tc1 = await screen.findByRole('region', { name: 'Tiêu chí TC1' });

    await user.click(within(tc1).getByRole('button', { name: 'Bổ sung thông tin' }));
    await user.click(within(tc1).getByRole('button', { name: 'Lưu đánh giá' }));
    expect(within(tc1).getByRole('alert')).toHaveTextContent('Cần nhập nhận xét');
    expect(calls.some((c) => String(c.args[1]).includes('/review'))).toBe(false);

    await user.type(within(tc1).getByLabelText(/Nhận xét tiêu chí/), 'Ảnh bị mờ góc phải');
    await user.click(within(tc1).getByRole('button', { name: 'Lưu đánh giá' }));
    await waitFor(() => expect(calls).toContainEqual({
      fn: 'api',
      args: ['POST', '/admin/honors/applications/app-1/criteria/c1/review', { status: 'NEEDS_INFO', reviewNote: 'Ảnh bị mờ góc phải' }],
    }));

    await user.click(within(tc1).getByRole('button', { name: 'Đạt' }));
    await user.click(within(tc1).getByRole('button', { name: 'Lưu đánh giá' }));
    await waitFor(() => expect(calls).toContainEqual({
      fn: 'api',
      args: ['POST', '/admin/honors/applications/app-1/criteria/c1/review', { status: 'PASSED', reviewNote: 'Ảnh bị mờ góc phải' }],
    }));
  });

  it('cap nhat Noi dung vinh danh, Khoa ra soat, Doan truong chot (gom loi tieu chi cung) & cap lai ma truy cap', async () => {
    const user = userEvent.setup();
    const prevDecide = onApi;
    onApi = async (method, path, body) => {
      if (method === 'POST' && path.endsWith('/decide') && (body as { decision: string }).decision === 'APPROVED' && mockApp.criteria[0].entry?.reviewStatus !== 'PASSED') {
        throw new ApiError(409, 'REQUIRED_CRITERIA_NOT_PASSED', 'Chưa đạt đủ điều kiện tiêu chí cứng.');
      }
      return prevDecide!(method, path, body);
    };

    renderDetail();
    expect(await screen.findByRole('heading', { name: /Nguyễn Minh An/ })).toBeInTheDocument();

    const highlightInput = screen.getByLabelText('Nội dung vinh danh');
    await user.clear(highlightInput);
    await user.type(highlightInput, 'SV5T cấp Trường - Gương thanh niên tiên tiến');
    await user.click(screen.getByRole('button', { name: 'Lưu nội dung vinh danh' }));
    await waitFor(() => expect(calls).toContainEqual({
      fn: 'api',
      args: ['PATCH', '/admin/honors/applications/app-1/highlight', { honorHighlight: 'SV5T cấp Trường - Gương thanh niên tiên tiến' }],
    }));
    expect(await screen.findByText('Đã lưu nội dung vinh danh.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Khoa rà soát' }));
    const fDlg = screen.getByRole('dialog', { name: 'Khoa rà soát hồ sơ' });
    await user.click(within(fDlg).getByLabelText('Yêu cầu bổ sung thông tin'));
    await user.type(within(fDlg).getByLabelText(/Ghi chú rà soát/), 'Cần bổ sung bảng điểm có mộc');
    await user.click(within(fDlg).getByRole('button', { name: 'Gửi kết quả rà soát' }));
    await waitFor(() => expect(calls).toContainEqual({
      fn: 'api',
      args: ['POST', '/admin/honors/applications/app-1/faculty-review', { result: 'NEEDS_INFO', note: 'Cần bổ sung bảng điểm có mộc' }],
    }));

    await user.click(screen.getByRole('button', { name: 'Đoàn trường chốt' }));
    const dDlg = screen.getByRole('dialog', { name: /Đoàn trường xét duyệt/ });
    await user.click(within(dDlg).getByLabelText(/Đạt — Công nhận/));
    expect(within(dDlg).getByText(/Còn 1 tiêu chí cứng chưa đạt/)).toBeInTheDocument();
    await user.click(within(dDlg).getByRole('button', { name: 'Xác nhận quyết định' }));
    expect(await within(dDlg).findByRole('alert')).toHaveTextContent('Chưa đạt đủ điều kiện tiêu chí cứng.');
    await user.click(within(dDlg).getByRole('button', { name: 'Hủy' }));

    const tc1 = screen.getByRole('region', { name: 'Tiêu chí TC1' });
    await user.click(within(tc1).getByRole('button', { name: 'Đạt' }));
    await user.click(within(tc1).getByRole('button', { name: 'Lưu đánh giá' }));
    await waitFor(() => expect(screen.getByText('Tiêu chí cứng đạt: 1/1')).toBeInTheDocument());

    let notifChangedCount = 0;
    const onNotifChanged = () => { notifChangedCount += 1; };
    window.addEventListener('notifications-changed', onNotifChanged);
    try {
      await user.click(screen.getByRole('button', { name: 'Đoàn trường chốt' }));
      const dDlg2 = screen.getByRole('dialog', { name: /Đoàn trường xét duyệt/ });
      await user.click(within(dDlg2).getByRole('button', { name: 'Xác nhận quyết định' }));
      await waitFor(() => expect(calls).toContainEqual({
        fn: 'api',
        args: ['POST', '/admin/honors/applications/app-1/decide', { decision: 'APPROVED', honorHighlight: 'SV5T cấp Trường - Gương thanh niên tiên tiến' }],
      }));
      expect(notifChangedCount).toBeGreaterThanOrEqual(1);
    } finally {
      window.removeEventListener('notifications-changed', onNotifChanged);
    }

    await user.click(screen.getByRole('button', { name: 'Cấp lại mã truy cập' }));
    const rDlg = screen.getByRole('dialog', { name: 'Cấp lại mã truy cập cho 24211TM0001' });
    await user.type(within(rDlg).getByRole('textbox'), 'Sinh viên làm mất mã cũ');
    await user.click(within(rDlg).getByRole('button', { name: 'Cấp lại mã' }));
    expect(await screen.findByText('K7M9P2Q4')).toBeInTheDocument();
  });

  it('FACULTY_MANAGER khong thay nut Doan truong chot, Cap lai ma truy cap va o sua Noi dung vinh danh', async () => {
    role = 'FACULTY_MANAGER';
    renderDetail();
    expect(await screen.findByRole('heading', { name: /Nguyễn Minh An/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Khoa rà soát' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Đoàn trường chốt' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cấp lại mã truy cập' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Lưu nội dung vinh danh' })).toBeNull();
  });

  it('phat hanh va tai lai ban chung nhan da luu cho ho so da duyet', async () => {
    const user = userEvent.setup();
    mockApp = makeApp({ status: 'APPROVED' });
    mockCertificateTemplates = [{
      id: 'template-1',
      name: 'Giấy chứng nhận A4',
      type: 'CERTIFICATE',
      layout: 'A4_PRINT',
      status: 'ACTIVE',
      hasBackground: false,
      background: null,
      config: {} as HonorTemplateView['config'],
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    }];
    mockPublications = [{
      id: 'publication-1',
      templateId: 'template-1',
      templateName: 'Giấy chứng nhận A4',
      format: 'PDF',
      studentCount: 1,
      sizeBytes: 1200,
      mimeType: 'application/pdf',
      sha256: 'a'.repeat(64),
      createdBy: 'admin-1',
      createdAt: '2026-01-02T00:00:00Z',
    }];
    onApiBlob = async () => new Blob(['certificate']);
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const createObjectUrl = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
    const revokeObjectUrl = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: () => 'blob:certificate' });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: () => {} });

    try {
      renderDetail();
      expect(await screen.findByRole('heading', { name: 'Chứng nhận tuyên dương' })).toBeInTheDocument();
      await waitFor(() => expect(screen.getByRole('button', { name: 'Phát hành & tải chứng nhận' })).toBeEnabled());
      await user.click(screen.getByRole('button', { name: 'Phát hành & tải chứng nhận' }));
      await waitFor(() => expect(calls).toContainEqual({
        fn: 'apiBlob',
        args: ['POST', '/admin/honors/applications/app-1/publications', { templateId: 'template-1', format: 'PDF' }],
      }));
      expect(await screen.findByText('Đã phát hành và lưu chứng nhận.')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Tải bản đã lưu' }));
      expect(calls).toContainEqual({
        fn: 'fetchBlobUrl',
        args: ['/admin/honors/publications/publication-1/download'],
      });
      expect(anchorClick).toHaveBeenCalledTimes(2);
    } finally {
      anchorClick.mockRestore();
      if (createObjectUrl) Object.defineProperty(URL, 'createObjectURL', createObjectUrl);
      else delete (URL as unknown as { createObjectURL?: unknown }).createObjectURL;
      if (revokeObjectUrl) Object.defineProperty(URL, 'revokeObjectURL', revokeObjectUrl);
      else delete (URL as unknown as { revokeObjectURL?: unknown }).revokeObjectURL;
    }
  });

  it('thong bao honor_application dan toi /tuyen-duong/ho-so/:id', async () => {
    const user = userEvent.setup();
    onApi = async (method, path) => {
      if (method === 'GET' && path.startsWith('/admin/notifications')) {
        return {
          items: [{
            id: 'n1',
            type: 'HONOR_APP_SUBMITTED',
            message: 'Hồ sơ tuyên dương mới: Nguyễn Minh An (24211TM0001)',
            entityType: 'honor_application',
            entityId: 'app-1',
            read: false,
            createdAt: '2026-12-10T02:00:00Z',
          }],
          total: 1, page: 1, limit: 20, unread: 1,
        };
      }
      return {};
    };
    render(
      <MemoryRouter initialEntries={['/thong-bao']}>
        <Routes>
          <Route path="/thong-bao" element={<Notifications />} />
          <Route path="/tuyen-duong/ho-so/:id" element={<div data-testid="dest">Màn duyệt tuyên dương</div>} />
        </Routes>
      </MemoryRouter>,
    );
    await user.click(await screen.findByText(/Hồ sơ tuyên dương mới/));
    expect(await screen.findByTestId('dest')).toBeInTheDocument();
    expect(calls).toContainEqual({ fn: 'api', args: ['POST', '/admin/notifications/n1/read', undefined] });
  });
});
