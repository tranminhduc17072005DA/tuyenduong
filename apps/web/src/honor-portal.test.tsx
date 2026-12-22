import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicHonorApplication, PublicHonorTitle } from './publicApi';

vi.mock('./auth', () => ({ useAuth: () => ({ user: null, loading: false, setUser: vi.fn() }) }));

const apiCalls: Array<[string, ...unknown[]]> = [];

const openTitles: PublicHonorTitle[] = [
  {
    id: 'h1',
    academicYearId: 'y1',
    academicYearName: '2025-2026',
    code: 'SV5T',
    name: 'Sinh viên 5 Tốt',
    description: 'Danh hiệu cấp trường',
    submissionOpenAt: '2026-10-01T00:00:00Z',
    submissionCloseAt: '2026-12-30T16:59:59Z',
    reviewCloseAt: null,
    isLocked: false,
    criteria: [
      {
        id: 'c1',
        sortOrder: 1,
        name: 'Học tập tốt',
        description: 'GPA >= 3.2',
        isRequired: true,
        isHard: true,
        maxFiles: 5,
      },
      {
        id: 'c2',
        sortOrder: 2,
        name: 'Tình nguyện tốt',
        description: 'Ít nhất 3 ngày tình nguyện',
        isRequired: false,
        isHard: false,
        maxFiles: 3,
      },
    ],
  },
];

let lookupResult: PublicHonorApplication[] = [];
const applyReply = async () => ({
  application: {
    id: 'app1',
    titleId: 'h1',
    titleCode: 'SV5T',
    titleName: 'Sinh viên 5 Tốt',
    academicYearName: '2025-2026',
    isLocked: false,
    submissionCloseAt: '2026-12-30T16:59:59Z',
    mssv: '24211TM1152',
    fullName: 'Nguyễn Hồ Tuấn Tài',
    className: 'CD24TT1',
    facultyUnitId: 'f1',
    facultyName: 'Khoa CNTT',
    status: 'SUBMITTED' as const,
    submittedAt: '2026-12-15T03:00:00Z',
    reviewedAt: null,
    decisionNote: null,
    criteria: [],
  },
  accessCode: 'K9XM4P2Q',
  hasExistingAccessCode: false,
});

vi.mock('./publicApi', async (orig) => ({
  ...(await orig<typeof import('./publicApi')>()),
  listOpenHonors: () => {
    apiCalls.push(['listOpenHonors']);
    return Promise.resolve(openTitles);
  },
  loadFaculties: () => {
    apiCalls.push(['loadFaculties']);
    return Promise.resolve([{ id: 'f1', name: 'Khoa Công nghệ thông tin', code: 'CNTT' }]);
  },
  applyHonorApplication: (input: unknown) => {
    apiCalls.push(['applyHonorApplication', input]);
    return applyReply();
  },
  uploadHonorEvidence: (appId: string, criterionId: string, file: File, auth: unknown) => {
    apiCalls.push(['uploadHonorEvidence', appId, criterionId, file.name, file.size, auth]);
    return Promise.resolve({
      id: 'ev-new',
      originalName: file.name,
      mimeType: file.type,
      sizeBytes: file.size,
      createdAt: '2026-12-15T03:01:00Z',
    });
  },
  lookupHonorApplications: (mssv: string, accessCode: string) => {
    apiCalls.push(['lookupHonorApplications', mssv, accessCode]);
    return Promise.resolve({ mssv, applications: lookupResult });
  },
  supplementHonorCriterion: (appId: string, criterionId: string, input: unknown) => {
    apiCalls.push(['supplementHonorCriterion', appId, criterionId, input]);
    return Promise.resolve({ application: lookupResult[0] });
  },
}));

const { compressEvidenceImage } = await import('./utils/imageCompress');
const { HonorPublicPortal } = await import('./pages/HonorPublicPortal');
const { Login } = await import('./pages/Login');

