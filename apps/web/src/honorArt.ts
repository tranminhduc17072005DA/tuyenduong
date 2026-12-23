// Ve mau vinh danh thanh SVG (khong dung thu vien). Cung mot ham dung cho xem truoc tren web va, sau nay, xuat PNG / PDF.
// Trang tri (khung, vong tron, ruy bang) ve san trong SVG; neu mau co anh nen tuy chinh thi chi ve anh nen + chu + anh chan dung.
export type HonorLayout = 'PORTRAIT_4_5' | 'SQUARE_1_1' | 'LANDSCAPE_16_9' | 'A4_PRINT';
export type HonorTheme = 'BLUE' | 'RED' | 'TEAL';
export type HonorType = 'CERTIFICATE' | 'AVATAR_FRAME' | 'BANNER' | 'ROSTER_POSTER';

export interface HonorTextField { x: number; y: number; w: number; h: number; fontSize: number; align: 'left' | 'center' | 'right'; color: string }
export interface HonorPhotoField { x: number; y: number; w: number; h: number; shape: 'RECT' | 'CIRCLE' }
export interface HonorConfig {
  font: { family: string };
  colors: { primary: string; text: string; accent: string };
  fields: {
    awardTitle: HonorTextField; fullName: HonorTextField; className: HonorTextField; faculty: HonorTextField; achievementContent: HonorTextField;
    mssv?: HonorTextField; academicYear?: HonorTextField; studentPhoto?: HonorPhotoField;
  };
  signature: { enabled: boolean; label?: string; signerName?: string; signerTitle?: string; box?: { x: number; y: number; w: number; h: number } };
}
export interface HonorData {
  fullName: string; className: string; faculty: string; awardTitle: string; achievementContent: string;
  mssv?: string; academicYear?: string; photoUrl?: string | null;
}

export const LAYOUT_SIZE: Record<HonorLayout, { w: number; h: number }> = {
  PORTRAIT_4_5: { w: 1080, h: 1350 },
  SQUARE_1_1: { w: 1080, h: 1080 },
  LANDSCAPE_16_9: { w: 1920, h: 1080 },
  A4_PRINT: { w: 1240, h: 1754 },
};

export const THEMES: Record<HonorTheme, { label: string; primary: string; text: string; accent: string }> = {
  BLUE: { label: 'Xanh – vàng', primary: '#0b3d91', text: '#1b2a49', accent: '#c9a227' },
  RED: { label: 'Đỏ – vàng', primary: '#9b1c1c', text: '#3b1d1d', accent: '#c9981a' },
  TEAL: { label: 'Xanh ngọc', primary: '#0f6b6b', text: '#12302f', accent: '#c28a1d' },
};

export const SAMPLE: HonorData = {
  fullName: 'NGUYỄN VĂN A', className: 'CĐ26A', mssv: '123456', faculty: 'Khoa Công nghệ thông tin', awardTitle: 'SINH VIÊN 5 TỐT',
  achievementContent: 'Đạt danh hiệu Sinh viên 5 tốt: Đạo đức tốt, Học tập tốt, Thể lực tốt, Tình nguyện tốt, Hội nhập tốt.',
  academicYear: 'Năm học 2026–2027',
};

const round = (n: number, d = 4) => Number(n.toFixed(d));

// ---------- bo cuc chuan (toa do tuong doi 0..1, dung cho API) ----------
interface Spec {
  photo: { cx: number; cy: number; r: number };
  name: [number, number, number, number, number]; // x, y, w, h, co chu (px)
  klass: [number, number, number, number, number];
  faculty: [number, number, number, number, number];
  award: [number, number, number, number, number];
  content: [number, number, number, number, number];
  year: [number, number, number, number, number];
  head: { cx: number; headerY: number; titleY: number; lineY: number; subY: number; titleSize: number; headerSize: number; subSize: number };
}

