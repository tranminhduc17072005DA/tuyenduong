import {
  ChangeEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  api,
  apiBlobUrl,
  ApiError,
  download,
  fetchBlobUrl,
  Page,
  StudentItem,
} from "../api";
import {
  canvasToBlob,
  HonorCanvasStudent,
  HonorCanvasTemplate,
  getHonorCanvasSize,
  loadHonorImage,
  renderHonorCanvas,
} from "../honor/canvas-renderer";
import { Pagination } from "../components/Pagination";

type HonorType = HonorCanvasTemplate["type"];
type HonorLayout = HonorCanvasTemplate["layout"];
type Template = {
  id: string;
  name: string;
  type: HonorType;
  layout: HonorLayout;
  status: "ACTIVE" | "DRAFT";
  hasBackground: boolean;
  config: HonorCanvasTemplate["config"];
};
type Publication = {
  id: string;
  templateId: string;
  templateName: string;
  templateType: HonorType;
  outputFormat: "PDF" | "PNG" | "JPG";
  academicYear: string;
  awardTitle: string;
  studentCount: number;
  createdAt: string;
  students: Array<{ mssv: string; fullName: string }>;
};
type Profile = { mssv: string; className: string; hasPhoto: boolean };
type StudentSource = "attendance" | "applications";
// Hồ sơ tuyên dương đã duyệt (CN 2) dùng làm nguồn sinh viên thứ hai cho Studio.
type ApprovedApplication = {
  applicationId: string;
  mssv: string;
  fullName: string;
  className: string;
  faculty: string;
  awardTitle: string;
  academicYear: string;
  achievementContent: string | null;
};
type Override = {
  fullName?: string;
  className?: string;
  faculty?: string;
  awardTitle?: string;
  achievementContent?: string;
};

const TYPE_LABEL: Record<HonorType, string> = {
  CERTIFICATE: "Giấy chứng nhận",
  AVATAR_FRAME: "Khung ảnh tuyên dương",
  BANNER: "Banner vinh danh cá nhân",
  ROSTER_POSTER: "Poster danh sách",
};
const sampleStudent: HonorCanvasStudent = {
  mssv: "23211TT3834",
  fullName: "Nguyễn Văn A",
  className: "Lớp 23TT1",
  faculty: "Khoa Công nghệ thông tin",
  awardTitle: "Sinh viên tiêu biểu",
  academicYear: "2026–2027",
  achievementContent: "Thành tích nổi bật trong học tập và hoạt động",
};
const errorText = (error: unknown) =>
  error instanceof Error ? error.message : "Có lỗi xảy ra.";
const academicYearLabel = (value: string) =>
  value && !value.toLowerCase().startsWith("năm học ")
    ? `Năm học ${value}`
    : value;
const approvedQuery = (q = "") =>
  `/admin/honor-publications/approved-applications?page=1&limit=100${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ""}`;
const pageQuery = (q = "") =>
  `/admin/students?page=1&limit=100${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ""}`;

