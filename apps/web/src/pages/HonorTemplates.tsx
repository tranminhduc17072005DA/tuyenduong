// Quan ly mau thiet ke vinh danh dung chung (CN 4.1): danh sach + bo loc + che do chi xem cho quan ly khoa,
// va trinh chinh sua co xem truoc bang Canvas. Anh nen chi duoc tai len khi bam Luu.
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, apiForm, ApiError, fetchBlobUrl, HonorTemplateConfig, HonorTemplateLayout, HonorTemplateStatus, HonorTemplateType, HonorTemplateView, Page, qs } from '../api';
import { useAuth } from '../auth';
import { Dialog } from '../components/Dialog';
import { Pagination } from '../components/Pagination';
import { HonorConfig, HonorData, HonorPhotoField, HonorTextField, HonorTheme, presetConfig, SAMPLE, THEMES } from '../honorArt';
import { getHonorCanvasSize, HonorCanvasStudent, HonorCanvasTemplate, loadHonorImage, renderHonorCanvas } from '../honor/canvas-renderer';

const PAGE_SIZE = 20;
const MAX_BACKGROUND_BYTES = 500 * 1024;
type TextKey = 'awardTitle' | 'fullName' | 'className' | 'faculty' | 'achievementContent' | 'academicYear';

const TYPE_LABEL: Record<HonorTemplateType, string> = {
  CERTIFICATE: 'Giấy chứng nhận',
  AVATAR_FRAME: 'Khung ảnh tuyên dương',
  BANNER: 'Banner vinh danh',
  ROSTER_POSTER: 'Danh sách vinh danh',
};
const LAYOUT_LABEL: Record<HonorTemplateLayout, string> = {
  PORTRAIT_4_5: 'Chân dung 4:5',
  SQUARE_1_1: 'Vuông 1:1',
  LANDSCAPE_16_9: 'Ngang 16:9',
  A4_PRINT: 'A4 in ấn',
};
const TEXT_ROWS: Array<{ key: TextKey; label: string }> = [
  { key: 'awardTitle', label: 'Danh hiệu' },
  { key: 'fullName', label: 'Họ và tên' },
  { key: 'className', label: 'MSSV · Lớp' },
  { key: 'faculty', label: 'Khoa / Đoàn - Hội' },
  { key: 'achievementContent', label: 'Nội dung vinh danh' },
  { key: 'academicYear', label: 'Năm học' },
];
const ROSTER_NAMES = ['NGUYỄN VĂN A', 'TRẦN THỊ B', 'LÊ MINH C', 'PHẠM QUỐC D', 'HOÀNG ANH E', 'VŨ THU F', 'ĐẶNG GIA G', 'BÙI NGỌC H'];

function normalizeBox<T extends { x: number; y: number; w: number; h: number }>(box: T): T {
  const bound = (value: number, min: number, max: number, fallback: number) => {
    const valid = Number.isFinite(value) ? value : fallback;
    return Math.round(Math.min(Math.max(valid, min), max) * 10_000) / 10_000;
  };
  const x = bound(box.x, 0, 0.99, 0.1);
  const y = bound(box.y, 0, 0.99, 0.1);
  const w = bound(box.w, 0.01, 1 - x, 0.8);
  const h = bound(box.h, 0.01, 1 - y, 0.08);
  const normalized = { ...box, x, y, w, h };
  if ('fontSize' in normalized) normalized.fontSize = bound(normalized.fontSize as number, 1, 20, 4);
  return normalized;
}

function normalizeConfig(config: HonorConfig): HonorConfig {
  const next = structuredClone(config);
  next.fields = Object.fromEntries(Object.entries(next.fields).map(([key, field]) => [key, field ? normalizeBox(field) : field])) as HonorConfig['fields'];
  next.signature.box = normalizeBox(next.signature.box ?? { x: 0.25, y: 0.89, w: 0.5, h: 0.07 });
  return next;
}

function themeFor(config?: HonorConfig): HonorTheme {
  if (!config) return 'BLUE';
  return (Object.keys(THEMES) as HonorTheme[]).find((key) =>
    config.colors.primary.toLowerCase() === THEMES[key].primary.toLowerCase()
    && config.colors.text.toLowerCase() === THEMES[key].text.toLowerCase()
    && config.colors.accent.toLowerCase() === THEMES[key].accent.toLowerCase(),
  ) ?? 'BLUE';
}