// khung doc 1080 x 1350 la goc; A4 va vuong suy ra bang ti le
const PORTRAIT: Spec = {
  photo: { cx: 540, cy: 520, r: 150 },
  name: [90, 700, 900, 100, 72], klass: [90, 806, 900, 52, 34], faculty: [90, 862, 900, 46, 30],
  award: [190, 945, 700, 100, 50], content: [140, 1075, 800, 110, 28], year: [90, 1218, 900, 46, 30],
  head: { cx: 540, headerY: 128, titleY: 238, lineY: 272, subY: 322, titleSize: 96, headerSize: 26, subSize: 28 },
};
const LANDSCAPE: Spec = {
  photo: { cx: 400, cy: 640, r: 215 },
  name: [790, 400, 960, 100, 70], klass: [790, 506, 960, 52, 34], faculty: [790, 562, 960, 46, 30],
  award: [880, 650, 780, 100, 50], content: [790, 780, 960, 110, 28], year: [790, 925, 960, 46, 30],
  head: { cx: 960, headerY: 118, titleY: 218, lineY: 250, subY: 298, titleSize: 88, headerSize: 26, subSize: 28 },
};

function scaled(base: Spec, sx: number, sy: number, sf: number): Spec {
  const f = (a: [number, number, number, number, number]): [number, number, number, number, number] => [a[0] * sx, a[1] * sy, a[2] * sx, a[3] * sy, a[4] * sf];
  return {
    photo: { cx: base.photo.cx * sx, cy: base.photo.cy * sy, r: base.photo.r * sf },
    name: f(base.name), klass: f(base.klass), faculty: f(base.faculty), award: f(base.award), content: f(base.content), year: f(base.year),
    head: {
      cx: base.head.cx * sx, headerY: base.head.headerY * sy, titleY: base.head.titleY * sy, lineY: base.head.lineY * sy, subY: base.head.subY * sy,
      titleSize: base.head.titleSize * sf, headerSize: base.head.headerSize * sf, subSize: base.head.subSize * sf,
    },
  };
}

export function specFor(layout: HonorLayout): Spec {
  switch (layout) {
    case 'PORTRAIT_4_5': return PORTRAIT;
    case 'SQUARE_1_1': return scaled(PORTRAIT, 1, 0.8, 0.8);
    case 'A4_PRINT': return scaled(PORTRAIT, 1240 / 1080, 1754 / 1350, 1240 / 1080);
    case 'LANDSCAPE_16_9': return LANDSCAPE;
  }
}

export function presetConfig(layout: HonorLayout, theme: HonorTheme = 'BLUE'): HonorConfig {
  const { w: W, h: H } = LAYOUT_SIZE[layout];
  const s = specFor(layout);
  const t = THEMES[theme];
  const txt = (a: [number, number, number, number, number], color: string): HonorTextField => ({
    x: round(a[0] / W), y: round(a[1] / H), w: round(a[2] / W), h: round(a[3] / H), fontSize: round((a[4] / H) * 100, 2), align: 'center', color,
  });
  const p = s.photo;
  return {
    font: { family: 'OpenSans' },
    colors: { primary: t.primary, text: t.text, accent: t.accent },
    fields: {
      fullName: txt(s.name, t.primary), className: txt(s.klass, t.text), faculty: txt(s.faculty, t.text),
      awardTitle: txt(s.award, '#ffffff'), achievementContent: txt(s.content, t.text), academicYear: txt(s.year, t.primary),
      studentPhoto: { x: round((p.cx - p.r) / W), y: round((p.cy - p.r) / H), w: round((2 * p.r) / W), h: round((2 * p.r) / H), shape: 'CIRCLE' },
    },
    signature: { enabled: false, box: { x: 0.25, y: 0.89, w: 0.5, h: 0.07 } },
  };
}

