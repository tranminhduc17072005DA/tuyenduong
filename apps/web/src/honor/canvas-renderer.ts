export type HonorLayout =
  "PORTRAIT_4_5" | "SQUARE_1_1" | "LANDSCAPE_16_9" | "A4_PRINT";
export type HonorType =
  "CERTIFICATE" | "AVATAR_FRAME" | "BANNER" | "ROSTER_POSTER";
export type CanvasBox = {
  x: number;
  y: number;
  w: number;
  h: number;
  fontSize?: number;
  align?: CanvasTextAlign;
  color?: string;
  bold?: boolean;
  maxLines?: number;
  shape?: "RECT" | "CIRCLE";
};
export type HonorCanvasStudent = {
  mssv: string;
  fullName: string;
  className: string;
  faculty: string;
  awardTitle: string;
  academicYear?: string;
  achievementContent: string;
  photoUrl?: string;
};
export type HonorCanvasTemplate = {
  type: HonorType;
  layout: HonorLayout;
  config: {
    font: { family: string };
    colors: { primary: string; text: string; accent: string };
    fields: Record<string, CanvasBox | undefined>;
    signature: {
      enabled: boolean;
      label?: string;
      signerName?: string;
      signerTitle?: string;
      box?: CanvasBox;
    };
  };
};

const HD_SIZE: Record<HonorLayout, [number, number]> = {
  PORTRAIT_4_5: [2400, 3000],
  SQUARE_1_1: [3000, 3000],
  LANDSCAPE_16_9: [3840, 2160],
  A4_PRINT: [2480, 3508],
};

export function getHonorCanvasSize(layout: HonorLayout): {
  width: number;
  height: number;
} {
  const [width, height] = HD_SIZE[layout];
  return { width, height };
}

export function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  value: string,
  maxWidth: number,
): string[] {
  const paragraphs = value.split(/\r?\n/);
  const lines: string[] = [];
  for (const paragraph of paragraphs) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      if (ctx.measureText(word).width > maxWidth) {
        let part = "";
        for (const char of word) {
          if (part && ctx.measureText(part + char).width > maxWidth) {
            lines.push(part);
            part = char;
          } else part += char;
        }
        line = part;
      } else line = word;
    }
    if (line) lines.push(line);
    if (!paragraph) lines.push("");
  }
  return lines;
}

export function fitCanvasText(
  ctx: CanvasRenderingContext2D,
  value: string,
  box: CanvasBox,
  pageWidth: number,
  pageHeight: number,
): { lines: string[]; fontSize: number; lineHeight: number } {
  const width = box.w * pageWidth;
  const height = box.h * pageHeight;
  const maxLines = Math.max(1, box.maxLines ?? 8);
  const initial = Math.max(8, ((box.fontSize ?? 4) / 100) * pageHeight);
  for (let size = initial; size >= 8; size *= 0.92) {
    ctx.font = `${box.bold ? "700" : "400"} ${size}px \"Open Sans\", sans-serif`;
    const wrapped = wrapCanvasText(ctx, value, width);
    const lineHeight = size * 1.2;
    const rows = Math.max(
      1,
      Math.min(maxLines, Math.floor(height / lineHeight)),
    );
    if (wrapped.length <= rows)
      return { lines: wrapped, fontSize: size, lineHeight };
  }
  const size = 8;
  ctx.font = `400 ${size}px \"Open Sans\", sans-serif`;
  const lineHeight = size * 1.2;
  const rows = Math.max(1, Math.min(maxLines, Math.floor(height / lineHeight)));
  const lines = wrapCanvasText(ctx, value, width);
  if (lines.length > rows) {
    const shown = lines.slice(0, rows);
    shown[shown.length - 1] = `${shown[shown.length - 1].replace(/\s+$/, "")}…`;
    return { lines: shown, fontSize: size, lineHeight };
  }
  return { lines, fontSize: size, lineHeight };
}

export function loadHonorImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () =>
      reject(new Error("Không tải được ảnh nền hoặc ảnh sinh viên."));
    image.src = src;
  });
}

