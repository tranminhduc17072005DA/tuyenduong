// Chi tiet & xet duyet ho so tuyen duong (M1 10 bang honor_*): tien trinh, doi chieu DRL/co, anh minh chung BLOB + lightbox, cham 3 trang thai, Khoa ra soat, Doan truong chot & noi dung vinh danh.
import { ChangeEvent, FormEvent, useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  api, apiBlob, ApiError, apiForm, CriterionReviewStatus, FacultyReviewResult, fetchBlobUrl,
  HonorApplicationCriterionDetail, HonorApplicationDetail as DetailDto, HonorDecision, HonorEvidenceFile,
  HonorPublicationHistory, HonorTemplateView, Page,
} from '../api';
import { useAuth } from '../auth';
import { Dialog } from '../components/Dialog';
import { ReasonDialog } from '../components/ReasonDialog';
import {
  CriterionStatusBadge, FACULTY_REVIEW_LABEL, FLAG_LABEL, fmt, HONOR_APP_STATUS, HonorStatusBadge,
} from '../format';

const MAX_IMAGE_BYTES = 500 * 1024;
type Dlg = null | 'faculty' | 'decide' | 'reissue';

function missingHardCriteria(app: DetailDto): HonorApplicationCriterionDetail[] {
  return app.criteria.filter((c) => {
    if (!c.isHard) return false;
    return !c.entry || c.entry.reviewStatus !== 'PASSED';
  });
}