describe('Cong Sinh vien Tuyen duong - Schema M1 (/nop-ho-so-tuyen-duong)', () => {
  beforeEach(() => {
    apiCalls.length = 0;
    lookupResult = [];
    vi.restoreAllMocks();
  });

  it('xem danh hieu mo, dien thong tin tieu chi, nen anh <= 500KB, nop ho so va nhan accessCode 1 lan', async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><HonorPublicPortal /></MemoryRouter>);

    expect(await screen.findByText('Sinh viên 5 Tốt')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Đăng ký Sinh viên 5 Tốt' }));

    await user.type(screen.getByPlaceholderText('Ví dụ: 24211TM1152'), '24211tm1152');
    await user.type(screen.getByLabelText('Họ và tên'), 'Nguyễn Hồ Tuấn Tài');
    await user.type(screen.getByLabelText('Lớp'), 'CD24TT1');
    await user.selectOptions(screen.getByLabelText('Khoa'), 'f1');

    await user.type(screen.getByPlaceholderText('Nêu thành tích, điểm số hoặc hoạt động cụ thể…'), 'GPA 3.85/4.0');
    await user.type(screen.getByLabelText('Thời gian đạt thành tích *'), 'Học kỳ 1 2025-2026');
    await user.type(screen.getByPlaceholderText('Ví dụ: Phòng Đào tạo, Đoàn khoa CNTT…'), 'Phòng Đào tạo');

    const smallPng = new File([new Uint8Array(1024)], 'bang-diem.png', { type: 'image/png' });
    const fileInput = screen.getByLabelText(/Ảnh minh chứng/);
    await user.upload(fileInput, smallPng);
    expect(await screen.findByText(/bang-diem\.png/)).toBeInTheDocument();

    lookupResult = [
      {
        id: 'app1',
        titleId: 'h1',
        titleCode: 'SV5T',
        titleName: 'Sinh viên 5 Tốt',
        academicYearName: '2025-2026',
        isLocked: false,
        submissionCloseAt: '2026-12-30T16:59:59Z',
        mssv: '24211TM1152',
        fullName: 'Nguyễn Hồ Tuấn Tài',
        className: 'CD24TT1',
        facultyUnitId: 'f1',
        facultyName: 'Khoa Công nghệ thông tin',
        status: 'SUBMITTED',
        submittedAt: '2026-12-15T03:00:00Z',
        reviewedAt: null,
        decisionNote: null,
        criteria: [],
      },
    ];

    await user.click(screen.getByRole('button', { name: 'Nộp hồ sơ tuyên dương' }));

    expect(await screen.findByTestId('issued-access-code')).toHaveTextContent('K9XM4P2Q');
    expect(apiCalls.some((c) => c[0] === 'applyHonorApplication')).toBe(true);
    expect(apiCalls.some((c) => c[0] === 'uploadHonorEvidence' && c[3] === 'bang-diem.png')).toBe(true);

    await user.click(screen.getByRole('button', { name: 'Tra cứu hồ sơ ngay' }));
    await waitFor(() => {
      expect(apiCalls).toContainEqual(['lookupHonorApplications', '24211TM1152', 'K9XM4P2Q']);
    });
  });

  it('tab Tra cuu & Bo sung: hien nhan xet tung tieu chi, gui bo sung khi o trang thai NEEDS_INFO, chan sua khi khoa so', async () => {
    const user = userEvent.setup();
    lookupResult = [
      {
        id: 'app1',
        titleId: 'h1',
        titleCode: 'SV5T',
        titleName: 'Sinh viên 5 Tốt',
        academicYearName: '2025-2026',
        isLocked: false,
        submissionCloseAt: '2026-12-30T16:59:59Z',
        mssv: '24211TM1152',
        fullName: 'Nguyễn Hồ Tuấn Tài',
        className: 'CD24TT1',
        facultyUnitId: 'f1',
        facultyName: 'Khoa Công nghệ thông tin',
        status: 'NEEDS_INFO',
        submittedAt: '2026-12-15T03:00:00Z',
        reviewedAt: null,
        decisionNote: null,
        criteria: [
          {
            criterionId: 'c1',
            sortOrder: 1,
            name: 'Học tập tốt',
            description: null,
            isRequired: true,
            isHard: true,
            maxFiles: 5,
            entry: {
              id: 'e1',
              content: 'GPA 3.85',
              achievedPeriod: 'Học kỳ 1 2025-2026',
              confirmingUnit: 'Phòng Đào tạo',
              note: null,
              reviewStatus: 'NEEDS_INFO',
              reviewNote: 'Cần bổ sung ảnh rõ con dấu xác nhận',
              reviewedAt: '2026-12-15T04:00:00Z',
              evidences: [
                { id: 'f-old', originalName: 'cu.jpg', mimeType: 'image/jpeg', sizeBytes: 10240, createdAt: '2026-12-15T03:00:00Z' },
              ],
            },
          },
        ],
      },
    ];

    render(<MemoryRouter><HonorPublicPortal /></MemoryRouter>);
    await user.click(screen.getByRole('tab', { name: /Tra cứu/ }));

    await user.type(screen.getByLabelText('Mã số sinh viên (MSSV)'), '24211TM1152');
    await user.type(screen.getByLabelText('Mã truy cập (8 ký tự)'), 'K9XM4P2Q');
    await user.click(screen.getByRole('button', { name: 'Tra cứu hồ sơ' }));

    expect(await screen.findByText(/Cần bổ sung ảnh rõ con dấu xác nhận/)).toBeInTheDocument();

    const descBox = screen.getByDisplayValue('GPA 3.85');
    await user.clear(descBox);
    await user.type(descBox, 'GPA 3.85 đã bổ sung bản có dấu đỏ');

    const extraPng = new File([new Uint8Array(2048)], 'bo-sung.png', { type: 'image/png' });
    await user.upload(screen.getByLabelText(/Tải thêm ảnh minh chứng/), extraPng);

    await user.click(screen.getByRole('button', { name: 'Lưu bổ sung' }));

    await waitFor(() => {
      expect(apiCalls.some((c) => c[0] === 'supplementHonorCriterion' && c[1] === 'app1' && c[2] === 'c1')).toBe(true);
      expect(apiCalls.some((c) => c[0] === 'uploadHonorEvidence' && c[3] === 'bo-sung.png')).toBe(true);
    });

    // Kiem tra khoa so: khong con nut bo sung
    lookupResult = [{ ...lookupResult[0], isLocked: true }];
    await user.click(screen.getByRole('button', { name: 'Tra cứu hồ sơ' }));
    expect(await screen.findByText(/Danh hiệu đã khóa sổ/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Lưu bổ sung' })).toBeNull();
  });

  it('nen anh phia trinh duyet: nen anh > 500KB xuong <= 500KB va bao loi khi khong nen noi', async () => {
    const bigBuf = new Uint8Array(700 * 1024);
    const bigFile = new File([bigBuf], 'tai-lieu-lon.jpg', { type: 'image/jpeg' });

    (globalThis as any).createImageBitmap = vi.fn().mockResolvedValue({ width: 2400, height: 1800, close: vi.fn() });
    const fakeCtx = { fillStyle: '', fillRect: vi.fn(), drawImage: vi.fn() };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fakeCtx as any);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb) => {
      cb(new Blob([new Uint8Array(180 * 1024)], { type: 'image/webp' }));
    });

    const ok = await compressEvidenceImage(bigFile);
    expect(ok.wasCompressed).toBe(true);
    expect(ok.compressedBytes).toBeLessThanOrEqual(500 * 1024);

    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb) => {
      cb(new Blob([new Uint8Array(600 * 1024)], { type: 'image/jpeg' }));
    });
    await expect(compressEvidenceImage(bigFile)).rejects.toThrow(/500KB/);
  });

  it('khong hien muc Sinh vien hay Lich su diem danh o navbar; trang /dang-nhap co tab Sinh vien dan vao /nop-ho-so-tuyen-duong', async () => {
    const user = userEvent.setup();
    lookupResult = [
      {
        id: 'app-stu',
        titleId: 'h1',
        titleCode: 'SV5T',
        titleName: 'Sinh viên 5 Tốt',
        academicYearName: '2025-2026',
        isLocked: false,
        submissionCloseAt: '2026-12-30T16:59:59Z',
        mssv: '24211TM1152',
        fullName: 'Nguyễn Hồ Tuấn Tài',
        className: 'CD24TT1',
        facultyUnitId: 'f1',
        facultyName: 'Khoa Công nghệ thông tin',
        status: 'SUBMITTED',
        submittedAt: '2026-12-15T03:00:00Z',
        reviewedAt: null,
        decisionNote: null,
        criteria: [],
      },
    ];

    render(
      <MemoryRouter initialEntries={['/dang-nhap']}>
        <Routes>
          <Route path="/dang-nhap" element={<Login />} />
          <Route path="/nop-ho-so-tuyen-duong" element={<HonorPublicPortal />} />
        </Routes>
      </MemoryRouter>,
    );

    await user.click(screen.getByRole('tab', { name: 'Sinh viên' }));
    expect(screen.getByRole('link', { name: /Nộp hồ sơ tuyên dương lần đầu/ })).toHaveAttribute('href', '/nop-ho-so-tuyen-duong');

    await user.type(screen.getByLabelText('Mã số sinh viên (MSSV)'), '24211tm1152');
    await user.type(screen.getByLabelText('Mã truy cập (8 ký tự)'), 'K9XM4P2Q');
    await user.click(screen.getByRole('button', { name: 'Đăng nhập sinh viên' }));

    expect(await screen.findByRole('heading', { name: 'Tra cứu & Bổ sung hồ sơ' })).toBeInTheDocument();
    expect(await screen.findByText('Sinh viên 5 Tốt')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Lịch sử điểm danh' })).toBeNull();
    expect(screen.queryByText('Sinh viên', { selector: '.group' })).toBeNull();
  });
});