function coverImage(
  ctx: CanvasRenderingContext2D,
  image: CanvasImageSource,
  x: number,
  y: number,
  width: number,
  height: number,
) {
  const source = image as CanvasImageSource & { width: number; height: number };
  if (!source.width || !source.height) {
    ctx.drawImage(image, x, y, width, height);
    return;
  }
  const scale = Math.max(width / source.width, height / source.height);
  const cropWidth = width / scale;
  const cropHeight = height / scale;
  const sx = (source.width - cropWidth) / 2;
  const sy = (source.height - cropHeight) / 2;
  ctx.drawImage(image, sx, sy, cropWidth, cropHeight, x, y, width, height);
}

function containImage(
  ctx: CanvasRenderingContext2D,
  image: CanvasImageSource,
  x: number,
  y: number,
  width: number,
  height: number,
) {
  const source = image as CanvasImageSource & { width: number; height: number };
  if (!source.width || !source.height) {
    ctx.drawImage(image, x, y, width, height);
    return;
  }
  const scale = Math.min(width / source.width, height / source.height);
  const drawWidth = source.width * scale;
  const drawHeight = source.height * scale;
  ctx.drawImage(
    image,
    x + (width - drawWidth) / 2,
    y + (height - drawHeight) / 2,
    drawWidth,
    drawHeight,
  );
}

function drawText(
  ctx: CanvasRenderingContext2D,
  value: string,
  box: CanvasBox | undefined,
  width: number,
  height: number,
  fallbackColor: string,
  bold = false,
) {
  if (!box || !value) return;
  const x = box.x * width;
  const y = box.y * height;
  const fit = fitCanvasText(
    ctx,
    value,
    { ...box, bold: bold || box.bold },
    width,
    height,
  );
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, box.w * width, box.h * height);
  ctx.clip();
  ctx.font = `${bold || box.bold ? "700" : "400"} ${fit.fontSize}px \"Open Sans\", sans-serif`;
  ctx.fillStyle = box.color ?? fallbackColor;
  ctx.textAlign = box.align ?? "left";
  ctx.textBaseline = "top";
  const tx =
    box.align === "center"
      ? x + (box.w * width) / 2
      : box.align === "right"
        ? x + box.w * width
        : x;
  // can giua theo chieu doc trong khung (giong ban xem truoc cu); khung thap hon chu thi bat dau tu mep tren
  const top = y + Math.max(0, (box.h * height - fit.lines.length * fit.lineHeight) / 2);
  fit.lines.forEach((line, index) =>
    ctx.fillText(line, tx, top + index * fit.lineHeight, box.w * width),
  );
  ctx.restore();
}

// ---------- ham tro giup trang tri dung chung ----------
const unitOf = (width: number, height: number) => Math.min(width, height) / 1080;

