// Danh sach ho so tuyen duong (CN 2.2, 2.3): loc theo danh hieu, khoa, trang thai, tim MSSV/ho ten/lop va mo chi tiet xet duyet.
import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  api, ApiError, HonorApplicationSummary, HonorSummary, Page, qs, Unit,
} from '../api';
import { useAuth } from '../auth';
import { Pagination } from '../components/Pagination';
import { fmt, HONOR_APP_STATUS, HonorStatusBadge } from '../format';

const PAGE_SIZE = 20;
const STATUS_KEYS = ['DRAFT', 'SUBMITTED', 'FACULTY_REVIEWED', 'NEEDS_INFO', 'APPROVED', 'REJECTED'] as const;

export function HonorApplications() {
  const { user } = useAuth();
  const isSchool = user?.role === 'SCHOOL_ADMIN';
  const [params, setParams] = useSearchParams();
  const titleId = params.get('titleId') ?? '';
  const facultyUnitId = params.get('facultyUnitId') ?? '';
  const status = params.get('status') ?? '';
  const q = params.get('q') ?? '';
  const page = Math.max(1, Number(params.get('page') ?? 1) || 1);

  const [search, setSearch] = useState(q);
  const [titles, setTitles] = useState<HonorSummary[]>([]);
  const [faculties, setFaculties] = useState<Unit[]>([]);
  const [data, setData] = useState<Page<HonorApplicationSummary> | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyLock, setBusyLock] = useState(false);

  const setParam = (changes: Record<string, string>, resetPage = true) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      for (const [k, v] of Object.entries(changes)) (v ? next.set(k, v) : next.delete(k));
      if (resetPage) next.delete('page');
      return next;
    }, { replace: true });

  useEffect(() => {
    const t = setTimeout(() => { if (search !== q) setParam({ q: search.trim() }); }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const loadMeta = useCallback(() => {
    api<HonorSummary[]>('GET', '/admin/honors').then(setTitles).catch(() => {});
    if (isSchool) {
      api<Page<Unit>>('GET', '/admin/units?limit=100')
        .then((p) => setFaculties(p.items.filter((u) => u.type === 'FACULTY')))
        .catch(() => {});
    }
  }, [isSchool]);

  const loadList = useCallback(() => {
    setError('');
    const query = qs({ titleId, facultyUnitId, status, q, page, limit: PAGE_SIZE });
    api<Page<HonorApplicationSummary>>('GET', `/admin/honors/applications${query}`)
      .then(setData)
      .catch((e) => setError(e instanceof ApiError ? e.message : 'Không tải được danh sách hồ sơ tuyên dương.'));
  }, [titleId, facultyUnitId, status, q, page]);

  useEffect(() => { loadMeta(); }, [loadMeta]);
  useEffect(() => { loadList(); }, [loadList]);

  const selectedTitle = titles.find((h) => h.id === titleId) ?? null;

  async function toggleTitleLock(h: HonorSummary) {
    setBusyLock(true);
    setError('');
    setNotice('');
    try {
      await api('POST', `/admin/honors/${h.id}/${h.isLocked ? 'unlock' : 'lock'}`);
      setNotice(h.isLocked ? `Đã mở khóa sổ danh hiệu "${h.name}".` : `Đã khóa sổ danh hiệu "${h.name}".`);
      loadMeta();
      loadList();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Không đổi được trạng thái khóa danh hiệu.');
    } finally {
      setBusyLock(false);
    }
  }

  async function copyPublicLink() {
    const url = `${window.location.origin}/nop-ho-so-tuyen-duong`;
    try {
      await navigator.clipboard?.writeText(url);
      setNotice(`Đã sao chép link cổng sinh viên: ${url}`);
    } catch {
      setNotice(`Link cổng sinh viên: ${url}`);
    }
  }

  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div>
          <h1>Hồ sơ tuyên dương</h1>
          <p className="sub">Kiểm duyệt minh chứng, Khoa rà soát và Đoàn trường xét duyệt 3 trạng thái: Đạt / Chưa đạt / Bổ sung thông tin.</p>
        </div>
        <button type="button" className="btn" onClick={copyPublicLink}>Sao chép link cổng SV</button>
      </div>

      <div className="filters">
        <label className="field">
          <span>Danh hiệu</span>
          <select value={titleId} onChange={(e) => setParam({ titleId: e.target.value })}>
            <option value="">Tất cả danh hiệu</option>
            {titles.map((h) => (
              <option key={h.id} value={h.id}>
                {h.academicYearName ? `[${h.academicYearName}] ` : ''}{h.code} · {h.name}{h.isLocked ? ' (đã khóa)' : ''}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Trạng thái</span>
          <select value={status} onChange={(e) => setParam({ status: e.target.value })}>
            <option value="">Tất cả</option>
            {STATUS_KEYS.map((k) => <option key={k} value={k}>{HONOR_APP_STATUS[k][0]}</option>)}
          </select>
        </label>
        {isSchool && (
          <label className="field">
            <span>Khoa</span>
            <select value={facultyUnitId} onChange={(e) => setParam({ facultyUnitId: e.target.value })}>
              <option value="">Tất cả các khoa</option>
              {faculties.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </label>
        )}
        <label className="field">
          <span>Tìm MSSV, họ tên hoặc lớp</span>
          <input type="search" placeholder="Nhập MSSV, tên SV hoặc lớp" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
      </div>

      {selectedTitle && (
        <div className="notice row" style={{ justifyContent: 'space-between' }}>
          <span>
            <b>{selectedTitle.code} · {selectedTitle.name}</b>
            {selectedTitle.academicYearName ? ` · Năm học ${selectedTitle.academicYearName}` : ''}
            {selectedTitle.submissionCloseAt ? ` · Hạn nộp ${fmt(selectedTitle.submissionCloseAt)}` : ''}
            {' '}· {selectedTitle.criteria.length} tiêu chí
            {selectedTitle.isLocked && <> · <span className="badge err">Đã khóa sổ</span></>}
          </span>
          {isSchool && (
            <button type="button" className="btn" disabled={busyLock} onClick={() => toggleTitleLock(selectedTitle)}>
              {selectedTitle.isLocked ? 'Mở khóa sổ' : 'Khóa sổ danh hiệu'}
            </button>
          )}
        </div>
      )}

      {notice && <div className="notice" role="status">{notice}</div>}
      {error && <div className="error" role="alert">{error}</div>}

      <div className="card tablewrap">
        {!data && !error && <p>Đang tải…</p>}
        {data && data.items.length === 0 && (
          <p className="sub" style={{ margin: 0 }}>
            {titleId || facultyUnitId || status || q ? 'Không tìm thấy hồ sơ nào khớp bộ lọc.' : 'Chưa có hồ sơ tuyên dương nào được nộp.'}
          </p>
        )}
        {data && data.items.length > 0 && (
          <table>
            <thead>
              <tr>
                <th>MSSV</th>
                <th>Họ tên &amp; Lớp</th>
                <th>Khoa</th>
                <th>Danh hiệu</th>
                <th>Nộp lúc</th>
                <th>Cập nhật duyệt</th>
                <th>Trạng thái</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((r) => (
                <tr key={r.id}>
                  <td className="mono"><Link to={`/tuyen-duong/ho-so/${r.id}`}>{r.mssv}</Link></td>
                  <td>
                    <Link to={`/tuyen-duong/ho-so/${r.id}`}><b>{r.fullName}</b></Link>
                    <small className="hint" style={{ marginTop: 2 }}>
                      Lớp {r.className}{r.honorHighlight ? ' · Đã soạn nội dung vinh danh' : ''}
                    </small>
                  </td>
                  <td>{r.facultyName ?? '—'}</td>
                  <td>
                    <span className="mono">{r.titleCode}</span> · {r.titleName}
                    {r.academicYearName && <small className="hint" style={{ marginTop: 2 }}>{r.academicYearName}</small>}
                    {r.isLocked && <> <span className="badge draft">Đã khóa</span></>}
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>{r.submittedAt ? fmt(r.submittedAt) : <span className="sub">Chưa nộp</span>}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {r.reviewedAt ? fmt(r.reviewedAt) : <span className="sub">Chưa duyệt</span>}
                  </td>
                  <td><HonorStatusBadge status={r.status} /></td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <Link className="btn" to={`/tuyen-duong/ho-so/${r.id}`}>Xét duyệt</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {data && <Pagination page={page} total={data.total} limit={PAGE_SIZE} onPage={(p) => setParam({ page: String(p) }, false)} />}
      </div>
    </>
  );
}