// ---------- chu ----------
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// do rong gan dung cua Open Sans (the hien tren moi may, khong can do bang canvas)
export function textWidth(text: string, size: number, bold: boolean): number {
  let w = 0;
  for (const ch of text) {
    const upper = ch !== ch.toLowerCase();
    w += ch === ' ' ? 0.27 : upper ? (bold ? 0.72 : 0.68) : /[iljt.,:;!|'’]/.test(ch) ? 0.3 : bold ? 0.62 : 0.57;
  }
  return w * size;
}

function fitSingleLineSize(text: string, maxWidth: number, size: number, bold: boolean, letterSpacing: number): number {
  const trackingWidth = Math.max(0, Array.from(text).length - 1) * letterSpacing;
  while (size > 8 && textWidth(text, size, bold) + trackingWidth > maxWidth) size *= 0.92;
  return size;
}

export function wrapLines(text: string, maxWidth: number, size: number, bold: boolean): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const word of words) {
    const next = cur ? `${cur} ${word}` : word;
    if (textWidth(next, size, bold) <= maxWidth) { cur = next; continue; }
    if (cur) lines.push(cur);
    cur = '';
    for (const ch of Array.from(word)) {
      if (cur && textWidth(cur + ch, size, bold) > maxWidth) {
        lines.push(cur);
        cur = ch;
      } else cur += ch;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

// thu nho co chu cho vua khung; het cach thi cat va them "…"
export function fitText(text: string, boxW: number, boxH: number, size: number, bold: boolean, maxLines: number): { lines: string[]; size: number } {
  for (let k = 1; k >= 0.5; k -= 0.05) {
    const sz = size * k;
    const lines = wrapLines(text, boxW, sz, bold);
    const cap = Math.min(maxLines, Math.max(1, Math.floor(boxH / (sz * 1.25))));
    if (lines.length <= cap && lines.every((l) => textWidth(l, sz, bold) <= boxW)) return { lines, size: sz };
  }
  const sz = size * 0.5;
  const cap = Math.min(maxLines, Math.max(1, Math.floor(boxH / (sz * 1.25))));
  const lines = wrapLines(text, boxW, sz, bold).slice(0, cap);
  if (lines.length) {
    let last = lines[lines.length - 1].trimEnd();
    while (last && textWidth(`${last}…`, sz, bold) > boxW) last = Array.from(last).slice(0, -1).join('');
    lines[lines.length - 1] = textWidth('…', sz, bold) <= boxW ? `${last}…` : '';
  }
  return { lines, size: sz };
}

function textBlock(f: HonorTextField, text: string, W: number, H: number, bold: boolean, maxLines: number, spacing = 0): string {
  if (!text) return '';
  const bx = f.x * W, by = f.y * H, bw = f.w * W, bh = f.h * H;
  const { lines, size } = fitText(text, bw, bh, (f.fontSize / 100) * H, bold, maxLines);
  const lh = size * 1.25;
  const top = by + (bh - lh * lines.length) / 2;
  const ax = f.align === 'left' ? bx : f.align === 'right' ? bx + bw : bx + bw / 2;
  const anchor = f.align === 'left' ? 'start' : f.align === 'right' ? 'end' : 'middle';
  const tsp = lines.map((l, i) => `<tspan x="${ax.toFixed(1)}" y="${(top + lh * i + size * 0.92).toFixed(1)}">${esc(l)}</tspan>`).join('');
  return `<text font-family="'Open Sans', sans-serif" font-size="${size.toFixed(1)}" font-weight="${bold ? 700 : 400}" fill="${f.color}" text-anchor="${anchor}" letter-spacing="${spacing}">${tsp}</text>`;
}

// ---------- trang tri ----------
function shade(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v + amt * (amt < 0 ? v : 255 - v))));
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => c(v).toString(16).padStart(2, '0')).join('')}`;
}

function divider(cx: number, y: number, len: number, u: number): string {
  const d = 9 * u;
  return `<g><line x1="${cx - len}" y1="${y}" x2="${cx - 22 * u}" y2="${y}" stroke="url(#gold)" stroke-width="${3 * u}" stroke-linecap="round"/>
<line x1="${cx + 22 * u}" y1="${y}" x2="${cx + len}" y2="${y}" stroke="url(#gold)" stroke-width="${3 * u}" stroke-linecap="round"/>
<path d="M${cx} ${y - d} L${cx + d} ${y} L${cx} ${y + d} L${cx - d} ${y} Z" fill="url(#gold)"/></g>`;
}

function frame(W: number, H: number, p: string, u: number): string {
  const m = 34 * u, g = 18 * u, o = m + g;
  const corner = (x: number, y: number, sx: number, sy: number) =>
    `<path d="M${x + sx * 10 * u} ${y + sy * 70 * u} V${y + sy * 10 * u} H${x + sx * 70 * u}" fill="none" stroke="url(#gold)" stroke-width="${5 * u}" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M${x} ${y - 11 * u} l${11 * u} ${11 * u} l${-11 * u} ${11 * u} l${-11 * u} ${-11 * u} Z" fill="url(#gold)"/>`;
  return `<rect x="${m}" y="${m}" width="${W - 2 * m}" height="${H - 2 * m}" fill="none" stroke="${p}" stroke-width="${10 * u}"/>
<rect x="${o}" y="${o}" width="${W - 2 * o}" height="${H - 2 * o}" fill="none" stroke="url(#gold)" stroke-width="${3 * u}"/>
<rect x="${o + 12 * u}" y="${o + 12 * u}" width="${W - 2 * (o + 12 * u)}" height="${H - 2 * (o + 12 * u)}" fill="none" stroke="${p}" stroke-width="${1.2 * u}" opacity="0.55"/>
${corner(o + 22 * u, o + 22 * u, 1, 1)}${corner(W - o - 22 * u, o + 22 * u, -1, 1)}${corner(o + 22 * u, H - o - 22 * u, 1, -1)}${corner(W - o - 22 * u, H - o - 22 * u, -1, -1)}`;
}