function shade(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v + amount * (amount < 0 ? v : 255 - v))));
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => c(v).toString(16).padStart(2, "0")).join("")}`;
}

function goldGradient(ctx: CanvasRenderingContext2D, accent: string, width: number, height: number): CanvasGradient | string {
  if (typeof ctx.createLinearGradient !== "function") return accent;
  const g = ctx.createLinearGradient(0, 0, width, height);
  g.addColorStop(0, shade(accent, 0.35));
  g.addColorStop(0.5, accent);
  g.addColorStop(1, shade(accent, -0.25));
  return g;
}

function drawPaper(ctx: CanvasRenderingContext2D, template: HonorCanvasTemplate, width: number, height: number) {
  const { primary } = template.config.colors;
  ctx.fillStyle = "#fcfaf3";
  ctx.fillRect(0, 0, width, height);
  const unit = unitOf(width, height);
  ctx.save();
  ctx.globalAlpha = 0.035;
  ctx.strokeStyle = primary;
  ctx.lineWidth = Math.max(1, unit);
  for (let offset = -height; offset < width; offset += 72 * unit) {
    ctx.beginPath();
    ctx.moveTo(offset, 0);
    ctx.lineTo(offset + height, height);
    ctx.stroke();
  }
  ctx.restore();
}

// khung kep (vien mau chu dao day + vien vang) va bon goc hinh thoi
function drawDoubleFrame(ctx: CanvasRenderingContext2D, template: HonorCanvasTemplate, width: number, height: number) {
  const { primary, accent } = template.config.colors;
  const u = unitOf(width, height);
  const m = 34 * u;
  const o = m + 18 * u;
  ctx.strokeStyle = primary;
  ctx.lineWidth = 10 * u;
  ctx.strokeRect(m, m, width - 2 * m, height - 2 * m);
  ctx.strokeStyle = goldGradient(ctx, accent, width, height);
  ctx.lineWidth = 3 * u;
  ctx.strokeRect(o, o, width - 2 * o, height - 2 * o);
  ctx.fillStyle = goldGradient(ctx, accent, width, height);
  const d = 11 * u;
  for (const [x, y] of [[o, o], [width - o, o], [o, height - o], [width - o, height - o]]) {
    ctx.beginPath();
    ctx.moveTo(x, y - d);
    ctx.lineTo(x + d, y);
    ctx.lineTo(x, y + d);
    ctx.lineTo(x - d, y);
    ctx.closePath();
    ctx.fill();
  }
}

// ti le vi tri phan dau, khop voi bo cuc chuan (presetConfig) de khong de len khung chu
function headRatios(layout: HonorLayout) {
  return layout === "LANDSCAPE_16_9"
    ? { headerY: 0.109, titleY: 0.202, lineY: 0.231, subY: 0.276, titleSize: 0.081, headerSize: 0.024, subSize: 0.026 }
    : { headerY: 0.095, titleY: 0.176, lineY: 0.201, subY: 0.238, titleSize: 0.071, headerSize: 0.019, subSize: 0.0207 };
}

function drawHeading(ctx: CanvasRenderingContext2D, template: HonorCanvasTemplate, width: number, height: number) {
  const { primary, accent } = template.config.colors;
  const r = headRatios(template.layout);
  const u = unitOf(width, height);
  const cx = width / 2;
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic"; // toa do y la duong co so, khop ban xem truoc cu
  ctx.fillStyle = primary;
  ctx.font = `700 ${r.headerSize * height}px "Open Sans", sans-serif`;
  ctx.fillText("TRƯỜNG CAO ĐẲNG CÔNG NGHỆ THỦ ĐỨC", cx, r.headerY * height, width * 0.86);
  ctx.font = `700 ${r.titleSize * height}px "Open Sans", sans-serif`;
  ctx.lineWidth = 1.2 * u;
  ctx.strokeStyle = shade(accent, -0.35);
  ctx.strokeText("VINH DANH", cx, r.titleY * height, width * 0.86);
  ctx.fillStyle = goldGradient(ctx, accent, width, height);
  ctx.fillText("VINH DANH", cx, r.titleY * height, width * 0.86);
  // duong ke vang co hinh thoi o giua
  const y = r.lineY * height;
  const len = Math.min(width * 0.2, 230 * u);
  ctx.strokeStyle = goldGradient(ctx, accent, width, height);
  ctx.lineWidth = 3 * u;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(cx - len, y);
  ctx.lineTo(cx - 22 * u, y);
  ctx.moveTo(cx + 22 * u, y);
  ctx.lineTo(cx + len, y);
  ctx.stroke();
  ctx.fillStyle = goldGradient(ctx, accent, width, height);
  ctx.beginPath();
  ctx.moveTo(cx, y - 9 * u);
  ctx.lineTo(cx + 9 * u, y);
  ctx.lineTo(cx, y + 9 * u);
  ctx.lineTo(cx - 9 * u, y);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = primary;
  ctx.font = `700 ${r.subSize * height}px "Open Sans", sans-serif`;
  ctx.fillText("SINH VIÊN ĐẠT DANH HIỆU", cx, r.subY * height, width * 0.86);
  ctx.restore();
}

function drawDecoration(
  ctx: CanvasRenderingContext2D,
  template: HonorCanvasTemplate,
  width: number,
  height: number,
) {
  const { primary, accent } = template.config.colors;
  ctx.save();
  if (template.type === "CERTIFICATE") {
    const unit = Math.min(width, height) / 1080;
    ctx.fillStyle = "#fcfaf3";
    ctx.fillRect(0, 0, width, height);
    ctx.globalAlpha = 0.035;
    ctx.strokeStyle = accent;
    ctx.lineWidth = Math.max(1, unit);
    for (let offset = -height; offset < width; offset += 72 * unit) {
      ctx.beginPath();
      ctx.moveTo(offset, 0);
      ctx.lineTo(offset + height, height);
      ctx.stroke();
    }
    ctx.globalAlpha = 0.14;
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.ellipse(
      width * 0.04,
      height * 0.04,
      width * 0.18,
      height * 0.13,
      0,
      0,
      Math.PI * 2,
    );
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(
      width * 0.96,
      height * 0.96,
      width * 0.2,
      height * 0.14,
      0,
      0,
      Math.PI * 2,
    );
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = accent;
    ctx.lineWidth = Math.max(8, width * 0.006);
    ctx.strokeRect(
      width * 0.018,
      height * 0.018,
      width * 0.964,
      height * 0.964,
    );
    ctx.strokeStyle = primary;
    ctx.lineWidth = Math.max(3, width * 0.002);
    ctx.strokeRect(width * 0.035, height * 0.035, width * 0.93, height * 0.93);
    ctx.fillStyle = primary;
    ctx.fillRect(width * 0.04, height * 0.04, width * 0.92, height * 0.105);
    ctx.fillStyle = accent;
    ctx.fillRect(width * 0.04, height * 0.137, width * 0.92, height * 0.009);
    const portrait = template.config.fields.studentPhoto;
    if (portrait) {
      const cx = (portrait.x + portrait.w / 2) * width;
      const cy = (portrait.y + portrait.h / 2) * height;
      const radius =
        (Math.max(portrait.w * width, portrait.h * height) / 2) * 1.24;
      ctx.strokeStyle = accent;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = Math.max(1, 1.2 * unit);
      for (let ray = 0; ray < 32; ray++) {
        const angle = (Math.PI * 2 * ray) / 32;
        ctx.beginPath();
        ctx.moveTo(
          cx + Math.cos(angle) * radius * 1.08,
          cy + Math.sin(angle) * radius * 1.08,
        );
        ctx.lineTo(
          cx + Math.cos(angle) * radius * 1.2,
          cy + Math.sin(angle) * radius * 1.2,
        );
        ctx.stroke();
      }
      ctx.globalAlpha = 0.55;
      for (const factor of [1.13, 1.22, 1.31]) {
        ctx.beginPath();
        ctx.ellipse(
          cx,
          cy,
          radius * factor,
          radius * factor,
          0,
          0,
          Math.PI * 2,
        );
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = accent;
    for (const [x, y] of [
      [0.052, 0.052],
      [0.932, 0.052],
      [0.052, 0.105],
      [0.932, 0.105],
    ]) {
      ctx.fillRect(width * x, height * y, width * 0.016, height * 0.016);
      ctx.fillRect(width * x, height * y, width * 0.038, height * 0.004);
      ctx.fillRect(width * x, height * y, width * 0.004, height * 0.038);
    }
    const medalX = width * 0.9,
      medalY = height * 0.091,
      medalR = Math.min(width, height) * 0.034;
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.ellipse(medalX, medalY, medalR, medalR, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff8e7";
    ctx.beginPath();
    ctx.ellipse(
      medalX,
      medalY,
      medalR * 0.77,
      medalR * 0.77,
      0,
      0,
      Math.PI * 2,
    );
    ctx.fill();
    ctx.fillStyle = primary;
    ctx.beginPath();
    ctx.ellipse(
      medalX,
      medalY,
      medalR * 0.59,
      medalR * 0.59,
      0,
      0,
      Math.PI * 2,
    );
    ctx.fill();
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.ellipse(
      medalX,
      medalY,
      medalR * 0.18,
      medalR * 0.18,
      0,
      0,
      Math.PI * 2,
    );
    ctx.fill();
    ctx.fillStyle = accent;
    ctx.fillRect(
      medalX - medalR * 0.52,
      medalY + medalR * 0.68,
      medalR * 0.42,
      medalR * 0.9,
    );
    ctx.fillRect(
      medalX + medalR * 0.1,
      medalY + medalR * 0.68,
      medalR * 0.42,
      medalR * 0.9,
    );
    ctx.font = `700 ${Math.max(22, height * 0.032)}px \"Open Sans\", sans-serif`;
    const titleGradient =
      typeof ctx.createLinearGradient === "function"
        ? ctx.createLinearGradient(0, height * 0.055, 0, height * 0.11)
        : null;
    titleGradient?.addColorStop(0, "#fff0a8");
    titleGradient?.addColorStop(0.48, "#d9ad3f");
    titleGradient?.addColorStop(1, "#fff4c4");
    ctx.fillStyle = titleGradient ?? "#e5bd55";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("VINH DANH", width * 0.49, height * 0.084, width * 0.58);
    ctx.font = `400 ${Math.max(10, height * 0.012)}px \"Open Sans\", sans-serif`;
    ctx.fillStyle = "#f2d890";
    ctx.fillText(
      "GHI NHẬN THÀNH TÍCH XUẤT SẮC",
      width * 0.49,
      height * 0.119,
      width * 0.58,
    );
  } else if (template.type === "AVATAR_FRAME" || template.type === "BANNER") {
    drawPaper(ctx, template, width, height);
    if (template.type === "BANNER") {
      // hai cot mau chu dao hai ben, khung vang mong ben trong
      const pillar = width * (width > height ? 0.03 : 0.04);
      ctx.fillStyle = primary;
      ctx.fillRect(0, 0, pillar, height);
      ctx.fillRect(width - pillar, 0, pillar, height);
      ctx.strokeStyle = goldGradient(ctx, accent, width, height);
      ctx.lineWidth = Math.max(3, unitOf(width, height) * 3);
      ctx.strokeRect(pillar + 18 * unitOf(width, height), 18 * unitOf(width, height), width - 2 * pillar - 36 * unitOf(width, height), height - 36 * unitOf(width, height));
    } else {
      drawDoubleFrame(ctx, template, width, height);
    }
    drawHeading(ctx, template, width, height);
  } else {
    ctx.strokeStyle = accent;
    ctx.lineWidth = Math.max(6, width * 0.005);
    ctx.strokeRect(width * 0.025, height * 0.02, width * 0.95, height * 0.96);
    ctx.fillStyle = primary;
    ctx.fillRect(width * 0.025, height * 0.02, width * 0.95, height * 0.16);
    ctx.fillStyle = accent;
    ctx.fillRect(width * 0.025, height * 0.18, width * 0.95, height * 0.012);
  }
  ctx.restore();
}

