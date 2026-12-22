import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  api, apiForm, ApiError, fetchBlobUrl, HonorTemplateConfig, HonorTemplateLayout, HonorTemplateStatus,
  HonorTemplateType, HonorTemplateView, Page, qs,
} from '../api';
import { useAuth } from '../auth';
import { Pagination } from '../components/Pagination';

const PAGE_SIZE = 20;

const TYPE_LABEL: Record<HonorTemplateType, string> = {
  CERTIFICATE: 'Giấy chứng nhận',
  AVATAR_FRAME: 'Khung ảnh đại diện',
  BANNER: 'Banner',
  ROSTER_POSTER: 'Poster danh sách',
};

const LAYOUT_LABEL: Record<HonorTemplateLayout, string> = {
  PORTRAIT_4_5: 'Dọc 4:5',
  SQUARE_1_1: 'Vuông 1:1',
  LANDSCAPE_16_9: 'Ngang 16:9',
  A4_PRINT: 'A4 in ấn',
};

function defaultConfig(): HonorTemplateConfig {
  const field = (y: number, h = 0.07) => ({
    x: 0.1, y, w: 0.8, h, fontSize: 4, align: 'center' as const, color: '#1a1a1a',
  });
  return {
    font: { family: 'OpenSans' },
    colors: { primary: '#0b3d91', text: '#1a1a1a', accent: '#c9a227' },
    fields: {
      fullName: field(0.38),
      className: field(0.48),
      faculty: field(0.56),
      awardTitle: field(0.25),
      achievementContent: field(0.66, 0.15),
    },
    signature: { enabled: false },
  };
}

interface TemplateDraft {
  id: string | null;
  name: string;
  type: HonorTemplateType;
  layout: HonorTemplateLayout;
  status: HonorTemplateStatus;
  configJson: string;
  reason: string;
}

function draftFrom(template: HonorTemplateView): TemplateDraft {
  return {
    id: template.id,
    name: template.name,
    type: template.type,
    layout: template.layout,
    status: template.status,
    configJson: JSON.stringify(template.config, null, 2),
    reason: '',
  };
}