export function HonorApplicationDetail() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const isSchool = user?.role === 'SCHOOL_ADMIN';

  const [app, setApp] = useState<DetailDto | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [dlg, setDlg] = useState<Dlg>(null);
  const [highlightDraft, setHighlightDraft] = useState('');
  const [highlightMsg, setHighlightMsg] = useState('');
  const [reissuedCode, setReissuedCode] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<{ url: string; file: HonorEvidenceFile } | null>(null);
  const [certificateTemplates, setCertificateTemplates] = useState<HonorTemplateView[]>([]);
  const [publications, setPublications] = useState<HonorPublicationHistory[]>([]);
  const [publicationTemplateId, setPublicationTemplateId] = useState('');
  const [publicationFormat, setPublicationFormat] = useState<'PDF' | 'PNG' | 'JPG'>('PDF');

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const data = await api<DetailDto>('GET', `/admin/honors/applications/${id}`);
      setApp(data);
      setHighlightDraft(data.honorHighlight ?? '');
      setError('');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Không tải được chi tiết hồ sơ.');
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    let active = true;
    if (!app || !isSchool) {
      setCertificateTemplates([]);
      setPublications([]);
      setPublicationTemplateId('');
      return () => { active = false; };
    }

    const historyRequest = api<HonorPublicationHistory[]>('GET', `/admin/honors/applications/${app.id}/publications`);
    const request = app.status === 'APPROVED'
      ? Promise.all([
        api<Page<HonorTemplateView>>('GET', '/admin/honor-templates?page=1&limit=100&type=CERTIFICATE&status=ACTIVE'),
        historyRequest,
      ]).then(([templatePage, history]) => ({ templates: templatePage.items, history }))
      : historyRequest.then((history) => ({ templates: [], history }));

    request.then(({ templates, history }) => {
      if (!active) return;
      setCertificateTemplates(templates);
      setPublications(history);
      setPublicationTemplateId((current) =>
        templates.some((template) => template.id === current)
          ? current
          : templates[0]?.id ?? '',
      );
    }).catch((e) => {
      if (active) setError(e instanceof ApiError ? e.message : 'Không tải được mẫu hoặc lịch sử chứng nhận.');
    });

    return () => { active = false; };
  }, [app?.id, app?.status, isSchool]);

  useEffect(() => {
    if (!lightbox) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setLightbox(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightbox]);

  async function saveHighlight(e: FormEvent) {
    e.preventDefault();
    if (!app) return;
    setBusy(true);
    setError('');
    setHighlightMsg('');
    try {
      const updated = await api<DetailDto>('PATCH', `/admin/honors/applications/${app.id}/highlight`, {
        honorHighlight: highlightDraft.trim() || null,
      });
      setApp(updated);
      setHighlightDraft(updated.honorHighlight ?? '');
      setHighlightMsg('Đã lưu nội dung vinh danh.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không lưu được nội dung vinh danh.');
    } finally {
      setBusy(false);
    }
  }

  async function copyText(text: string, label: string) {
    try {
      await navigator.clipboard?.writeText(text);
      setNotice(`Đã sao chép ${label}.`);
    } catch {
      setNotice(`${label}: ${text}`);
    }
  }

  async function deleteEvidence(evidenceId: string) {
    setBusy(true);
    setError('');
    try {
      await api('DELETE', `/admin/honors/evidence/${evidenceId}`);
      if (lightbox?.file.id === evidenceId) setLightbox(null);
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Không xóa được ảnh minh chứng.');
    } finally {
      setBusy(false);
    }
  }

  async function issueCertificate() {
    if (!app || !publicationTemplateId) return;
    setBusy(true);
    setError('');
    try {
      const blob = await apiBlob('POST', `/admin/honors/applications/${app.id}/publications`, {
        templateId: publicationTemplateId,
        format: publicationFormat,
      });
      setNotice('Đã phát hành và lưu chứng nhận.');
      try {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `certificate-${app.mssv}.${publicationFormat.toLowerCase()}`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch {
        setError('Đã phát hành và lưu chứng nhận, nhưng trình duyệt không thể bắt đầu tải xuống.');
      }
      try {
        setPublications(await api<HonorPublicationHistory[]>('GET', `/admin/honors/applications/${app.id}/publications`));
      } catch {
        setError('Đã phát hành và lưu chứng nhận, nhưng không tải được lịch sử mới nhất.');
      }
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Không phát hành được chứng nhận.');
    } finally {
      setBusy(false);
    }
  }

  async function downloadCertificate(publication: HonorPublicationHistory) {
    setBusy(true);
    setError('');
    try {
      const url = await fetchBlobUrl(`/admin/honors/publications/${publication.id}/download`);
      const link = document.createElement('a');
      link.href = url;
      link.download = `certificate-${app?.mssv}-${publication.id.slice(0, 8)}.${publication.format.toLowerCase()}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Không tải được chứng nhận đã phát hành.');
    } finally {
      setBusy(false);
    }
  }

  if (!app) {
    return (
      <>
        {error ? <div className="error" role="alert">{error}</div> : <p>Đang tải…</p>}
        <p><Link to="/tuyen-duong">← Danh sách hồ sơ tuyên dương</Link></p>
      </>
    );
  }

  const locked = app.isLocked;
  const hardFails = missingHardCriteria(app);
  const hardTotal = app.criteria.filter((c) => c.isHard).length;
  const hardPassed = hardTotal - hardFails.length;
  const criterionNames = new Map(app.criteria.map((c) => [c.criterionId, `TC${c.sortOrder} · ${c.name}`]));
  const supplementUrl = `${window.location.origin}/nop-ho-so-tuyen-duong`;
  const ref = app.studentReference;

  // Stepper 4 buoc khop 6 trang thai M1: DRAFT -> SUBMITTED -> FACULTY_REVIEWED / NEEDS_INFO -> APPROVED / REJECTED
  const isFinal = app.status === 'APPROVED' || app.status === 'REJECTED';
  const stepDone1 = app.status !== 'DRAFT' && app.status !== 'SUBMITTED';
  const stepDone2 = app.status === 'FACULTY_REVIEWED' || isFinal;
  const stepDone3 = isFinal;
  const steps: Array<{ label: string; cls: string; current?: boolean }> = [
    {
      label: app.status === 'DRAFT' ? 'Bản nháp' : 'Đã nộp hồ sơ',
      cls: stepDone1 ? 'done' : 'now',
      current: app.status === 'DRAFT' || app.status === 'SUBMITTED',
    },
    {
      label: app.status === 'NEEDS_INFO' ? 'Bổ sung thông tin' : 'Khoa rà soát',
      cls: app.status === 'NEEDS_INFO' ? 'warn now' : stepDone2 ? 'done' : app.status === 'SUBMITTED' ? 'now' : '',
      current: app.status === 'NEEDS_INFO',
    },
    {
      label: 'Đoàn trường xét duyệt',
      cls: stepDone3 ? 'done' : app.status === 'FACULTY_REVIEWED' ? 'now' : '',
      current: app.status === 'FACULTY_REVIEWED',
    },
    {
      label: app.status === 'REJECTED' ? 'Chưa đạt' : 'Hoàn tất (Đạt)',
      cls: app.status === 'APPROVED' ? 'done' : app.status === 'REJECTED' ? 'err' : '',
      current: isFinal,
    },
  ];

  return (
    <>
      <p><Link to="/tuyen-duong">← Danh sách hồ sơ tuyên dương</Link></p>

      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div>
          <h1 style={{ marginBottom: 4 }}>
            <span className="mono">{app.mssv}</span> · {app.fullName}
          </h1>
          <p className="sub">
            <span className="mono">{app.titleCode}</span> · {app.titleName}
            {app.academicYearName ? ` · ${app.academicYearName}` : ''} · {app.facultyName ?? '—'} · Lớp {app.className}{' '}
            <HonorStatusBadge status={app.status} />{' '}
            {locked && <span className="badge draft">Danh hiệu đã khóa sổ</span>}
          </p>
        </div>
        <div className="row">
          <button type="button" className="btn" onClick={() => copyText(supplementUrl, 'link bổ sung hồ sơ')}>
            Sao chép link bổ sung
          </button>
          {!locked && (
            <button type="button" className="btn" onClick={() => setDlg('faculty')}>
              Khoa rà soát
            </button>
          )}
          {isSchool && !locked && (
            <button type="button" className="btn primary" onClick={() => setDlg('decide')}>
              Đoàn trường chốt
            </button>
          )}
        </div>
      </div>

      {error && <div className="error" role="alert">{error}</div>}
      {notice && <div className="notice" role="status">{notice}</div>}

      {isSchool && (
        <section className="card" aria-labelledby="certificate-title">
          <h2 id="certificate-title">Chứng nhận tuyên dương</h2>
          {app.status === 'APPROVED' ? (
            <>
              <div className="row" style={{ alignItems: 'end' }}>
                <label className="field">
                  <span>Mẫu chứng nhận</span>
                  <select
                    value={publicationTemplateId}
                    onChange={(e) => setPublicationTemplateId(e.target.value)}
                    disabled={busy || certificateTemplates.length === 0}
                  >
                    {certificateTemplates.map((template) => (
                      <option key={template.id} value={template.id}>{template.name}</option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>Định dạng</span>
                  <select
                    value={publicationFormat}
                    onChange={(e) => setPublicationFormat(e.target.value as 'PDF' | 'PNG' | 'JPG')}
                    disabled={busy}
                  >
                    <option value="PDF">PDF</option>
                  </select>
                </label>
                <button
                  type="button"
                  className="btn primary"
                  onClick={issueCertificate}
                  disabled={busy || !publicationTemplateId}
                >
                  Phát hành &amp; tải chứng nhận
                </button>
              </div>
              <p className="sub">
                Cần ảnh PNG/JPG, khung ảnh, banner hoặc xuất hàng loạt? Dùng <Link to="/tuyen-duong/vinh-danh">Studio vinh danh</Link> (chọn nguồn “Hồ sơ tuyên dương đã duyệt”).
              </p>
              {certificateTemplates.length === 0 && (
                <p className="sub">Chưa có mẫu chứng nhận đang hoạt động. Hãy tạo hoặc kích hoạt mẫu trong mục Quản lý mẫu.</p>
              )}
            </>
          ) : (
            <p className="sub">Hồ sơ chưa được duyệt; chỉ có thể xem các chứng nhận đã phát hành trước đó.</p>
          )}
          <h3>Lịch sử phát hành</h3>
          {publications.length === 0 ? (
            <p className="sub">Chưa phát hành chứng nhận cho hồ sơ này.</p>
          ) : (
            <ul className="timeline">
              {publications.map((publication) => (
                <li key={publication.id}>
                  <div>
                    <b>{publication.templateName}</b> · {publication.format}
                    {publication.sizeBytes != null && ` · ${Math.ceil(publication.sizeBytes / 1024)} KB`}
                    <div className="when">{fmt(publication.createdAt)}</div>
                  </div>
                  <button type="button" className="btn" disabled={busy} onClick={() => downloadCertificate(publication)}>
                    Tải bản đã lưu
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {reissuedCode && (
        <div className="code-reveal" role="status">
          <b>Mã truy cập mới đã được cấp (chỉ hiển thị một lần — vui lòng gửi cho sinh viên {app.mssv}):</b>
          <div>
            <span className="code-val">{reissuedCode}</span>
            <button type="button" className="btn" onClick={() => copyText(reissuedCode, `mã truy cập ${reissuedCode}`)}>
              Sao chép mã
            </button>
          </div>
        </div>
      )}

      {app.status === 'NEEDS_INFO' && (
        <div className="error" role="status">
          <b>Hồ sơ đang yêu cầu bổ sung thông tin.</b>{' '}
          {app.decisionNote || app.facultyNote || 'Xem nhận xét ở từng tiêu chí bên dưới.'}
        </div>
      )}
      {locked && <div className="notice">Danh hiệu đã khóa sổ: chỉ xem lịch sử và minh chứng, không thể sửa hoặc đổi kết luận.</div>}

      <ol className="stepper" aria-label="Tiến trình xét duyệt">
        {steps.map((s) => (
          <li key={s.label} className={s.cls} aria-current={s.current ? 'step' : undefined}>{s.label}</li>
        ))}
      </ol>

      <div className="cols2">
        <div>
          <div className="card">
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
              <h2 style={{ margin: 0 }}>Tiêu chí &amp; minh chứng ({app.criteria.length})</h2>
              <span className="badge info">Tiêu chí cứng đạt: {hardPassed}/{hardTotal}</span>
            </div>

            {app.criteria.map((c) => (
              <CriterionBlock
                key={c.criterionId}
                appId={app.id}
                criterion={c}
                locked={locked}
                parentBusy={busy}
                onUpdated={(updated) => { setApp(updated); setError(''); }}
                onReload={load}
                onError={setError}
                onPreview={(url, file) => setLightbox({ url, file })}
                onDeleteEvidence={deleteEvidence}
              />
            ))}
          </div>
        </div>

        <div>
          <div className="card">
            <h2>Sinh viên &amp; đối chiếu điểm danh</h2>
            <dl className="kv">
              <dt>MSSV</dt><dd className="mono">{app.mssv}</dd>
              <dt>Họ tên</dt><dd>{app.fullName}</dd>
              <dt>Lớp</dt><dd>{app.className}</dd>
              <dt>Khoa</dt><dd>{app.facultyName ?? '—'}</dd>
              <dt>Nộp lúc</dt><dd>{app.submittedAt ? fmt(app.submittedAt) : 'Chưa nộp (bản nháp)'}</dd>
              <dt>Mã truy cập</dt>
              <dd>
                {app.hasAccessCode ? 'Đã cấp (mã cũ chỉ xem 1 lần)' : 'Chưa có'}
                {app.accessCodeLockedUntil && (
                  <small className="hint" style={{ color: 'var(--err-fg)' }}>
                    Tạm khóa nhập sai tới {fmt(app.accessCodeLockedUntil)}
                  </small>
                )}
                {isSchool && (
                  <div style={{ marginTop: 6 }}>
                    <button type="button" className="btn" onClick={() => setDlg('reissue')}>Cấp lại mã truy cập</button>
                  </div>
                )}
              </dd>
            </dl>

            <hr style={{ border: 0, borderTop: '1px solid var(--divider)', margin: '14px 0' }} />

            {!ref && <p className="sub" style={{ margin: 0 }}>Không có dữ liệu đối chiếu.</p>}
            {ref && !ref.foundInAttendance && (
              <div className="notice" style={{ marginBottom: 0 }}>
                Sinh viên chưa có hồ sơ trong hệ thống điểm danh (chưa từng check-in sự kiện).
              </div>
            )}
            {ref && ref.foundInAttendance && (
              <>
                <div className="row" style={{ marginBottom: 10 }}>
                  <span className="badge info">Đã duyệt: {ref.attendanceCount} sự kiện</span>
                  <span className="badge ok">Tổng ĐRL: {ref.totalDrl} điểm</span>
                  {ref.profileLocked && <span className="badge wait">Hồ sơ ĐRL đang khóa</span>}
                  {ref.mergedInto && <span className="badge wait">Đã gộp vào {ref.mergedInto}</span>}
                </div>
                {ref.flagCount > 0 ? (
                  <div className="error" style={{ marginBottom: 0 }}>
                    <b>Cảnh báo điểm danh ({ref.flagCount} cờ):</b>
                    <div style={{ marginTop: 6 }}>
                      {ref.flags.map((f) => (
                        <span key={f.code} className={`flag ${f.code === 'MANUAL_ENTRY' ? 'info' : ''}`}>
                          {FLAG_LABEL[f.code] ?? f.code} × {f.count}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="sub" style={{ margin: 0 }}>Không có cờ cảnh báo điểm danh.</p>
                )}
              </>
            )}
          </div>

          <div className="card citation-box">
            <h2>Nội dung vinh danh (CN 4)</h2>
            <p className="sub" style={{ marginBottom: 10 }}>
              Lưu trích dẫn thành tích tiêu biểu phục vụ xuất giấy khen và ấn phẩm tuyên dương.
            </p>
            {isSchool && !locked ? (
              <form onSubmit={saveHighlight}>
                <label className="field" style={{ marginBottom: 10 }}>
                  <span>Nội dung vinh danh</span>
                  <textarea
                    rows={3}
                    maxLength={1000}
                    placeholder="Ví dụ: Đạt danh hiệu Sinh viên 5 tốt cấp Trường, tích cực trong hoạt động tình nguyện khoa CNTT..."
                    value={highlightDraft}
                    onChange={(e) => { setHighlightDraft(e.target.value); setHighlightMsg(''); }}
                  />
                </label>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <button type="submit" className="btn primary" disabled={busy}>Lưu nội dung vinh danh</button>
                  {highlightMsg && <span className="badge ok" role="status">{highlightMsg}</span>}
                </div>
              </form>
            ) : (
              <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>
                {app.honorHighlight || <span className="sub">Chưa soạn nội dung vinh danh.</span>}
              </p>
            )}
          </div>

          <div className="card">
            <h2>Kết quả Khoa &amp; Đoàn trường</h2>
            <dl className="kv">
              <dt>Khoa rà soát</dt>
              <dd>
                {app.facultyReviewedAt ? (
                  <>
                    <b>{fmt(app.facultyReviewedAt)}</b>
                    {app.facultyNote && <div style={{ marginTop: 4 }}>{app.facultyNote}</div>}
                  </>
                ) : <span className="sub">Chưa rà soát</span>}
              </dd>
              <dt>Đoàn trường chốt</dt>
              <dd>
                {app.reviewedAt ? (
                  <>
                    <HonorStatusBadge status={app.status} /> · <b>{fmt(app.reviewedAt)}</b>
                    {app.decisionNote && <div style={{ marginTop: 4 }}>{app.decisionNote}</div>}
                  </>
                ) : <span className="sub">Chưa có quyết định cuối</span>}
              </dd>
            </dl>
          </div>

          <div className="card">
            <h2>Lịch sử xét duyệt ({app.logs.length})</h2>
            {app.logs.length === 0 && <p className="sub" style={{ margin: 0 }}>Chưa có lịch sử thao tác.</p>}
            <ul className="timeline">
              {[...app.logs].reverse().map((l) => (
                <li key={l.id}>
                  <div>
                    <b>{statusText(l.toStatus)}</b>
                    {l.criterionId && criterionNames.get(l.criterionId) && (
                      <span className="sub"> · {criterionNames.get(l.criterionId)}</span>
                    )}
                  </div>
                  <div className="when">
                    {l.actorName ?? (l.actorType === 'STUDENT' ? 'Sinh viên' : 'Hệ thống')} · {fmt(l.createdAt)}
                  </div>
                  {l.fromStatus && l.fromStatus !== l.toStatus && (
                    <div className="sub" style={{ margin: '2px 0' }}>
                      {statusText(l.fromStatus)} → {statusText(l.toStatus)}
                    </div>
                  )}
                  {l.comment && <div style={{ marginTop: 2 }}>{l.comment}</div>}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      {dlg === 'faculty' && (
        <FacultyReviewDialog
          currentNote={app.facultyNote ?? ''}
          onClose={() => setDlg(null)}
          onSubmit={async (result, note) => {
            const updated = await api<DetailDto>('POST', `/admin/honors/applications/${app.id}/faculty-review`, {
              result,
              ...(note ? { note } : {}),
            });
            setApp(updated);
            setNotice(`Đã ghi nhận Khoa rà soát: ${FACULTY_REVIEW_LABEL[result]}.`);
            window.dispatchEvent(new Event('notifications-changed'));
          }}
        />
      )}

      {dlg === 'decide' && (
        <DecideDialog
          initialHighlight={highlightDraft}
          failedHard={hardFails}
          onClose={() => setDlg(null)}
          onSubmit={async (decision, note, honorHighlight) => {
            const updated = await api<DetailDto>('POST', `/admin/honors/applications/${app.id}/decide`, {
              decision,
              ...(note ? { note } : {}),
              honorHighlight: honorHighlight || null,
            });
            setApp(updated);
            setHighlightDraft(updated.honorHighlight ?? '');
            setNotice(`Đã kết luận hồ sơ: ${HONOR_APP_STATUS[decision][0]}.`);
            window.dispatchEvent(new Event('notifications-changed'));
          }}
        />
      )}

      {dlg === 'reissue' && (
        <ReasonDialog
          title={`Cấp lại mã truy cập cho ${app.mssv}`}
          label="Lý do cấp lại mã"
          confirmText="Cấp lại mã"
          onClose={() => setDlg(null)}
          onSubmit={async (reason) => {
            const res = await api<{ mssv: string; accessCode: string }>(
              'POST',
              `/admin/honors/students/${app.mssv}/reissue-access-code`,
              { reason },
            );
            setReissuedCode(res.accessCode);
            await load();
          }}
        />
      )}

      {lightbox && (
        <div
          className="overlay"
          role="dialog"
          aria-modal="true"
          aria-label={`Xem ảnh ${lightbox.file.originalName}`}
          onClick={(e) => { if (e.target === e.currentTarget) setLightbox(null); }}
        >
          <div className="lightbox-box">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <div>
                <b>{lightbox.file.originalName}</b>
                <span className="sub">
                  {' '}· {Math.max(1, Math.round(lightbox.file.sizeBytes / 1024))} KB ·{' '}
                  {lightbox.file.uploadedBy ? 'Cán bộ tải lên' : 'Sinh viên tải lên'} · {fmt(lightbox.file.createdAt)}
                </span>
              </div>
              <div className="row">
                <a className="btn" href={lightbox.url} download={lightbox.file.originalName}>Tải xuống</a>
                <button type="button" className="btn primary" onClick={() => setLightbox(null)}>Đóng</button>
              </div>
            </div>
            <img className="lightbox-img" src={lightbox.url} alt={lightbox.file.originalName} />
          </div>
        </div>
      )}
    </>
  );
}

function statusText(code: string): string {
  return (HONOR_APP_STATUS as Record<string, [string, string]>)[code]?.[0]
    ?? (code === 'PASSED' ? 'Đạt' : code === 'FAILED' ? 'Chưa đạt' : code === 'NEEDS_INFO' ? 'Bổ sung thông tin' : code === 'PENDING' ? 'Chờ chấm' : code);
}

interface CriterionBlockProps {
  appId: string;
  criterion: HonorApplicationCriterionDetail;
  locked: boolean;
  parentBusy: boolean;
  onUpdated: (app: DetailDto) => void;
  onReload: () => Promise<void>;
  onError: (msg: string) => void;
  onPreview: (url: string, file: HonorEvidenceFile) => void;
  onDeleteEvidence: (evidenceId: string) => Promise<void>;
}

function CriterionBlock({
  appId, criterion: c, locked, parentBusy, onUpdated, onReload, onError, onPreview, onDeleteEvidence,
}: CriterionBlockProps) {
  const entry = c.entry;
  const [reviewStatus, setReviewStatus] = useState<Exclude<CriterionReviewStatus, 'PENDING'>>(
    entry && entry.reviewStatus !== 'PENDING' ? entry.reviewStatus : 'PASSED',
  );
  const [reviewNote, setReviewNote] = useState(entry?.reviewNote ?? '');
  const [localErr, setLocalErr] = useState('');
  const [busy, setBusy] = useState(false);

  const [editingEntry, setEditingEntry] = useState(false);
  const [content, setContent] = useState(entry?.content ?? '');
  const [achievedPeriod, setAchievedPeriod] = useState(entry?.achievedPeriod ?? '');
  const [confirmingUnit, setConfirmingUnit] = useState(entry?.confirmingUnit ?? '');
  const [entryNote, setEntryNote] = useState(entry?.note ?? '');

  useEffect(() => {
    if (!entry) return;
    setReviewStatus(entry.reviewStatus !== 'PENDING' ? entry.reviewStatus : 'PASSED');
    setReviewNote(entry.reviewNote ?? '');
    setContent(entry.content);
    setAchievedPeriod(entry.achievedPeriod);
    setConfirmingUnit(entry.confirmingUnit);
    setEntryNote(entry.note ?? '');
  }, [entry]);

  async function submitReview(e: FormEvent) {
    e.preventDefault();
    if (reviewStatus !== 'PASSED' && !reviewNote.trim()) {
      setLocalErr('Cần nhập nhận xét khi chấm Chưa đạt hoặc Bổ sung thông tin.');
      return;
    }
    setBusy(true);
    setLocalErr('');
    onError('');
    try {
      const updated = await api<DetailDto>(
        'POST',
        `/admin/honors/applications/${appId}/criteria/${c.criterionId}/review`,
        { status: reviewStatus, ...(reviewNote.trim() ? { reviewNote: reviewNote.trim() } : {}) },
      );
      onUpdated(updated);
      window.dispatchEvent(new Event('notifications-changed'));
    } catch (err) {
      setLocalErr(err instanceof ApiError ? err.message : 'Không lưu được kết quả chấm tiêu chí.');
    } finally {
      setBusy(false);
    }
  }

  async function saveEntry(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setLocalErr('');
    try {
      const updated = await api<DetailDto>(
        'PUT',
        `/admin/honors/applications/${appId}/criteria/${c.criterionId}`,
        {
          content: content.trim(),
          achievedPeriod: achievedPeriod.trim(),
          confirmingUnit: confirmingUnit.trim(),
          note: entryNote.trim() || null,
        },
      );
      setEditingEntry(false);
      onUpdated(updated);
    } catch (err) {
      setLocalErr(err instanceof ApiError ? err.message : 'Không lưu được thông tin tiêu chí.');
    } finally {
      setBusy(false);
    }
  }

  async function handleUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_IMAGE_BYTES) {
      setLocalErr('Ảnh minh chứng vượt quá 500KB. Vui lòng chọn ảnh nhẹ hơn.');
      return;
    }
    setBusy(true);
    setLocalErr('');
    try {
      const form = new FormData();
      form.append('file', file);
      await apiForm('POST', `/admin/honors/applications/${appId}/criteria/${c.criterionId}/evidence`, form);
      await onReload();
    } catch (err) {
      setLocalErr(err instanceof ApiError ? err.message : 'Không tải lên được ảnh minh chứng.');
    } finally {
      setBusy(false);
    }
  }

  const disabled = busy || parentBusy;
  const tcCode = `TC${c.sortOrder}`;

  return (
    <section className="honor-criterion" aria-label={`Tiêu chí ${tcCode}`}>
      <div className="honor-criterion-head">
        <div>
          <b><span className="mono">{tcCode}</span> · {c.name}</b>
          <div style={{ marginTop: 4 }} className="row">
            <span className={`badge ${c.isHard ? 'err' : c.isRequired ? 'info' : 'draft'}`}>
              {c.isHard ? 'Tiêu chí cứng' : c.isRequired ? 'Tiêu chí thường' : 'Khuyến khích'}
            </span>
          </div>
        </div>
        <div>
          {entry ? <CriterionStatusBadge status={entry.reviewStatus} /> : <span className="badge draft">Chưa khai báo</span>}
        </div>
      </div>

      {c.description && <p className="sub" style={{ marginBottom: 8 }}>{c.description}</p>}

      {localErr && <div className="error" role="alert">{localErr}</div>}

      {!entry && !editingEntry && (
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span className="sub" style={{ margin: 0 }}>Sinh viên chưa khai báo tiêu chí này.</span>
          {!locked && (
            <button type="button" className="btn" onClick={() => setEditingEntry(true)}>+ Nhập hộ thông tin</button>
          )}
        </div>
      )}

      {editingEntry && (
        <form onSubmit={saveEntry} className="honor-review-box" style={{ marginBottom: 10 }}>
          <label className="field">
            <span>Nội dung đáp ứng *</span>
            <textarea rows={2} required value={content} onChange={(e) => setContent(e.target.value)} />
          </label>
          <div className="grid2">
            <label className="field">
              <span>Thời gian đạt *</span>
              <input required maxLength={120} value={achievedPeriod} onChange={(e) => setAchievedPeriod(e.target.value)} />
            </label>
            <label className="field">
              <span>Đơn vị xác nhận *</span>
              <input required maxLength={200} value={confirmingUnit} onChange={(e) => setConfirmingUnit(e.target.value)} />
            </label>
          </div>
          <label className="field">
            <span>Ghi chú thêm</span>
            <input value={entryNote} onChange={(e) => setEntryNote(e.target.value)} />
          </label>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={() => setEditingEntry(false)}>Hủy</button>
            <button type="submit" className="btn primary" disabled={disabled}>Lưu khai báo</button>
          </div>
        </form>
      )}

      {entry && !editingEntry && (
        <>
          <dl className="kv" style={{ marginBottom: 10 }}>
            <dt>Khai báo</dt><dd>{entry.content}</dd>
            <dt>Thời gian đạt</dt><dd>{entry.achievedPeriod}</dd>
            <dt>Đơn vị xác nhận</dt><dd>{entry.confirmingUnit}</dd>
            {entry.note && <><dt>Ghi chú SV</dt><dd>{entry.note}</dd></>}
          </dl>

          <div style={{ marginBottom: 10 }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <b style={{ fontSize: 14 }}>Ảnh minh chứng ({entry.evidences.length}/{c.maxFiles})</b>
              <div className="row">
                {!locked && (
                  <button type="button" className="link" onClick={() => setEditingEntry(true)}>Sửa nội dung</button>
                )}
                {!locked && entry.evidences.length < c.maxFiles && (
                  <label className="btn" style={{ padding: '5px 10px', fontSize: 13 }}>
                    + Tải ảnh
                    <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={handleUpload} disabled={disabled} />
                  </label>
                )}
              </div>
            </div>
            {entry.evidences.length === 0 ? (
              <p className="sub" style={{ margin: '4px 0 0' }}>Chưa có ảnh minh chứng (hoặc đã tự động xóa sau 2 năm lưu trữ).</p>
            ) : (
              <div className="evidence-grid">
                {entry.evidences.map((f) => (
                  <EvidenceThumb
                    key={f.id}
                    file={f}
                    canDelete={!locked && !disabled}
                    onPreview={onPreview}
                    onDelete={() => onDeleteEvidence(f.id)}
                  />
                ))}
              </div>
            )}
          </div>

          {!locked ? (
            <form onSubmit={submitReview} className="honor-review-box">
              <div className="review-pills" role="group" aria-label={`Trạng thái tiêu chí ${tcCode}`}>
                <button
                  type="button"
                  className={`review-pill ok${reviewStatus === 'PASSED' ? ' on' : ''}`}
                  aria-pressed={reviewStatus === 'PASSED'}
                  onClick={() => { setReviewStatus('PASSED'); setLocalErr(''); }}
                >
                  Đạt
                </button>
                <button
                  type="button"
                  className={`review-pill wait${reviewStatus === 'NEEDS_INFO' ? ' on' : ''}`}
                  aria-pressed={reviewStatus === 'NEEDS_INFO'}
                  onClick={() => { setReviewStatus('NEEDS_INFO'); setLocalErr(''); }}
                >
                  Bổ sung thông tin
                </button>
                <button
                  type="button"
                  className={`review-pill err${reviewStatus === 'FAILED' ? ' on' : ''}`}
                  aria-pressed={reviewStatus === 'FAILED'}
                  onClick={() => { setReviewStatus('FAILED'); setLocalErr(''); }}
                >
                  Chưa đạt
                </button>
              </div>
              <div className="row" style={{ alignItems: 'flex-end' }}>
                <label className="field" style={{ flex: 1, marginBottom: 0 }}>
                  <span>Nhận xét tiêu chí {reviewStatus !== 'PASSED' ? '*' : '(không bắt buộc)'}</span>
                  <input
                    value={reviewNote}
                    maxLength={1000}
                    placeholder="Nhận xét chi tiết gửi Khoa / Sinh viên"
                    onChange={(e) => setReviewNote(e.target.value)}
                  />
                </label>
                <button type="submit" className="btn primary" disabled={disabled}>Lưu đánh giá</button>
              </div>
              {entry.reviewedAt && (
                <small className="hint">Cập nhật chấm gần nhất lúc {fmt(entry.reviewedAt)}.</small>
              )}
            </form>
          ) : (
            entry.reviewNote && (
              <div className="honor-review-box">
                <b>Nhận xét:</b> {entry.reviewNote}
              </div>
            )
          )}
        </>
      )}
    </section>
  );
}

function EvidenceThumb({
  file, canDelete, onPreview, onDelete,
}: {
  file: HonorEvidenceFile;
  canDelete: boolean;
  onPreview: (url: string, file: HonorEvidenceFile) => void;
  onDelete: () => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let created: string | null = null;
    fetchBlobUrl(`/admin/honors/evidence/${file.id}`)
      .then((u) => {
        if (cancelled) {
          URL.revokeObjectURL?.(u);
          return;
        }
        created = u;
        setUrl(u);
        setFailed(false);
      })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL?.(created);
    };
  }, [file.id]);

  return (
    <div className="evidence-item">
      <button
        type="button"
        className="evidence-thumb"
        disabled={!url}
        aria-label={`Phóng to ${file.originalName}`}
        onClick={() => url && onPreview(url, file)}
      >
        {url && <img src={url} alt={file.originalName} />}
        {!url && <span className="sub" style={{ fontSize: 12 }}>{failed ? 'Lỗi tải ảnh' : 'Đang tải…'}</span>}
      </button>
      <div className="evidence-name" title={file.originalName}>{file.originalName}</div>
      {canDelete && (
        <button type="button" className="link danger" style={{ fontSize: 12, textAlign: 'left' }} onClick={onDelete}>
          Xóa ảnh
        </button>
      )}
    </div>
  );
}

function FacultyReviewDialog({
  currentNote, onClose, onSubmit,
}: {
  currentNote: string;
  onClose: () => void;
  onSubmit: (result: FacultyReviewResult, note: string) => Promise<void>;
}) {
  const [result, setResult] = useState<FacultyReviewResult>('RECOMMEND_APPROVE');
  const [note, setNote] = useState(currentNote);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const needNote = result !== 'RECOMMEND_APPROVE';

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (needNote && !note.trim()) {
      setError('Cần nhập ghi chú khi đề xuất Chưa đạt hoặc Yêu cầu bổ sung.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onSubmit(result, note.trim());
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không gửi được kết quả rà soát.');
      setBusy(false);
    }
  }

  return (
    <Dialog title="Khoa rà soát hồ sơ" onClose={onClose}>
      <form onSubmit={submit}>
        {error && <div className="error" role="alert">{error}</div>}
        {(['RECOMMEND_APPROVE', 'NEEDS_INFO', 'RECOMMEND_REJECT'] as const).map((k) => (
          <label key={k} className="check">
            <input type="radio" name="facultyResult" value={k} checked={result === k} onChange={() => setResult(k)} />
            <span>{FACULTY_REVIEW_LABEL[k]}</span>
          </label>
        ))}
        <label className="field">
          <span>Ghi chú rà soát{needNote ? ' *' : ' (không bắt buộc)'}</span>
          <textarea rows={3} maxLength={1000} required={needNote} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onClose}>Hủy</button>
          <button type="submit" className="btn primary" disabled={busy || (needNote && !note.trim())}>
            {busy ? 'Đang gửi…' : 'Gửi kết quả rà soát'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function DecideDialog({
  initialHighlight, failedHard, onClose, onSubmit,
}: {
  initialHighlight: string;
  failedHard: HonorApplicationCriterionDetail[];
  onClose: () => void;
  onSubmit: (decision: HonorDecision, note: string, honorHighlight: string) => Promise<void>;
}) {
  const [decision, setDecision] = useState<HonorDecision>(failedHard.length === 0 ? 'APPROVED' : 'NEEDS_INFO');
  const [note, setNote] = useState('');
  const [honorHighlight, setHonorHighlight] = useState(initialHighlight);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const needNote = decision !== 'APPROVED';

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (needNote && !note.trim()) {
      setError('Cần nhập nhận xét khi kết luận Chưa đạt hoặc Yêu cầu bổ sung.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onSubmit(decision, note.trim(), honorHighlight.trim());
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không lưu được quyết định.');
      setBusy(false);
    }
  }

  return (
    <Dialog title="Đoàn trường xét duyệt & chốt hồ sơ" onClose={onClose}>
      <form onSubmit={submit}>
        {error && <div className="error" role="alert">{error}</div>}
        <label className="check">
          <input type="radio" name="decision" value="APPROVED" checked={decision === 'APPROVED'} onChange={() => setDecision('APPROVED')} />
          <span>Đạt — Công nhận danh hiệu</span>
        </label>
        <label className="check">
          <input type="radio" name="decision" value="NEEDS_INFO" checked={decision === 'NEEDS_INFO'} onChange={() => setDecision('NEEDS_INFO')} />
          <span>Bổ sung thông tin — Yêu cầu hoàn thiện</span>
        </label>
        <label className="check">
          <input type="radio" name="decision" value="REJECTED" checked={decision === 'REJECTED'} onChange={() => setDecision('REJECTED')} />
          <span>Chưa đạt — Không công nhận danh hiệu</span>
        </label>

        {decision === 'APPROVED' && failedHard.length > 0 && (
          <div className="error">
            Còn {failedHard.length} tiêu chí cứng chưa đạt: {failedHard.map((c) => c.name).join(', ')}.
          </div>
        )}

        <label className="field">
          <span>Nhận xét kết luận{needNote ? ' *' : ' (không bắt buộc)'}</span>
          <textarea rows={3} maxLength={1000} required={needNote} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <label className="field">
          <span>Nội dung vinh danh (CN 4 — giấy khen / ấn phẩm)</span>
          <textarea rows={2} maxLength={1000} value={honorHighlight} onChange={(e) => setHonorHighlight(e.target.value)} />
        </label>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onClose}>Hủy</button>
          <button type="submit" className="btn primary" disabled={busy || (needNote && !note.trim())}>
            {busy ? 'Đang lưu…' : 'Xác nhận quyết định'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