function drawPhoto(
  ctx: CanvasRenderingContext2D,
  box: CanvasBox | undefined,
  width: number,
  height: number,
  photo?: CanvasImageSource,
  frameColor = "#c99a32",
) {
  if (!box) return;
  const x = box.x * width;
  const y = box.y * height;
  const w = box.w * width;
  const h = box.h * height;
  ctx.save();
  ctx.beginPath();
  if (box.shape === "CIRCLE")
    ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  else ctx.rect(x, y, w, h);
  ctx.clip();
  if (photo) coverImage(ctx, photo, x, y, w, h);
  else {
    ctx.fillStyle = "#e6eaf0";
    ctx.fillRect(x, y, w, h);
  }
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = frameColor;
  ctx.lineWidth = Math.max(5, width * 0.004);
  ctx.beginPath();
  if (box.shape === "CIRCLE")
    ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  else ctx.rect(x, y, w, h);
  ctx.stroke();
  if (box.shape !== "CIRCLE") {
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = Math.max(2, width * 0.0015);
    ctx.strokeRect(
      x + width * 0.004,
      y + width * 0.004,
      w - width * 0.008,
      h - width * 0.008,
    );
  }
  ctx.restore();
}

function drawRibbon(
  ctx: CanvasRenderingContext2D,
  box: CanvasBox,
  width: number,
  height: number,
  primary: string,
  accent: string,
) {
  const x = box.x * width,
    y = box.y * height,
    w = box.w * width,
    h = box.h * height;
  const unit = Math.min(width, height) / 1080,
    ext = 44 * unit,
    tail = 52 * unit,
    off = 16 * unit;
  const left = x - ext,
    right = x + w + ext;
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,.22)";
  ctx.shadowBlur = 8 * unit;
  ctx.shadowOffsetY = 6 * unit;
  ctx.fillStyle = primary;
  ctx.beginPath();
  ctx.moveTo(left - tail, y + off);
  ctx.lineTo(left + 24 * unit, y + off);
  ctx.lineTo(left + 24 * unit, y + h + off);
  ctx.lineTo(left - tail, y + h + off);
  ctx.lineTo(left - tail + 30 * unit, y + h / 2 + off);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(right + tail, y + off);
  ctx.lineTo(right - 24 * unit, y + off);
  ctx.lineTo(right - 24 * unit, y + h + off);
  ctx.lineTo(right + tail, y + h + off);
  ctx.lineTo(right + tail - 30 * unit, y + h / 2 + off);
  ctx.closePath();
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.fillStyle = accent;
  ctx.fillRect(left, y, w + 2 * ext, h);
  ctx.strokeStyle = "#fff2c6";
  ctx.lineWidth = Math.max(2, 2.5 * unit);
  ctx.strokeRect(
    left + 8 * unit,
    y + 8 * unit,
    w + 2 * ext - 16 * unit,
    h - 16 * unit,
  );
  ctx.restore();
}