export function HonorStudio() {
  const [tab, setTab] = useState<"studio" | "history">("studio");
  const [templates, setTemplates] = useState<Template[]>([]);
  const [publications, setPublications] = useState<Publication[]>([]);
  const [students, setStudents] = useState<StudentItem[]>([]);
  const [studentCache, setStudentCache] = useState<Record<string, StudentItem>>(
    {},
  );
  const [profiles, setProfiles] = useState<Record<string, Profile>>({});
  const [overrides, setOverrides] = useState<Record<string, Override>>({});
  const [photoFiles, setPhotoFiles] = useState<Record<string, File>>({});
  const [photoImages, setPhotoImages] = useState<
    Map<string, CanvasImageSource>
  >(new Map());
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [source, setSource] = useState<StudentSource>("attendance");
  const [applications, setApplications] = useState<
    Record<string, ApprovedApplication>
  >({});
  const [historyQuery, setHistoryQuery] = useState("");
  const [historyFormat, setHistoryFormat] = useState("");
  const [historyFrom, setHistoryFrom] = useState("");
  const [historyTo, setHistoryTo] = useState("");
  const [historyPage, setHistoryPage] = useState(1);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [academicYear, setAcademicYear] = useState("2026-2027");
  const [awardTitle, setAwardTitle] = useState("Sinh viên tiêu biểu");
  const [format, setFormat] = useState<"PDF" | "PNG" | "JPG">("PDF");
  const [backgroundImage, setBackgroundImage] = useState<
    CanvasImageSource | undefined
  >();
  const [brandLogo, setBrandLogo] = useState<CanvasImageSource | undefined>();
  const pdfPreviewUrls = useRef(new Set<string>());
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const activeTemplates = useMemo(
    () => templates.filter((t) => t.status === "ACTIVE"),
    [templates],
  );
  const selectedTemplate = useMemo(
    () => activeTemplates.find((t) => t.id === selectedTemplateId) ?? null,
    [activeTemplates, selectedTemplateId],
  );
  const activeCanvasTemplate = selectedTemplate;
  const selectedStudents = useMemo(
    () =>
      selectedIds
        .map((id) => studentCache[id])
        .filter((s): s is StudentItem => !!s),
    [selectedIds, studentCache],
  );
  const canvasStudents = useMemo(() => {
    const rows = selectedStudents.map((s): HonorCanvasStudent => {
      const o = overrides[s.mssv] ?? {};
      const p = profiles[s.mssv];
      return {
        mssv: s.mssv,
        fullName: o.fullName?.trim() || s.fullName,
        className: o.className?.trim() || p?.className || "",
        faculty: o.faculty?.trim() || s.faculty?.name || "",
        awardTitle: o.awardTitle?.trim() || awardTitle,
        academicYear: academicYearLabel(academicYear),
        achievementContent:
          o.achievementContent?.trim() || "Thành tích tiêu biểu",
      };
    });
    return rows.length
      ? rows
      : [
          {
            ...sampleStudent,
            awardTitle,
            academicYear: academicYearLabel(academicYear),
          },
        ];
  }, [selectedStudents, overrides, profiles, awardTitle, academicYear]);

  const reload = useCallback(async () => {
    const params = new URLSearchParams({
      page: String(historyPage),
      limit: "20",
    });
    if (historyQuery.trim()) params.set("q", historyQuery.trim());
    if (historyFormat) params.set("format", historyFormat);
    if (historyFrom) params.set("from", historyFrom);
    if (historyTo) params.set("to", historyTo);
    setHistoryLoading(true);
    const [t, p] = await Promise.all([
      api<Page<Template>>("GET", "/admin/honor-templates?page=1&limit=100"),
      api<Page<Publication>>("GET", `/admin/honor-publications?${params}`),
    ]);
    setTemplates(t.items);
    setPublications(p.items);
    setHistoryTotal(p.total);
    setSelectedTemplateId((current) =>
      t.items.some((x) => x.id === current && x.status === "ACTIVE")
        ? current
        : (t.items.find((x) => x.status === "ACTIVE")?.id ?? ""),
    );
    setHistoryLoading(false);
  }, [historyPage, historyQuery, historyFormat, historyFrom, historyTo]);
  useEffect(() => {
    reload().catch((e) => {
      setError(errorText(e));
      setHistoryLoading(false);
    });
  }, [reload]);
  useEffect(() => {
    const refresh = () => {
      reload().catch((e) => setError(errorText(e)));
    };
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [reload]);
  useEffect(() => {
    let cancelled = false;
    loadHonorImage("/brand/cum3logo.png")
      .then((image) => {
        if (!cancelled) setBrandLogo(image);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(
      () =>
        (source === "applications"
          ? api<Page<ApprovedApplication>>("GET", approvedQuery(query)).then(
              (r): [StudentItem[], ApprovedApplication[]] => [
                r.items.map(
                  (a) =>
                    ({
                      mssv: a.mssv,
                      fullName: a.fullName,
                      faculty: { name: a.faculty },
                    }) as unknown as StudentItem,
                ),
                r.items,
              ],
            )
          : api<Page<StudentItem>>("GET", pageQuery(query)).then(
              (r): [StudentItem[], ApprovedApplication[]] => [r.items, []],
            )
        )
          .then(([items, apps]) => {
            if (!cancelled) {
              setStudents(items);
              setStudentCache((s) => ({
                ...s,
                ...Object.fromEntries(items.map((x) => [x.mssv, x])),
              }));
              if (apps.length)
                setApplications((old) => ({
                  ...old,
                  ...Object.fromEntries(apps.map((a) => [a.mssv, a])),
                }));
            }
          })
          .catch((e) => !cancelled && setError(errorText(e))),
      180,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, source]);
  useEffect(() => {
    let cancelled = false;
    for (const mssv of selectedIds) {
      if (!profiles[mssv])
        api<Profile>("GET", `/admin/honor-student-profiles/${mssv}`)
          .then((p) => {
            if (!cancelled) setProfiles((old) => ({ ...old, [mssv]: p }));
          })
          .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [selectedIds, profiles]);
  useEffect(() => {
    let cancelled = false;
    const urls: string[] = [];
    Promise.all(
      selectedIds.map(async (mssv) => {
        try {
          const url = await fetchBlobUrl(
            `/admin/honor-student-profiles/${mssv}/photo`,
          );
          urls.push(url);
          const image = await loadHonorImage(url);
          if (!cancelled)
            setPhotoImages((old) => new Map(old).set(mssv, image));
        } catch {
          /* ảnh sinh viên chưa được tải lên */
        }
      }),
    ).finally(() => {
      if (cancelled) urls.forEach(URL.revokeObjectURL);
    });
    return () => {
      cancelled = true;
      urls.forEach(URL.revokeObjectURL);
    };
  }, [selectedIds]);
  useEffect(() => {
    let cancelled = false;
    let url = "";
    setBackgroundImage(undefined);
    const template = selectedTemplate;
    if (template?.hasBackground)
      fetchBlobUrl(`/admin/honor-templates/${template.id}/background`)
        .then(async (u) => {
          url = u;
          const img = await loadHonorImage(u);
          if (!cancelled) setBackgroundImage(img);
          else URL.revokeObjectURL(u);
        })
        .catch(() => {});
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [selectedTemplate?.id, selectedTemplate?.hasBackground]);
  useEffect(() => {
    if (!canvasRef.current || !activeCanvasTemplate) return;
    const ctx = canvasRef.current.getContext("2d");
    if (!ctx) return;
    renderHonorCanvas(ctx, activeCanvasTemplate, canvasStudents, {
      background: backgroundImage,
      photos: photoImages,
      logo: brandLogo,
    }).catch((e) => setError(errorText(e)));
  }, [
    activeCanvasTemplate,
    canvasStudents,
    backgroundImage,
    photoImages,
    brandLogo,
  ]);
  useEffect(() => {
    const revoke = () => {
      for (const url of pdfPreviewUrls.current) URL.revokeObjectURL(url);
      pdfPreviewUrls.current.clear();
    };
    window.addEventListener("pagehide", revoke);
    return () => window.removeEventListener("pagehide", revoke);
  }, []);

  async function uploadPhoto(mssv: string, file?: File) {
    if (!file) return;
    if (file.size > 500 * 1024) {
      setError("Ảnh chân dung tối đa 500 KB.");
      return;
    }
    const className =
      overrides[mssv]?.className?.trim() ||
      profiles[mssv]?.className?.trim() ||
      "";
    if (!className) {
      setError("Hãy nhập lớp trước khi lưu ảnh chân dung.");
      return;
    }
    try {
      const preview = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () =>
          typeof reader.result === "string"
            ? resolve(reader.result)
            : reject(new Error("Không đọc được ảnh đã chọn."));
        reader.onerror = () => reject(new Error("Không đọc được ảnh đã chọn."));
        reader.readAsDataURL(file);
      });
      const image = await loadHonorImage(preview);
      const body = new FormData();
      body.append("className", className);
      body.append("photo", file);
      await api("PATCH", `/admin/honor-student-profiles/${mssv}`, body);
      setPhotoImages((old) => new Map(old).set(mssv, image));
      setPhotoFiles((old) => ({ ...old, [mssv]: file }));
      setProfiles((old) => ({
        ...old,
        [mssv]: { mssv, className, hasPhoto: true },
      }));
      setMessage(`Đã lưu ảnh chân dung cho ${mssv}.`);
      setError("");
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 404
          ? "Không tìm thấy API lưu ảnh. Hãy build và khởi động lại backend rồi tải ảnh lại."
          : errorText(err),
      );
    }
  }
  function toggleStudent(student: StudentItem) {
    setStudentCache((old) => ({ ...old, [student.mssv]: student }));
    setSelectedIds((old) => {
      if (old.includes(student.mssv))
        return old.filter((x) => x !== student.mssv);
      if (old.length >= 200) {
        setError("Tối đa 200 sinh viên cho mỗi lần phát hành.");
        return old;
      }
      setError("");
      return [...old, student.mssv];
    });
    const app = source === "applications" ? applications[student.mssv] : null;
    if (app)
      setOverrides((old) =>
        old[student.mssv]
          ? old
          : {
              ...old,
              [student.mssv]: {
                awardTitle: app.awardTitle,
                achievementContent: app.achievementContent ?? undefined,
                className: app.className,
              },
            },
      );
  }
  function setOverride(mssv: string, key: keyof Override, value: string) {
    setOverrides((old) => ({ ...old, [mssv]: { ...old[mssv], [key]: value } }));
  }
  function publicationRows(mssvs = selectedIds) {
    return mssvs.map((mssv) => {
      const o = overrides[mssv] ?? {};
      return {
        mssv,
        ...(o.fullName?.trim() ? { fullName: o.fullName.trim() } : {}),
        ...(o.className?.trim() ? { className: o.className.trim() } : {}),
        ...(o.faculty?.trim() ? { faculty: o.faculty.trim() } : {}),
        ...(o.awardTitle?.trim() ? { awardTitle: o.awardTitle.trim() } : {}),
        achievementContent:
          o.achievementContent?.trim() || "Thành tích tiêu biểu",
      };
    });
  }
  function activeBody(formatOverride = format) {
    // Một sinh viên từ hồ sơ đã duyệt: gắn lịch sử vào hồ sơ đó.
    const linked =
      source === "applications" && selectedIds.length === 1
        ? applications[selectedIds[0]]
        : undefined;
    return {
      ...(linked ? { applicationId: linked.applicationId } : {}),
      templateId: selectedTemplate!.id,
      academicYear,
      awardTitle,
      format: formatOverride,
      students: publicationRows(),
    };
  }
  async function previewPdf() {
    if (!selectedTemplate || !selectedIds.length) {
      setError("Chọn mẫu và ít nhất một sinh viên trước.");
      return;
    }
    const viewer = window.open("about:blank", "_blank");
    if (!viewer) {
      setError(
        "Trình duyệt đang chặn tab mới. Hãy cho phép mở tab để xem PDF.",
      );
      return;
    }
    viewer.opener = null;
    viewer.document.title = "Đang tạo bản xem trước";
    viewer.document.body.textContent = "Đang tạo PDF vinh danh...";
    setBusy(true);
    setError("");
    try {
      const url = await apiBlobUrl(
        "POST",
        "/admin/honor-publications/preview",
        activeBody("PDF"),
      );
      pdfPreviewUrls.current.add(url);
      viewer.location.replace(url);
      setMessage("Bản xem trước PDF đã mở trong tab mới.");
    } catch (err) {
      viewer.close();
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  async function persist(body: ReturnType<typeof activeBody>) {
    return api<{ id: string; studentCount: number; createdAt: string }>(
      "POST",
      "/admin/honor-publications",
      body,
    );
  }
  async function exportProduct() {
    if (!selectedTemplate || !selectedIds.length) {
      setError("Chọn mẫu và ít nhất một sinh viên trước.");
      return;
    }
    if (!academicYear.trim() || !awardTitle.trim()) {
      setError("Nhập năm học và danh hiệu.");
      return;
    }
    if (
      selectedTemplate.type === "ROSTER_POSTER" &&
      format !== "PDF" &&
      selectedIds.length > 36
    ) {
      setError("Poster ảnh hỗ trợ tối đa 36 sinh viên để nội dung còn rõ.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (format === "PDF") {
        const saved = await persist(activeBody("PDF"));
        await download(
          `/admin/honor-publications/${saved.id}/file`,
          `vinh-danh-${saved.id}.pdf`,
        );
      } else {
        const mssvGroups =
          selectedTemplate.type === "ROSTER_POSTER"
            ? [selectedIds]
            : selectedIds.map((mssv) => [mssv]);
        for (const ids of mssvGroups) {
          const groupStudents = canvasStudents.filter((s) =>
            ids.includes(s.mssv),
          );
          const payload = {
            ...activeBody(format),
            students: publicationRows(ids),
          };
          const exportCanvas = document.createElement("canvas");
          const context = exportCanvas.getContext("2d");
          if (!context) throw new Error("Trình duyệt không hỗ trợ Canvas.");
          await renderHonorCanvas(context, selectedTemplate, groupStudents, {
            background: backgroundImage,
            photos: photoImages,
            logo: brandLogo,
          });
          const blob = await canvasToBlob(exportCanvas, format);
          const body = new FormData();
          body.append("payload", JSON.stringify(payload));
          body.append("file", blob, `honor.${format.toLowerCase()}`);
          const saved = await api<{ id: string }>(
            "POST",
            "/admin/honor-publications/rendered",
            body,
          );
          await download(
            `/admin/honor-publications/${saved.id}/file`,
            `vinh-danh-${saved.id}.${format.toLowerCase()}`,
          );
          await new Promise((r) => setTimeout(r, 180));
        }
      }
      setMessage("Đã xuất sản phẩm và lưu lịch sử.");
      await reload();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  async function downloadPublication(row: Publication) {
    try {
      await download(
        `/admin/honor-publications/${row.id}/file`,
        `vinh-danh-${row.id}.${row.outputFormat.toLowerCase()}`,
      );
    } catch (err) {
      setError(errorText(err));
    }
  }
  async function uploadStudentPhoto(
    e: ChangeEvent<HTMLInputElement>,
    mssv: string,
  ) {
    await uploadPhoto(mssv, e.target.files?.[0]);
    e.target.value = "";
  }

  const canvasSize = activeCanvasTemplate
    ? getHonorCanvasSize(activeCanvasTemplate.layout)
    : getHonorCanvasSize("PORTRAIT_4_5");
  return (
    <div className="honor-page">
      <div className="honor-heading">
        <div>
          <h1>Studio vinh danh</h1>
          <p className="sub">
            Thiết kế, xem trước và phát hành sản phẩm vinh danh.
          </p>
        </div>
        <nav className="tabs" aria-label="Studio vinh danh">
          <button
            className={tab === "studio" ? "active" : ""}
            onClick={() => setTab("studio")}
          >
            Studio
          </button>
          <button
            className={tab === "history" ? "active" : ""}
            onClick={() => setTab("history")}
          >
            Lịch sử
          </button>
        </nav>
      </div>
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      {message && (
        <div className="notice" role="status">
          {message}
        </div>
      )}

      {tab === "studio" && (
        <>
          <section className="card">
            <div className="honor-studio-controls">
              <label className="field">
                Mẫu đang sử dụng
                <select
                  value={selectedTemplateId}
                  onChange={(e) => setSelectedTemplateId(e.target.value)}
                >
                  <option value="">Chọn mẫu đang hoạt động</option>
                  {templates.map((t) => (
                    <option
                      key={t.id}
                      value={t.id}
                      disabled={t.status !== "ACTIVE"}
                    >
                      {t.name} &#183; {TYPE_LABEL[t.type]}
                      {t.status === "DRAFT" ? " · Nháp" : ""}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                Năm học
                <input
                  value={academicYear}
                  maxLength={20}
                  onChange={(e) => setAcademicYear(e.target.value)}
                />
              </label>
              <label className="field">
                Danh hiệu
                <input
                  value={awardTitle}
                  maxLength={150}
                  onChange={(e) => setAwardTitle(e.target.value)}
                />
              </label>
              <label className="field">
                Định dạng
                <select
                  value={format}
                  onChange={(e) =>
                    setFormat(e.target.value as "PDF" | "PNG" | "JPG")
                  }
                >
                  <option>PDF</option>
                  <option>PNG</option>
                  <option>JPG</option>
                </select>
              </label>
            </div>
          </section>
          <div className="honor-studio-grid">
            <StudentPicker
              students={students}
              selectedStudents={selectedStudents}
              selectedIds={selectedIds}
              profiles={profiles}
              overrides={overrides}
              photoFiles={photoFiles}
              query={query}
              setQuery={setQuery}
              source={source}
              setSource={setSource}
              toggleStudent={toggleStudent}
              setOverride={setOverride}
              uploadStudentPhoto={uploadStudentPhoto}
            />
            <div>
              <CanvasPreview
                canvasRef={canvasRef}
                width={canvasSize.width}
                height={canvasSize.height}
                title="Live preview"
              />
              <ExportPanel
                busy={busy}
                hasSelection={selectedIds.length > 0}
                hasTemplate={!!selectedTemplate}
                format={format}
                onPreview={previewPdf}
                onExport={exportProduct}
              />
            </div>
          </div>
        </>
      )}

      {tab === "history" && (
        <PublicationHistory
          publications={publications}
          loading={historyLoading}
          query={historyQuery}
          format={historyFormat}
          from={historyFrom}
          to={historyTo}
          page={historyPage}
          total={historyTotal}
          onQuery={(value) => {
            setHistoryPage(1);
            setHistoryQuery(value);
          }}
          onFormat={(value) => {
            setHistoryPage(1);
            setHistoryFormat(value);
          }}
          onFrom={(value) => {
            setHistoryPage(1);
            setHistoryFrom(value);
          }}
          onTo={(value) => {
            setHistoryPage(1);
            setHistoryTo(value);
          }}
          onPage={setHistoryPage}
          onDownload={downloadPublication}
        />
      )}
    </div>
  );
}

type ExportPanelProps = {
  busy: boolean;
  hasSelection: boolean;
  hasTemplate: boolean;
  format: "PDF" | "PNG" | "JPG";
  onPreview: () => void;
  onExport: () => void;
};

function ExportPanel({
  busy,
  hasSelection,
  hasTemplate,
  format,
  onPreview,
  onExport,
}: ExportPanelProps) {
  return (
    <section className="card honor-export-actions">
      <div className="row">
        <button
          className="btn"
          disabled={busy || !hasSelection || !hasTemplate}
          onClick={onPreview}
        >
          Xem PDF
        </button>
        <button
          className="btn primary"
          disabled={busy || !hasSelection || !hasTemplate}
          onClick={onExport}
        >
          {busy ? "Đang xuất…" : `Xuất ${format}`}
        </button>
      </div>
      <p className="sub">
        Canvas xuất ảnh 2K–4K. PDF dùng dữ liệu và mẫu đã chọn, hỗ trợ nhiều
        trang.
      </p>
    </section>
  );
}

type PublicationHistoryProps = {
  publications: Publication[];
  loading: boolean;
  query: string;
  format: string;
  from: string;
  to: string;
  page: number;
  total: number;
  onQuery: (value: string) => void;
  onFormat: (value: string) => void;
  onFrom: (value: string) => void;
  onTo: (value: string) => void;
  onPage: (page: number) => void;
  onDownload: (row: Publication) => void;
};

function PublicationHistory({
  publications,
  loading: historyLoading,
  query: historyQuery,
  format: historyFormat,
  from: historyFrom,
  to: historyTo,
  page: historyPage,
  total: historyTotal,
  onQuery: setHistoryQuery,
  onFormat: setHistoryFormat,
  onFrom: setHistoryFrom,
  onTo: setHistoryTo,
  onPage: setHistoryPage,
  onDownload: downloadPublication,
}: PublicationHistoryProps) {
  return (
    <section className="card">
      <h2>L&#7883;ch s&#7917; ph&#225;t h&#224;nh</h2>
      <div className="honor-studio-controls">
        <label className="field">
          T&#236;m MSSV ho&#7863;c h&#7885; t&#234;n
          <input
            value={historyQuery}
            onChange={(e) => {
              setHistoryPage(1);
              setHistoryQuery(e.target.value);
            }}
          />
        </label>
        <label className="field">
          &#272;&#7883;nh d&#7841;ng
          <select
            value={historyFormat}
            onChange={(e) => {
              setHistoryPage(1);
              setHistoryFormat(e.target.value);
            }}
          >
            <option value="">T&#7845;t c&#7843;</option>
            <option>PDF</option>
            <option>PNG</option>
            <option>JPG</option>
          </select>
        </label>
        <label className="field">
          T&#7915; ng&#224;y
          <input
            type="date"
            value={historyFrom}
            onChange={(e) => {
              setHistoryPage(1);
              setHistoryFrom(e.target.value);
            }}
          />
        </label>
        <label className="field">
          &#272;&#7871;n ng&#224;y
          <input
            type="date"
            value={historyTo}
            onChange={(e) => {
              setHistoryPage(1);
              setHistoryTo(e.target.value);
            }}
          />
        </label>
      </div>
      {historyLoading ? (
        <p className="sub">&#272;ang t&#7843;i l&#7883;ch s&#7917;...</p>
      ) : publications.length === 0 ? (
        <p className="sub">
          Ch&#432;a c&#243; s&#7843;n ph&#7849;m ph&#249; h&#7907;p.
        </p>
      ) : (
        <>
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Th&#7901;i gian</th>
                  <th>M&#7851;u</th>
                  <th>Sinh vi&#234;n</th>
                  <th>Danh hi&#7879;u</th>
                  <th>N&#259;m h&#7885;c</th>
                  <th>S&#7889; l&#432;&#7907;ng</th>
                  <th>&#272;&#7883;nh d&#7841;ng</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {publications.map((p) => (
                  <tr key={p.id}>
                    <td>{new Date(p.createdAt).toLocaleString("vi-VN")}</td>
                    <td>{p.templateName}</td>
                    <td>
                      {p.students
                        .slice(0, 3)
                        .map((student) => student.fullName)
                        .join(", ")}
                      {p.studentCount > 3 && <span>&#8230;</span>}
                    </td>
                    <td>{p.awardTitle}</td>
                    <td>{academicYearLabel(p.academicYear)}</td>
                    <td>{p.studentCount}</td>
                    <td>{p.outputFormat}</td>
                    <td>
                      <button
                        className="btn"
                        onClick={() => downloadPublication(p)}
                      >
                        T&#7843;i l&#7841;i
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            page={historyPage}
            total={historyTotal}
            limit={20}
            onPage={setHistoryPage}
          />
        </>
      )}
    </section>
  );
}

type StudentPickerProps = {
  students: StudentItem[];
  selectedStudents: StudentItem[];
  selectedIds: string[];
  profiles: Record<string, Profile>;
  overrides: Record<string, Override>;
  photoFiles: Record<string, File>;
  query: string;
  setQuery: (query: string) => void;
  source: StudentSource;
  setSource: (source: StudentSource) => void;
  toggleStudent: (student: StudentItem) => void;
  setOverride: (mssv: string, key: keyof Override, value: string) => void;
  uploadStudentPhoto: (
    event: ChangeEvent<HTMLInputElement>,
    mssv: string,
  ) => Promise<void>;
};

function StudentPicker({
  students,
  selectedStudents,
  selectedIds,
  profiles,
  overrides,
  photoFiles,
  query,
  setQuery,
  source,
  setSource,
  toggleStudent,
  setOverride,
  uploadStudentPhoto,
}: StudentPickerProps) {
  return (
    <section className="card">
      <h2>Chọn sinh viên</h2>
      <label className="field">
        Nguồn sinh viên
        <select
          value={source}
          onChange={(e) => setSource(e.target.value as StudentSource)}
        >
          <option value="attendance">Sinh viên có điểm danh được duyệt</option>
          <option value="applications">Hồ sơ tuyên dương đã duyệt</option>
        </select>
      </label>
      <input
        className="honor-search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Tìm theo MSSV hoặc họ tên"
      />
      <div className="honor-student-results">
        {students.map((s) => (
          <label className="honor-student-option" key={s.mssv}>
            <input
              type="checkbox"
              checked={selectedIds.includes(s.mssv)}
              onChange={() => toggleStudent(s)}
            />
            <span>
              <b>{s.fullName}</b>
              <small>
                {s.mssv} · {s.faculty?.name ?? "Chưa rõ khoa"}
              </small>
            </span>
          </label>
        ))}
        {students.length === 0 && (
          <p className="sub">Không tìm thấy sinh viên.</p>
        )}
      </div>
      <div className="honor-selected-list">
        <h3>Thông tin trước khi xuất ({selectedIds.length})</h3>
        {selectedStudents.map((s) => {
          const o = overrides[s.mssv] ?? {};
          return (
            <details key={s.mssv} className="honor-student-edit">
              <summary>
                {s.fullName} · {s.mssv}
              </summary>
              <label className="field">
                Họ tên
                <input
                  value={o.fullName ?? ""}
                  placeholder={s.fullName}
                  onChange={(e) =>
                    setOverride(s.mssv, "fullName", e.target.value)
                  }
                />
              </label>
              <label className="field">
                Lớp
                <input
                  value={o.className ?? profiles[s.mssv]?.className ?? ""}
                  placeholder="Lớp"
                  onChange={(e) =>
                    setOverride(s.mssv, "className", e.target.value)
                  }
                />
              </label>
              <label className="field">
                Khoa/đơn vị
                <input
                  value={o.faculty ?? ""}
                  placeholder={s.faculty?.name ?? "Khoa"}
                  onChange={(e) =>
                    setOverride(s.mssv, "faculty", e.target.value)
                  }
                />
              </label>
              <label className="field">
                Thành tích
                <textarea
                  value={o.achievementContent ?? ""}
                  onChange={(e) =>
                    setOverride(s.mssv, "achievementContent", e.target.value)
                  }
                />
              </label>
              <label className="btn honor-upload-photo">
                {photoFiles[s.mssv] ? "Đổi ảnh chân dung" : "Tải ảnh chân dung"}
                <input
                  hidden
                  type="file"
                  accept="image/png,image/jpeg"
                  onChange={(e) => uploadStudentPhoto(e, s.mssv)}
                />
              </label>
              {profiles[s.mssv]?.hasPhoto && (
                <span className="badge">Có ảnh trong hồ sơ</span>
              )}
            </details>
          );
        })}
      </div>
    </section>
  );
}

function CanvasPreview({
  canvasRef,
  width,
  height,
  title,
}: {
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  width: number;
  height: number;
  title: string;
}) {
  return (
    <section className="card honor-preview-card">
      <h2>{title}</h2>
      <div className="honor-canvas-wrap">
        <canvas
          ref={canvasRef}
          width={width}
          height={height}
          aria-label={title}
        />
      </div>
    </section>
  );
}