function photo(cx: number, cy: number, r: number, p: string, url: string | null | undefined, u: number, shape: 'RECT' | 'CIRCLE', bw: number, bh: number): string {
  const rings = [34, 64, 100].map((d, i) => `<circle cx="${cx}" cy="${cy}" r="${r + d * u}" fill="none" stroke="url(#gold)" stroke-width="${(3 - i * 0.6) * u}" opacity="${0.55 - i * 0.17}"/>`).join('');
  let rays = '';
  for (let i = 0; i < 36; i++) {
    const a = (i * Math.PI * 2) / 36;
    rays += `<line x1="${(cx + Math.cos(a) * (r + 108 * u)).toFixed(1)}" y1="${(cy + Math.sin(a) * (r + 108 * u)).toFixed(1)}" x2="${(cx + Math.cos(a) * (r + 150 * u)).toFixed(1)}" y2="${(cy + Math.sin(a) * (r + 150 * u)).toFixed(1)}" stroke="url(#gold)" stroke-width="${2 * u}" opacity="0.28"/>`;
  }
  const clip = shape === 'CIRCLE' ? `<circle cx="${cx}" cy="${cy}" r="${r}"/>` : `<rect x="${cx - bw / 2}" y="${cy - bh / 2}" width="${bw}" height="${bh}" rx="${14 * u}"/>`;
  const frameShape = shape === 'CIRCLE'
    ? `<circle cx="${cx}" cy="${cy}" r="${r + 7 * u}" fill="none" stroke="url(#gold)" stroke-width="${10 * u}"/><circle cx="${cx}" cy="${cy}" r="${r - 2 * u}" fill="none" stroke="#fff" stroke-width="${5 * u}"/>`
    : `<rect x="${cx - bw / 2 - 6 * u}" y="${cy - bh / 2 - 6 * u}" width="${bw + 12 * u}" height="${bh + 12 * u}" rx="${18 * u}" fill="none" stroke="url(#gold)" stroke-width="${10 * u}"/>`;
  const content = url
    ? `<image href="${esc(url)}" x="${cx - (shape === 'CIRCLE' ? r : bw / 2)}" y="${cy - (shape === 'CIRCLE' ? r : bh / 2)}" width="${shape === 'CIRCLE' ? 2 * r : bw}" height="${shape === 'CIRCLE' ? 2 * r : bh}" preserveAspectRatio="xMidYMid slice"/>`
    : `<rect x="${cx - r}" y="${cy - r}" width="${2 * r}" height="${2 * r}" fill="url(#ph)"/>
<circle cx="${cx}" cy="${cy - r * 0.18}" r="${r * 0.3}" fill="${shade(p, 0.55)}"/>
<path d="M${cx - r * 0.62} ${cy + r} C${cx - r * 0.62} ${cy + r * 0.38} ${cx - r * 0.3} ${cy + r * 0.22} ${cx} ${cy + r * 0.22} C${cx + r * 0.3} ${cy + r * 0.22} ${cx + r * 0.62} ${cy + r * 0.38} ${cx + r * 0.62} ${cy + r} Z" fill="${shade(p, 0.55)}"/>`;
  return `<g>${shape === 'CIRCLE' ? `<g clip-path="url(#inner)">${rings}${rays}</g>` : ''}<g filter="url(#shadow)"><clipPath id="pclip">${clip}</clipPath><g clip-path="url(#pclip)">${content}</g></g>${frameShape}</g>`;
}