export function HonorTemplates() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'SCHOOL_ADMIN';
  const [data, setData] = useState<Page<HonorTemplateView> | null>(null);
  const [editing, setEditing] = useState<HonorTemplateView | 'new' | null>(null);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<HonorTemplateStatus | ''>('');
  const [typeFilter, setTypeFilter] = useState<HonorTemplateType | ''>('');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const requestId = useRef(0);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    try {
      const query = qs({ page, limit: PAGE_SIZE, status: isAdmin ? statusFilter : undefined, type: typeFilter, q: search.trim() });
      const result = await api<Page<HonorTemplateView>>('GET', `/admin/honor-templates${query}`);
      if (id === requestId.current) { setData(result); setError(''); }
    } catch (e) {
      if (id === requestId.current) setError(e instanceof ApiError ? e.message : 'Không tải được danh sách mẫu vinh danh.');
    }
  }, [isAdmin, page, search, statusFilter, typeFilter]);
  useEffect(() => { void load(); return () => { requestId.current += 1; }; }, [load]);

  if (editing) {
    return <TemplateEditor initial={editing === 'new' ? null : editing} readOnly={!isAdmin} onClose={() => { setEditing(null); void load(); }} />;
  }
  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div>
          <h1>Mẫu vinh danh</h1>
          <p className="sub">Quản lý mẫu và ảnh nền dùng cho hoạt động tuyên dương. Quản lý khoa chỉ thấy mẫu đang dùng.</p>
        </div>
        {isAdmin && <button className="btn primary" type="button" onClick={() => setEditing('new')}>Tạo mẫu</button>}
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
      {error && <div className="error" role="alert">{error}</div>}
      <section className="card tablewrap">
        {!data && !error && <p>Đang tải…</p>}
        {data?.items.length === 0 && <p className="sub">Không có mẫu vinh danh phù hợp.</p>}
        {data && data.items.length > 0 && (
          <table>
            <thead><tr><th>Tên mẫu</th><th>Loại</th><th>Bố cục</th><th>Trạng thái</th><th>Ảnh nền</th><th></th></tr></thead>
            <tbody>
              {data.items.map((template) => (
                <tr key={template.id}>
                  <td>{template.name}</td>
                  <td>{TYPE_LABEL[template.type]}</td>
                  <td>{LAYOUT_LABEL[template.layout]}</td>
                  <td>{template.status === 'ACTIVE' ? 'Đang sử dụng' : 'Bản nháp'}</td>
                  <td>{template.hasBackground ? 'Có' : 'Chưa có'}</td>
                  <td><button className="btn" type="button" onClick={() => setEditing(template)}>{isAdmin ? 'Sửa' : 'Xem'}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {data && <Pagination page={page} total={data.total} limit={PAGE_SIZE} onPage={setPage} />}
      </section>
    </>
  );
}

interface FormSnapshot { name: string; type: HonorTemplateType; layout: HonorTemplateLayout; status: HonorTemplateStatus; config: HonorConfig }

function TemplateEditor({ initial, readOnly, onClose }: { initial: HonorTemplateView | null; readOnly: boolean; onClose: () => void }) {
  const [saved, setSaved] = useState<HonorTemplateView | null>(initial);
  const initialConfig = useMemo(() => (initial?.config as unknown as HonorConfig | undefined) ?? presetConfig('A4_PRINT', 'BLUE'), [initial]);
  const [name, setName] = useState(initial?.name ?? '');
  const [type, setType] = useState<HonorTemplateType>(initial?.type ?? 'CERTIFICATE');
  const [layout, setLayout] = useState<HonorTemplateLayout>(initial?.layout ?? 'A4_PRINT');
  const [status, setStatus] = useState<HonorTemplateStatus>(initial?.status ?? 'DRAFT');
  const [theme, setTheme] = useState<HonorTheme>(() => themeFor(initialConfig));
  const [config, setConfig] = useState<HonorConfig>(initialConfig);
  const [touched, setTouched] = useState(false);
  // Anh nen chi duoc giu tam o trinh duyet; tai len / go khi bam Luu.
  const [pendingBg, setPendingBg] = useState<File | null>(null);
  const [removeBg, setRemoveBg] = useState(false);
  const [pendingBgUrl, setPendingBgUrl] = useState<string | null>(null);
  const [savedBgUrl, setSavedBgUrl] = useState<string | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [sample, setSample] = useState({ fullName: SAMPLE.fullName, className: SAMPLE.className, awardTitle: SAMPLE.awardTitle });
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const baseline = useRef<FormSnapshot>({ name: initial?.name ?? '', type: initial?.type ?? 'CERTIFICATE', layout: initial?.layout ?? 'A4_PRINT', status: initial?.status ?? 'DRAFT', config: initialConfig });

  const isDirty = !readOnly && (
    name !== baseline.current.name || type !== baseline.current.type || layout !== baseline.current.layout || status !== baseline.current.status
    || JSON.stringify(config) !== JSON.stringify(baseline.current.config) || pendingBg !== null || removeBg
  );

  useEffect(() => {
    if (!isDirty) return undefined;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isDirty]);

  const savedBackgroundId = saved?.background?.id ?? null;
  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setSavedBgUrl(null);
    if (saved?.id && savedBackgroundId) {
      fetchBlobUrl(`/admin/honor-templates/${saved.id}/background`).then((url) => {
        objectUrl = url;
        if (active) setSavedBgUrl(url); else URL.revokeObjectURL(url);
      }).catch(() => { /* khong co anh thi bo qua */ });
    }
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [saved?.id, savedBackgroundId]);
  useEffect(() => () => { if (photoUrl) URL.revokeObjectURL(photoUrl); }, [photoUrl]);
  useEffect(() => () => { if (pendingBgUrl) URL.revokeObjectURL(pendingBgUrl); }, [pendingBgUrl]);

  const fail = (e: unknown, fallback: string) => { setError(e instanceof ApiError ? e.message : fallback); setNotice(''); };
  const edit = (fn: (c: HonorConfig) => HonorConfig) => { setTouched(true); setConfig(fn); };
  const setText = (k: TextKey, patch: Partial<HonorTextField>) => edit((c) => (c.fields[k] ? { ...c, fields: { ...c.fields, [k]: normalizeBox({ ...c.fields[k]!, ...patch }) } } : c));
  const setPhoto = (patch: Partial<HonorPhotoField>) => edit((c) => (c.fields.studentPhoto ? { ...c, fields: { ...c.fields, studentPhoto: normalizeBox({ ...c.fields.studentPhoto, ...patch }) } } : c));

  // Doi kho/giao dien dat lai bo cuc chuan; neu da chinh tay thi hoi truoc de khong ghi de.
  function pick(nextLayout: HonorTemplateLayout, nextTheme: HonorTheme) {
    if (touched && !window.confirm('Đổi bố cục hoặc giao diện sẽ đặt lại vị trí và màu bạn đã chỉnh. Tiếp tục?')) return;
    setLayout(nextLayout);
    setTheme(nextTheme);
    setConfig(presetConfig(nextLayout, nextTheme));
    setTouched(false);
  }
  function applyPreset() {
    if (touched && !window.confirm('Đặt lại toàn bộ vị trí và màu theo bố cục chuẩn?')) return;
    setConfig(presetConfig(layout, theme));
    setTouched(false);
    setNotice('Đã áp dụng bố cục chuẩn. Nhớ bấm Lưu mẫu để cập nhật.');
  }

  function chooseBackground(file: File | undefined) {
    if (!file) return;
    setError('');
    if (file.type !== 'image/png' && file.type !== 'image/jpeg') { setError('Ảnh nền phải là PNG hoặc JPEG.'); return; }
    if (file.size > MAX_BACKGROUND_BYTES) { setError('Ảnh nền tối đa 500KB.'); return; }
    if (pendingBgUrl) URL.revokeObjectURL(pendingBgUrl);
    setPendingBg(file);
    setPendingBgUrl(URL.createObjectURL(file));
    setRemoveBg(false);
  }
  function dropBackground() {
    if (pendingBgUrl) URL.revokeObjectURL(pendingBgUrl);
    setPendingBg(null);
    setPendingBgUrl(null);
    if (saved?.hasBackground) setRemoveBg(true);
  }
  function undoBackground() {
    if (pendingBgUrl) URL.revokeObjectURL(pendingBgUrl);
    setPendingBg(null);
    setPendingBgUrl(null);
    setRemoveBg(false);
  }

  // Tra ve true khi luu thanh cong toan bo (mau + anh nen).
  async function persist(): Promise<boolean> {
    setBusy(true); setError(''); setNotice('');
    let template = saved;
    try {
      const normalizedConfig = normalizeConfig(config);
      const body = { name: name.trim(), type, layout, status, config: normalizedConfig as unknown as HonorTemplateConfig };
      template = saved
        ? await api<HonorTemplateView>('PATCH', `/admin/honor-templates/${saved.id}`, body)
        : await api<HonorTemplateView>('POST', '/admin/honor-templates', body);
      setSaved(template);
      setConfig(normalizedConfig);
      baseline.current = { name: body.name, type, layout, status, config: normalizedConfig };
    } catch (e) {
      setBusy(false);
      fail(e, 'Không lưu được mẫu vinh danh.');
      return false;
    }
    try {
      if (removeBg && template.hasBackground) {
        await api('DELETE', `/admin/honor-templates/${template.id}/background`);
        template = { ...template, hasBackground: false, background: null };
        setSaved(template);
      }
      if (pendingBg) {
        const form = new FormData();
        form.append('file', pendingBg);
        template = await apiForm<HonorTemplateView>('POST', `/admin/honor-templates/${template.id}/background`, form);
        setSaved(template);
      }
      undoBackground();
      setNotice(initial ? 'Đã lưu thay đổi.' : 'Đã tạo mẫu vinh danh.');
      return true;
    } catch (e) {
      fail(e, 'Mẫu đã lưu nhưng chưa cập nhật được ảnh nền.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function save(e: FormEvent) { e.preventDefault(); await persist(); }

  async function archive() {
    if (!saved || !reason.trim()) { setError('Nhập lý do lưu trữ mẫu trước khi tiếp tục.'); return; }
    setBusy(true); setError('');
    try {
      await api('DELETE', `/admin/honor-templates/${saved.id}`, { reason: reason.trim() });
      onClose();
    } catch (e) { fail(e, 'Không lưu trữ được mẫu vinh danh.'); setBusy(false); }
  }

  function requestClose() { if (isDirty) setLeaving(true); else onClose(); }

  function onTryPhoto(file: File | undefined) {
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    setPhotoUrl(file ? URL.createObjectURL(file) : null);
  }

  const previewBg = pendingBgUrl ?? (removeBg ? null : savedBgUrl);
  const hasBackground = pendingBg !== null || (Boolean(saved?.hasBackground) && !removeBg);
  const students = useMemo<HonorData[]>(() => {
    const first: HonorData = { ...SAMPLE, ...sample, photoUrl };
    if (type !== 'ROSTER_POSTER') return [first];
    return ROSTER_NAMES.map((fullName, index) => (index === 0 ? first : { ...SAMPLE, ...sample, fullName, mssv: String(123456 + index), photoUrl: null }));
  }, [sample, photoUrl, type]);
  const rows = type === 'ROSTER_POSTER' ? [] : TEXT_ROWS.filter((r) => config.fields[r.key]);
  const photo = type === 'ROSTER_POSTER' ? undefined : config.fields.studentPhoto;
  const numInput = (value: number, min: string, max: string, onChange: (v: number) => void) => (
    <input type="number" style={{ width: 70 }} step="any" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} />
  );

  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div>
          <h1>{readOnly ? 'Thông tin mẫu vinh danh' : saved ? 'Sửa mẫu vinh danh' : 'Tạo mẫu vinh danh'}</h1>
          <p className="sub">Tọa độ tính theo tỉ lệ từ 0 đến 1 so với trang. Cỡ chữ tính theo % chiều cao trang.</p>
        </div>
        <div className="row">
          {!readOnly && isDirty && <span className="badge draft">Chưa lưu</span>}
          <button className="btn" type="button" onClick={requestClose}>← Danh sách</button>
        </div>
      </div>
      {error && <div className="error" role="alert">{error}</div>}
      {notice && <div className="notice" role="status">{notice}</div>}
      <div className="row" style={{ alignItems: 'flex-start', gap: 24 }}>
        <form className="card" style={{ flex: '1 1 460px' }} onSubmit={save}>
          <fieldset disabled={readOnly || busy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
            <label className="field"><span>Tên mẫu</span><input required minLength={3} maxLength={150} value={name} onChange={(e) => setName(e.target.value)} /></label>
            <div className="grid2">
              <label className="field"><span>Loại mẫu</span>
                <select value={type} onChange={(e) => setType(e.target.value as HonorTemplateType)}>{Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
              <label className="field"><span>Bố cục</span>
                <select value={layout} onChange={(e) => pick(e.target.value as HonorTemplateLayout, theme)}>{Object.entries(LAYOUT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
              <label className="field"><span>Giao diện (màu)</span>
                <select value={theme} onChange={(e) => pick(layout, e.target.value as HonorTheme)}>{Object.entries(THEMES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></label>
              {!readOnly && (
                <label className="field"><span>Trạng thái</span>
                  <select value={status} onChange={(e) => setStatus(e.target.value as HonorTemplateStatus)}><option value="DRAFT">Bản nháp</option><option value="ACTIVE">Đang sử dụng</option></select></label>
              )}
            </div>
            <div className="row" style={{ marginBottom: 14 }}>
              <button type="button" className="btn" onClick={applyPreset}>Áp dụng bố cục + giao diện chuẩn</button>
              <span className="sub" style={{ margin: 0 }}>Đặt lại vị trí và màu theo mẫu đẹp có sẵn.</span>
            </div>
            <div className="grid2">
              {(['primary', 'text', 'accent'] as const).map((k) => (
                <label className="field" key={k}><span>Màu {k === 'primary' ? 'chủ đạo' : k === 'text' ? 'chữ' : 'nhấn (vàng)'}</span>
                  <input type="color" value={config.colors[k]} onChange={(e) => edit((c) => ({ ...c, colors: { ...c.colors, [k]: e.target.value } }))} /></label>
              ))}
              <label className="field"><span>Font</span><select value={config.font.family} onChange={(e) => edit((c) => ({ ...c, font: { family: e.target.value } }))}><option value="OpenSans">Open Sans</option></select></label>
            </div>
            {type === 'ROSTER_POSTER' ? (
              <p className="sub">Poster danh sách do hệ thống tự dàn trang theo màu chủ đạo và ảnh nền nên không có khung chữ riêng để chỉnh.</p>
            ) : (
              <>
                <h3>Vị trí các khung chữ</h3>
                <div className="tablewrap">
                  <table>
                    <thead><tr><th>Khung</th><th>x</th><th>y</th><th>rộng</th><th>cao</th><th>cỡ chữ</th><th>căn</th><th>màu</th></tr></thead>
                    <tbody>
                      {rows.map((r) => {
                        const v = config.fields[r.key]!;
                        return (
                          <tr key={r.key}>
                            <td>{r.label}</td>
                            <td>{numInput(v.x, '0', '1', (n) => setText(r.key, { x: n }))}</td>
                            <td>{numInput(v.y, '0', '1', (n) => setText(r.key, { y: n }))}</td>
                            <td>{numInput(v.w, '0.01', '1', (n) => setText(r.key, { w: n }))}</td>
                            <td>{numInput(v.h, '0.01', '1', (n) => setText(r.key, { h: n }))}</td>
                            <td>{numInput(v.fontSize, '1', '20', (n) => setText(r.key, { fontSize: n }))}</td>
                            <td><select value={v.align} onChange={(e) => setText(r.key, { align: e.target.value as HonorTextField['align'] })}><option value="left">Trái</option><option value="center">Giữa</option><option value="right">Phải</option></select></td>
                            <td><input type="color" value={v.color} onChange={(e) => setText(r.key, { color: e.target.value })} /></td>
                          </tr>
                        );
                      })}
                      {photo && (
                        <tr>
                          <td>Ảnh chân dung</td>
                          <td>{numInput(photo.x, '0', '1', (n) => setPhoto({ x: n }))}</td>
                          <td>{numInput(photo.y, '0', '1', (n) => setPhoto({ y: n }))}</td>
                          <td>{numInput(photo.w, '0.01', '1', (n) => setPhoto({ w: n }))}</td>
                          <td>{numInput(photo.h, '0.01', '1', (n) => setPhoto({ h: n }))}</td>
                          <td colSpan={3}>
                            <select value={photo.shape} onChange={(e) => setPhoto({ shape: e.target.value as HonorPhotoField['shape'] })}><option value="CIRCLE">Hình tròn</option><option value="RECT">Hình chữ nhật</option></select>
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </>
            )}
            <div className="honor-background-editor">
              <b>Ảnh nền</b>
              <span className="sub">PNG hoặc JPEG; tối đa 500KB. Ảnh chỉ được lưu khi bạn bấm Lưu mẫu.</span>
              {pendingBg && <span className="sub">Đã chọn: {pendingBg.name} (chưa lưu)</span>}
              {removeBg && <span className="sub">Ảnh nền hiện tại sẽ bị gỡ khi lưu.</span>}
              {!readOnly && (
                <div className="row">
                  <label className="btn honor-file-button">{hasBackground ? 'Đổi ảnh nền' : 'Chọn ảnh nền'}
                    <input hidden type="file" accept="image/png,image/jpeg" onChange={(e) => { chooseBackground(e.target.files?.[0]); e.target.value = ''; }} />
                  </label>
                  {hasBackground && <button type="button" className="btn danger" onClick={dropBackground}>Gỡ ảnh nền</button>}
                  {(pendingBg || removeBg) && <button type="button" className="btn" onClick={undoBackground}>Hoàn tác ảnh nền</button>}
                </div>
              )}
            </div>
          </fieldset>
          {!readOnly && (
            <>
              <div className="row" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
                <button type="button" className="btn" onClick={requestClose}>Hủy</button>
                <button className="btn primary" disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu mẫu'}</button>
              </div>
              {saved && (
                <div className="card" style={{ marginTop: 16 }}>
                  <label className="field">
                    <span>Lý do lưu trữ mẫu</span>
                    <input maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
                  </label>
                  <button className="btn danger" type="button" disabled={busy || !reason.trim()} onClick={() => void archive()}>Lưu trữ mẫu</button>
                </div>
              )}
            </>
          )}
        </form>
        <div style={{ flex: '0 0 440px', maxWidth: '100%' }}>
          <h3 style={{ marginTop: 0 }}>Xem trước</h3>
          <HonorTemplateCanvasPreview layout={layout} type={type} config={config} students={students} bgUrl={previewBg} />
          <div className="card" style={{ marginTop: 14 }}>
            <b>Thử với dữ liệu khác</b>
            <label className="field" style={{ marginTop: 10 }}><span>Họ và tên</span><input maxLength={60} value={sample.fullName} onChange={(e) => setSample({ ...sample, fullName: e.target.value })} /></label>
            <label className="field"><span>Lớp</span><input maxLength={30} value={sample.className} onChange={(e) => setSample({ ...sample, className: e.target.value })} /></label>
            <label className="field"><span>Danh hiệu</span><input maxLength={60} value={sample.awardTitle} onChange={(e) => setSample({ ...sample, awardTitle: e.target.value })} /></label>
            <label className="field"><span>Ảnh chân dung thử (chỉ xem, không lưu)</span><input type="file" accept="image/*" onChange={(e) => { onTryPhoto(e.target.files?.[0]); e.target.value = ''; }} /></label>
          </div>
        </div>
      </div>
      {leaving && (
        <Dialog title="Bạn có thay đổi chưa lưu" onClose={() => setLeaving(false)}>
          <p>Mẫu và ảnh nền bạn vừa chọn chưa được lưu. Bạn muốn làm gì?</p>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn" type="button" onClick={() => setLeaving(false)}>Ở lại chỉnh sửa</button>
            <button className="btn danger" type="button" onClick={onClose}>Không lưu</button>
            <button className="btn primary" type="button" disabled={busy} onClick={() => { void persist().then((okSaved) => { if (okSaved) onClose(); else setLeaving(false); }); }}>Lưu và thoát</button>
          </div>
        </Dialog>
      )}
    </>
  );
}

function HonorTemplateCanvasPreview({ layout, type, config, students, bgUrl }: { layout: HonorTemplateLayout; type: HonorTemplateType; config: HonorConfig; students: HonorData[]; bgUrl: string | null }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const size = getHonorCanvasSize(layout);
  useEffect(() => {
    let cancelled = false;
    const list: HonorCanvasStudent[] = students.map((s, index) => ({
      mssv: s.mssv ?? `SAMPLE${index}`, fullName: s.fullName, className: s.className, faculty: s.faculty,
      awardTitle: s.awardTitle, academicYear: s.academicYear, achievementContent: s.achievementContent,
    }));
    const photoUrl = students[0]?.photoUrl;
    Promise.all([
      bgUrl ? loadHonorImage(bgUrl) : Promise.resolve(undefined),
      photoUrl ? loadHonorImage(photoUrl) : Promise.resolve(undefined),
      loadHonorImage('/brand/cum3logo.png').catch(() => undefined),
    ]).then(async ([background, photo, logo]) => {
      if (cancelled || !canvasRef.current) return;
      const ctx = canvasRef.current.getContext('2d');
      if (!ctx) return;
      const template: HonorCanvasTemplate = { type, layout, config: config as unknown as HonorCanvasTemplate['config'] };
      await renderHonorCanvas(ctx, template, list, { background, photos: photo ? new Map([[list[0].mssv, photo]]) : undefined, logo });
    }).catch(() => { /* xem truoc khong duoc lam hong trang */ });
    return () => { cancelled = true; };
  }, [layout, type, config, students, bgUrl]);
  return (
    <div className="honor-canvas-wrap">
      <canvas ref={canvasRef} width={size.width} height={size.height} aria-label="Xem trước mẫu vinh danh" style={{ display: 'block', width: '100%', height: 'auto' }} />
    </div>
  );
}
