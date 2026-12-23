import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HonorTemplateView, Page } from './api';

let role: 'SCHOOL_ADMIN' | 'FACULTY_MANAGER' = 'SCHOOL_ADMIN';
let onApi: ((method: string, path: string, body?: unknown) => Promise<unknown>) | null = null;
const calls: Array<{ method: string; path: string; body?: unknown }> = [];

vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  api: (method: string, path: string, body?: unknown) => {
    calls.push({ method, path, body });
    return onApi?.(method, path, body) ?? Promise.resolve(undefined);
  },
  apiForm: (method: string, path: string, body?: unknown) => {
    calls.push({ method, path, body });
    return Promise.resolve(template);
  },
  fetchBlobUrl: vi.fn(),
}));

vi.mock('./auth', () => ({
  useAuth: () => ({ user: { role, id: 'user-1' } }),
}));

const { HonorTemplates } = await import('./pages/HonorTemplates');

const template: HonorTemplateView = {
  id: 'template-1',
  name: 'Giấy chứng nhận SV5T',
  type: 'CERTIFICATE',
  layout: 'A4_PRINT',
  status: 'ACTIVE',
  hasBackground: false,
  background: null,
  config: {
    font: { family: 'OpenSans' },
    colors: { primary: '#0b3d91', text: '#1a1a1a', accent: '#c9a227' },
    fields: {
      fullName: { x: 0.1, y: 0.3, w: 0.8, h: 0.08, fontSize: 5, align: 'center', color: '#1a1a1a' },
      className: { x: 0.1, y: 0.4, w: 0.8, h: 0.08, fontSize: 5, align: 'center', color: '#1a1a1a' },
      faculty: { x: 0.1, y: 0.5, w: 0.8, h: 0.08, fontSize: 5, align: 'center', color: '#1a1a1a' },
      awardTitle: { x: 0.1, y: 0.2, w: 0.8, h: 0.08, fontSize: 5, align: 'center', color: '#1a1a1a' },
      achievementContent: { x: 0.1, y: 0.6, w: 0.8, h: 0.15, fontSize: 5, align: 'center', color: '#1a1a1a' },
    },
    signature: { enabled: false },
  },
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

function page(items: HonorTemplateView[]): Page<HonorTemplateView> {
  return { items, total: items.length, page: 1, limit: 20 };
}

function renderPage() {
  return render(<MemoryRouter><HonorTemplates /></MemoryRouter>);
}

describe('HonorTemplates', () => {
  beforeEach(() => {
    role = 'SCHOOL_ADMIN';
    calls.length = 0;
    onApi = async (method) => method === 'GET' ? page([template]) : template;
  });

  it('lets a school admin edit a template through the existing API', async () => {
    const user = userEvent.setup();
    renderPage();

    await screen.findByText(template.name);
    await user.click(screen.getByRole('button', { name: 'Sửa' }));
    await user.clear(screen.getByLabelText('Tên mẫu'));
    await user.type(screen.getByLabelText('Tên mẫu'), 'Giấy chứng nhận mới');
    await user.click(screen.getByRole('button', { name: 'Lưu mẫu' }));

    await screen.findByRole('status');
    await waitFor(() => expect(calls.some((call) =>
      call.method === 'PATCH' &&
      call.path === `/admin/honor-templates/${template.id}` &&
      (call.body as { name?: string }).name === 'Giấy chứng nhận mới',
    )).toBe(true));
  });

  it('shows active templates read-only to a faculty manager', async () => {
    role = 'FACULTY_MANAGER';
    renderPage();

    await screen.findByText(template.name);
    expect(screen.queryByRole('button', { name: 'Tạo mẫu' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Xem' })).toBeInTheDocument();
    expect(calls.some((call) => call.path.includes('status=DRAFT'))).toBe(false);
  });

  it('chi tai anh nen len khi bam Luu mau', async () => {
    const user = userEvent.setup();
    URL.createObjectURL = vi.fn(() => 'blob:bg');
    URL.revokeObjectURL = vi.fn();
    const { container } = renderPage();

    await screen.findByText(template.name);
    await user.click(screen.getByRole('button', { name: 'Sửa' }));
    const input = container.querySelector('input[type="file"][accept="image/png,image/jpeg"]') as HTMLInputElement;
    await user.upload(input, new File([new Uint8Array(10)], 'nen.png', { type: 'image/png' }));

    expect(screen.getByText(/nen\.png \(chưa lưu\)/)).toBeInTheDocument();
    expect(calls.some((call) => call.path.endsWith('/background'))).toBe(false);

    await user.click(screen.getByRole('button', { name: 'Lưu mẫu' }));
    await waitFor(() => expect(calls.some((call) => call.method === 'POST' && call.path === `/admin/honor-templates/${template.id}/background`)).toBe(true));
  });

  it('hoi truoc khi roi trang co thay doi chua luu', async () => {
    const user = userEvent.setup();
    renderPage();

    await screen.findByText(template.name);
    await user.click(screen.getByRole('button', { name: 'Sửa' }));
    await user.type(screen.getByLabelText('Tên mẫu'), ' sửa');
    await user.click(screen.getByRole('button', { name: '← Danh sách' }));

    expect(await screen.findByRole('dialog', { name: 'Bạn có thay đổi chưa lưu' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Ở lại chỉnh sửa' }));
    expect(screen.getByLabelText('Tên mẫu')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '← Danh sách' }));
    await user.click(screen.getByRole('button', { name: 'Không lưu' }));
    await screen.findByText(template.name);
    expect(calls.some((call) => call.method === 'PATCH')).toBe(false);
  });

  it('khong hoi khi chua thay doi gi', async () => {
    const user = userEvent.setup();
    renderPage();

    await screen.findByText(template.name);
    await user.click(screen.getByRole('button', { name: 'Sửa' }));
    await user.click(screen.getByRole('button', { name: '← Danh sách' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await screen.findByText(template.name);
  });
});