function ribbon(f: HonorTextField, W: number, H: number, p: string, u: number): string {
  const x = f.x * W, y = f.y * H, w = f.w * W, h = f.h * H, ext = 44 * u, tail = 52 * u, off = 16 * u;
  const dark = shade(p, -0.35);
  const lx = x - ext, rx = x + w + ext;
  return `<g filter="url(#shadow)">
<polygon points="${lx - tail},${y + off} ${lx + 24 * u},${y + off} ${lx + 24 * u},${y + h + off} ${lx - tail},${y + h + off} ${lx - tail + 30 * u},${y + h / 2 + off}" fill="${dark}"/>
<polygon points="${rx + tail},${y + off} ${rx - 24 * u},${y + off} ${rx - 24 * u},${y + h + off} ${rx + tail},${y + h + off} ${rx + tail - 30 * u},${y + h / 2 + off}" fill="${dark}"/>
<polygon points="${lx},${y + h} ${lx + 36 * u},${y + h} ${lx + 36 * u},${y + h + off}" fill="${shade(p, -0.55)}"/>
<polygon points="${rx},${y + h} ${rx - 36 * u},${y + h} ${rx - 36 * u},${y + h + off}" fill="${shade(p, -0.55)}"/>
<rect x="${lx}" y="${y}" width="${rx - lx}" height="${h}" fill="url(#band)"/>
<rect x="${lx + 8 * u}" y="${y + 8 * u}" width="${rx - lx - 16 * u}" height="${h - 16 * u}" fill="none" stroke="url(#gold)" stroke-width="${2.5 * u}"/></g>`;
}

export interface RenderOptions { layout: HonorLayout; type?: HonorType; config: HonorConfig; data: HonorData; bgUrl?: string | null }