export function HonorTemplates() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'SCHOOL_ADMIN';
  const [data, setData] = useState<Page<HonorTemplateView> | null>(null);
  const [draft, setDraft] = useState<TemplateDraft | null>(null);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<HonorTemplateStatus | ''>('');
  const [typeFilter, setTypeFilter] = useState<HonorTemplateType | ''>('');
  const [search, setSearch] = useState('');
  const [backgroundUrl, setBackgroundUrl] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const query = qs({
        page,
        limit: PAGE_SIZE,
        status: isAdmin ? statusFilter : undefined,
        type: typeFilter,
        q: search.trim(),
      });
      setData(await api<Page<HonorTemplateView>>('GET', `/admin/honor-templates${query}`));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Không tải được danh sách mẫu vinh danh.');
    }
  }, [isAdmin, page, search, statusFilter, typeFilter]);

  useEffect(() => { void load(); }, [load]);

  const selectedTemplate = draft?.id ? data?.items.find((item) => item.id === draft.id) ?? null : null;
  const backgroundId = selectedTemplate?.background?.id ?? null;

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setBackgroundUrl(null);
    if (!draft?.id || !backgroundId) return () => { active = false; };
    fetchBlobUrl(`/admin/honor-templates/${draft.id}/background`)
      .then((url) => {
        objectUrl = url;
        if (active) setBackgroundUrl(url);
        else URL.revokeObjectURL(url);
      })
      .catch((e) => {
        if (active) setError(e instanceof ApiError ? e.message : 'Không tải được ảnh nền mẫu.');
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [backgroundId, draft?.id]);

  function startCreate() {
    setError('');
    setNotice('');
    setDraft({
      id: null,
      name: '',
      type: 'CERTIFICATE',
      layout: 'A4_PRINT',
      status: 'DRAFT',
      configJson: JSON.stringify(defaultConfig(), null, 2),
      reason: '',
    });
  }

  function startEdit(template: HonorTemplateView) {
    setError('');
    setNotice('');
    setDraft(draftFrom(template));
  }

  function updateDraft(changes: Partial<TemplateDraft>) {
    setDraft((current) => current ? { ...current, ...changes } : current);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const config = JSON.parse(draft.configJson) as HonorTemplateConfig;
      const body = { name: draft.name.trim(), type: draft.type, layout: draft.layout, status: draft.status, config };
      const saved = draft.id
        ? await api<HonorTemplateView>('PATCH', `/admin/honor-templates/${draft.id}`, body)
        : await api<HonorTemplateView>('POST', '/admin/honor-templates', body);
      setDraft(draftFrom(saved));
      setNotice(draft.id ? 'Đã cập nhật mẫu vinh danh.' : 'Đã tạo mẫu vinh danh.');
      await load();
    } catch (e) {
      setError(e instanceof SyntaxError
        ? 'Cấu hình mẫu không phải JSON hợp lệ.'
        : e instanceof ApiError ? e.message : 'Không lưu được mẫu vinh danh.');
    } finally {
      setBusy(false);
    }
  }

  async function uploadBackground(file: File | undefined) {
    if (!draft?.id || !file) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const form = new FormData();
      form.append('file', file);
      const saved = await apiForm<HonorTemplateView>('POST', `/admin/honor-templates/${draft.id}/background`, form);
      setDraft(draftFrom(saved));
      setNotice('Đã cập nhật ảnh nền.');
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Không tải được ảnh nền.');
    } finally {
      setBusy(false);
    }
  }

  async function removeBackground() {
    if (!draft?.id) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await api('DELETE', `/admin/honor-templates/${draft.id}/background`);
      await load();
      setNotice('Đã gỡ ảnh nền.');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Không gỡ được ảnh nền.');
    } finally {
      setBusy(false);
    }
  }

  async function removeTemplate() {
    if (!draft?.id || !draft.reason.trim()) {
      setError('Nhập lý do xóa mẫu trước khi tiếp tục.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await api('DELETE', `/admin/honor-templates/${draft.id}`, { reason: draft.reason.trim() });
      setDraft(null);
      setNotice('Đã lưu trữ mẫu vinh danh.');
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Không lưu trữ được mẫu vinh danh.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div>
          <h1>Mẫu vinh danh</h1>
          <p className="sub">Quản lý mẫu và ảnh nền dùng cho hoạt động tuyên dương.</p>
        </div>
        {isAdmin && <button className="btn primary" type="button" onClick={startCreate}>Tạo mẫu</button>}
      </div>

      <div className="filters">
        <label className="field">
          <span>Tìm mẫu</span>
          <input type="search" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Tên mẫu" />
        </label>
        <label className="field">
          <span>Loại mẫu</span>
          <select value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value as HonorTemplateType | ''); setPage(1); }}>
            <option value="">Tất cả</option>
            {Object.entries(TYPE_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        {isAdmin && (
          <label className="field">
            <span>Trạng thái</span>
            <select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value as HonorTemplateStatus | ''); setPage(1); }}>
              <option value="">Tất cả</option>
              <option value="DRAFT">Bản nháp</option>
              <option value="ACTIVE">Đang sử dụng</option>
            </select>
          </label>
        )}
      </div>

      {notice && <div className="notice" role="status">{notice}</div>}
      {error && <div className="error" role="alert">{error}</div>}

      <div className="cols2">
        <section className="card tablewrap">
          {!data && !error && <p>Đang tải…</p>}
          {data?.items.length === 0 && <p className="sub">Không có mẫu vinh danh phù hợp.</p>}
          {data && data.items.length > 0 && (
            <table>
              <thead>
                <tr><th>Tên mẫu</th><th>Loại</th><th>Bố cục</th><th>Trạng thái</th><th></th></tr>
              </thead>
              <tbody>
                {data.items.map((template) => (
                  <tr key={template.id}>
                    <td>{template.name}</td>
                    <td>{TYPE_LABEL[template.type]}</td>
                    <td>{LAYOUT_LABEL[template.layout]}</td>
                    <td>{template.status === 'ACTIVE' ? 'Đang sử dụng' : 'Bản nháp'}</td>
                    <td>
                      <button className="btn" type="button" onClick={() => startEdit(template)}>
                        {isAdmin ? 'Sửa' : 'Xem'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {data && <Pagination page={page} total={data.total} limit={PAGE_SIZE} onPage={setPage} />}
        </section>

        {draft && (
          <form className="card" onSubmit={save}>
            <h2>{draft.id ? (isAdmin ? 'Cập nhật mẫu' : 'Thông tin mẫu') : 'Tạo mẫu vinh danh'}</h2>
            <label className="field">
              <span>Tên mẫu</span>
              <input required minLength={3} maxLength={150} value={draft.name} readOnly={!isAdmin} onChange={(e) => updateDraft({ name: e.target.value })} />
            </label>
            <label className="field">
              <span>Loại mẫu</span>
              <select value={draft.type} disabled={!isAdmin} onChange={(e) => updateDraft({ type: e.target.value as HonorTemplateType })}>
                {Object.entries(TYPE_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Bố cục</span>
              <select value={draft.layout} disabled={!isAdmin} onChange={(e) => updateDraft({ layout: e.target.value as HonorTemplateLayout })}>
                {Object.entries(LAYOUT_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            {isAdmin && (
              <label className="field">
                <span>Trạng thái</span>
                <select value={draft.status} onChange={(e) => updateDraft({ status: e.target.value as HonorTemplateStatus })}>
                  <option value="DRAFT">Bản nháp</option>
                  <option value="ACTIVE">Đang sử dụng</option>
                </select>
              </label>
            )}
            <label className="field">
              <span>Cấu hình bố cục (JSON)</span>
              <textarea
                className="mono"
                rows={14}
                spellCheck={false}
                readOnly={!isAdmin}
                value={draft.configJson}
                onChange={(e) => updateDraft({ configJson: e.target.value })}
              />
            </label>
            {draft.id && (
              <div className="field">
                <span>Ảnh nền (PNG, JPEG hoặc WebP; tối đa 500 KB)</span>
                {backgroundUrl && <img src={backgroundUrl} alt="Ảnh nền mẫu" style={{ maxWidth: '100%', maxHeight: 220, objectFit: 'contain' }} />}
                {isAdmin && (
                  <div className="row">
                    <input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={(e) => void uploadBackground(e.target.files?.[0])} />
                    {selectedTemplate?.hasBackground && <button className="btn" type="button" disabled={busy} onClick={() => void removeBackground()}>Gỡ ảnh nền</button>}
                  </div>
                )}
              </div>
            )}
            {isAdmin && (
              <>
                <div className="row" style={{ justifyContent: 'flex-end' }}>
                  <button className="btn" type="button" onClick={() => setDraft(null)}>Đóng</button>
                  <button className="btn primary" disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu mẫu'}</button>
                </div>
                {draft.id && (
                  <div className="card" style={{ marginTop: 16 }}>
                    <label className="field">
                      <span>Lý do lưu trữ mẫu</span>
                      <input maxLength={500} value={draft.reason} onChange={(e) => updateDraft({ reason: e.target.value })} />
                    </label>
                    <button className="btn danger" type="button" disabled={busy || !draft.reason.trim()} onClick={() => void removeTemplate()}>
                      Lưu trữ mẫu
                    </button>
                  </div>
                )}
              </>
            )}
          </form>
        )}
      </div>
    </>
  );
}