function drawStudent(
  ctx: CanvasRenderingContext2D,
  template: HonorCanvasTemplate,
  student: HonorCanvasStudent,
  width: number,
  height: number,
  photo?: CanvasImageSource,
) {
  const f = template.config.fields;
  drawPhoto(
    ctx,
    f.studentPhoto,
    width,
    height,
    photo,
    template.config.colors.accent,
  );
  if (template.type !== "ROSTER_POSTER" && f.awardTitle)
    drawRibbon(
      ctx,
      f.awardTitle,
      width,
      height,
      template.config.colors.primary,
      template.config.colors.accent,
    );
  drawText(
    ctx,
    student.awardTitle,
    f.awardTitle,
    width,
    height,
    template.config.colors.accent,
    true,
  );
  drawText(
    ctx,
    student.fullName,
    f.fullName,
    width,
    height,
    template.config.colors.text,
    true,
  );
  if (f.mssv) {
    drawText(
      ctx,
      `MSSV: ${student.mssv}`,
      f.mssv,
      width,
      height,
      template.config.colors.text,
    );
    drawText(
      ctx,
      `Lớp: ${student.className}`,
      f.className,
      width,
      height,
      template.config.colors.text,
    );
  } else {
    const identity = [
      student.mssv ? `MSSV: ${student.mssv}` : "",
      student.className ? `Lớp: ${student.className}` : "",
    ]
      .filter(Boolean)
      .join(" · ");
    drawText(
      ctx,
      identity,
      f.className,
      width,
      height,
      template.config.colors.text,
    );
  }
  drawText(
    ctx,
    student.faculty,
    f.faculty,
    width,
    height,
    template.config.colors.text,
  );
  drawText(
    ctx,
    student.achievementContent,
    f.achievementContent,
    width,
    height,
    template.config.colors.text,
  );
  drawText(
    ctx,
    student.academicYear ?? "",
    f.academicYear,
    width,
    height,
    template.config.colors.text,
  );
  const signature = template.config.signature;
  if (signature.enabled && signature.box) {
    drawText(
      ctx,
      [signature.label, signature.signerName, signature.signerTitle]
        .filter(Boolean)
        .join("\n"),
      {
        ...signature.box,
        fontSize: signature.box.fontSize ?? signature.box.h * 20,
        align: signature.box.align ?? "center",
        maxLines: 3,
      },
      width,
      height,
      template.config.colors.text,
    );
  }
}