export function renderCertificateSvg({ layout, type = 'CERTIFICATE', config, data, bgUrl }: RenderOptions): string {
  const { w: W, h: H } = LAYOUT_SIZE[layout];
  const u = Math.min(W, H) / 1080;
  const { primary: p, accent: a } = config.colors;
  const s = specFor(layout);
  const f = config.fields;
  const land = layout === 'LANDSCAPE_16_9';
  const ornament = type === 'CERTIFICATE'
    ? frame(W, H, p, u)
    : type === 'AVATAR_FRAME'
      ? `<rect x="${42 * u}" y="${42 * u}" width="${W - 84 * u}" height="${H - 84 * u}" rx="${36 * u}" fill="none" stroke="${p}" stroke-width="${12 * u}"/><rect x="${62 * u}" y="${62 * u}" width="${W - 124 * u}" height="${H - 124 * u}" rx="${28 * u}" fill="none" stroke="url(#gold)" stroke-width="${5 * u}"/>`
      : type === 'BANNER'
        ? `<rect x="0" y="0" width="${28 * u}" height="${H}" fill="${p}"/><rect x="${W - 28 * u}" y="0" width="${28 * u}" height="${H}" fill="${p}"/><rect x="${28 * u}" y="${38 * u}" width="${W - 56 * u}" height="${8 * u}" fill="url(#gold)"/><rect x="${28 * u}" y="${H - 46 * u}" width="${W - 56 * u}" height="${8 * u}" fill="url(#gold)"/>`
        : `<rect x="${34 * u}" y="${34 * u}" width="${W - 68 * u}" height="${H - 68 * u}" fill="none" stroke="url(#gold)" stroke-width="${7 * u}"/><rect x="${34 * u}" y="${34 * u}" width="${W - 68 * u}" height="${H * 0.16}" fill="${p}"/>`;
  const defs = `<defs>
<linearGradient id="gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${shade(a, 0.35)}"/><stop offset="0.5" stop-color="${a}"/><stop offset="1" stop-color="${shade(a, -0.25)}"/></linearGradient>
<linearGradient id="band" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${shade(p, 0.18)}"/><stop offset="1" stop-color="${shade(p, -0.12)}"/></linearGradient>
<linearGradient id="ph" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${shade(p, 0.9)}"/><stop offset="1" stop-color="${shade(p, 0.75)}"/></linearGradient>
<radialGradient id="paper" cx="0.5" cy="0.45" r="0.75"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#f4eedd"/></radialGradient>
<pattern id="lines" width="${14 * u}" height="${14 * u}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="${14 * u}" stroke="${p}" stroke-width="${1.2 * u}" opacity="0.05"/></pattern>
<clipPath id="inner"><rect x="${52 * u}" y="${52 * u}" width="${W - 104 * u}" height="${H - 104 * u}"/></clipPath>
<filter id="shadow" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="${6 * u}" stdDeviation="${8 * u}" flood-color="#000" flood-opacity="0.22"/></filter>
</defs>`;

  const custom = !!bgUrl;
  const art = custom
    ? `<image href="${esc(bgUrl!)}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice"/>`
    : `<rect width="${W}" height="${H}" fill="url(#paper)"/><rect width="${W}" height="${H}" fill="url(#lines)"/>
<circle cx="0" cy="0" r="${H * 0.3}" fill="${p}" opacity="0.045"/><circle cx="${W}" cy="${H}" r="${H * 0.3}" fill="${p}" opacity="0.045"/>
<circle cx="${W}" cy="0" r="${H * 0.14}" fill="${a}" opacity="0.10"/><circle cx="0" cy="${H}" r="${H * 0.14}" fill="${a}" opacity="0.10"/>
${ornament}`;

  const hd = s.head;
  const title = type === 'ROSTER_POSTER' ? 'DANH SÁCH VINH DANH' : type === 'AVATAR_FRAME' ? 'GƯƠNG MẶT VINH DANH' : 'VINH DANH';
  const subtitle = type === 'ROSTER_POSTER' ? 'GHI NHẬN THÀNH TÍCH TIÊU BIỂU' : 'SINH VIÊN ĐẠT DANH HIỆU';
  const titleSpacing = (type === 'ROSTER_POSTER' ? 6 : 14) * u;
  const titleSize = fitSingleLineSize(title, W * 0.82, type === 'ROSTER_POSTER' ? hd.titleSize * 0.72 : hd.titleSize, true, titleSpacing);
  const heading = custom ? '' : `
<text x="${hd.cx}" y="${hd.headerY}" text-anchor="middle" font-family="'Open Sans', sans-serif" font-weight="700" font-size="${hd.headerSize}" letter-spacing="${5 * u}" fill="${p}">TRƯỜNG CAO ĐẲNG CÔNG NGHỆ THỦ ĐỨC</text>
<text x="${hd.cx + 6 * u}" y="${hd.titleY}" text-anchor="middle" font-family="'Open Sans', sans-serif" font-weight="700" font-size="${titleSize}" letter-spacing="${titleSpacing}" fill="url(#gold)" stroke="${shade(a, -0.35)}" stroke-width="${1.2 * u}" paint-order="stroke">${title}</text>
${divider(hd.cx, hd.lineY, (land ? 230 : 190) * u, u)}
<text x="${hd.cx + 4 * u}" y="${hd.subY}" text-anchor="middle" font-family="'Open Sans', sans-serif" font-weight="700" font-size="${hd.subSize}" letter-spacing="${8 * u}" fill="${p}">${subtitle}</text>`;

  const ph = f.studentPhoto;
  const pcx = ph ? (ph.x + ph.w / 2) * W : s.photo.cx;
  const pcy = ph ? (ph.y + ph.h / 2) * H : s.photo.cy;
  const pr = ph ? (Math.min(ph.w * W, ph.h * H)) / 2 : s.photo.r;
  const photoSvg = ph ? photo(pcx, pcy, pr, p, data.photoUrl, u, ph.shape, ph.w * W, ph.h * H) : '';

  // MSSV + lop tren cung mot dong neu mau khong co o MSSV rieng
  const classText = f.mssv ? `Lớp: ${data.className}` : `${data.mssv ? `MSSV: ${data.mssv}  ·  ` : ''}Lớp: ${data.className}`;
  const body = [
    textBlock(f.fullName, data.fullName, W, H, true, 1, 1 * u),
    f.mssv && data.mssv ? textBlock(f.mssv, `MSSV: ${data.mssv}`, W, H, false, 1) : '',
    textBlock(f.className, classText, W, H, false, 1),
    textBlock(f.faculty, data.faculty, W, H, false, 1),
    custom || type !== 'CERTIFICATE' ? '' : ribbon(f.awardTitle, W, H, p, u),
    textBlock(f.awardTitle, data.awardTitle, W, H, true, 1, 3 * u),
    textBlock(f.achievementContent, data.achievementContent, W, H, false, 4),
    f.academicYear && data.academicYear ? textBlock(f.academicYear, data.academicYear, W, H, true, 1, 2 * u) : '',
  ].join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" style="display:block;width:100%;height:auto" role="img" aria-label="Xem trước mẫu vinh danh">${defs}${art}${heading}${photoSvg}${body}</svg>`;
}