function drawRoster(
  ctx: CanvasRenderingContext2D,
  template: HonorCanvasTemplate,
  students: HonorCanvasStudent[],
  width: number,
  height: number,
) {
  const title = students[0]?.awardTitle ?? "DANH SÁCH VINH DANH";
  const year = academicYearLabel(students[0]?.academicYear ?? "");
  ctx.save();
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `700 ${Math.max(36, height * 0.055)}px \"Open Sans\", sans-serif`;
  ctx.fillText(title, width * 0.5, height * 0.07, width * 0.86);
  ctx.font = `400 ${Math.max(20, height * 0.024)}px \"Open Sans\", sans-serif`;
  if (year) ctx.fillText(year, width * 0.5, height * 0.125, width * 0.86);
  ctx.restore();
  const top = height * 0.22;
  const usable = height * 0.72;
  const count = Math.max(1, Math.min(students.length, 36));
  const rowHeight = Math.min(usable / count, height * 0.085);
  students.slice(0, count).forEach((student, index) => {
    const y = top + index * rowHeight;
    if (index % 2 === 0) {
      ctx.fillStyle = "#f2f5f9";
      ctx.fillRect(width * 0.07, y, width * 0.86, rowHeight);
    }
    ctx.fillStyle = template.config.colors.primary;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.font = `700 ${Math.min(rowHeight * 0.36, height * 0.025)}px \"Open Sans\", sans-serif`;
    ctx.fillText(
      `${index + 1}. ${student.fullName}`,
      width * 0.1,
      y + rowHeight * 0.32,
      width * 0.55,
    );
    ctx.font = `400 ${Math.min(rowHeight * 0.25, height * 0.018)}px \"Open Sans\", sans-serif`;
    ctx.fillText(
      `${student.mssv} · ${student.className} · ${student.faculty}`,
      width * 0.13,
      y + rowHeight * 0.7,
      width * 0.75,
    );
  });
}

function academicYearLabel(value: string) {
  return value && !value.toLowerCase().startsWith("năm học ")
    ? `Năm học ${value}`
    : value;
}

export async function renderHonorCanvas(
  ctx: CanvasRenderingContext2D,
  template: HonorCanvasTemplate,
  students: HonorCanvasStudent[],
  options: {
    background?: CanvasImageSource;
    photos?: Map<string, CanvasImageSource>;
    logo?: CanvasImageSource;
  } = {},
): Promise<void> {
  if (typeof document !== "undefined" && document.fonts) {
    await Promise.all([
      document.fonts.load('400 16px \"Open Sans\"'),
      document.fonts.load('700 16px \"Open Sans\"'),
    ]);
  }
  const { width, height } = getHonorCanvasSize(template.layout);
  const canvas = ctx.canvas;
  canvas.width = width;
  canvas.height = height;
  ctx.fillStyle = "#fbf8ef";
  ctx.fillRect(0, 0, width, height);
  if (options.background)
    coverImage(ctx, options.background, 0, 0, width, height);
  else drawDecoration(ctx, template, width, height);
  if (options.logo)
    containImage(
      ctx,
      options.logo,
      width * 0.065,
      height * 0.065,
      width * 0.075,
      height * 0.05,
    );
  if (template.type === "ROSTER_POSTER")
    drawRoster(ctx, template, students, width, height);
  else if (students[0])
    drawStudent(
      ctx,
      template,
      students[0],
      width,
      height,
      options.photos?.get(students[0].mssv),
    );
}

export function canvasToBlob(
  canvas: HTMLCanvasElement,
  format: "PNG" | "JPG",
): Promise<Blob> {
  const mime = format === "PNG" ? "image/png" : "image/jpeg";
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob
          ? resolve(blob)
          : reject(new Error("Không xuất được ảnh từ Canvas.")),
      mime,
      0.96,
    ),
  );
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
