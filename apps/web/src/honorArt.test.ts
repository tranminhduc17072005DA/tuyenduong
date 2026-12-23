// Kiem tra logic ve mau vinh danh: bo cuc chuan hop le voi API, chu khong tran khung, SVG an toan
import { describe, expect, it } from 'vitest';
import { fitText, HonorLayout, LAYOUT_SIZE, presetConfig, renderCertificateSvg, SAMPLE, textWidth, THEMES, wrapLines } from './honorArt';

const layouts = Object.keys(LAYOUT_SIZE) as HonorLayout[];
const themes = Object.keys(THEMES) as Array<keyof typeof THEMES>;

describe('bo cuc chuan (presetConfig)', () => {
  it.each(layouts.flatMap((l) => themes.map((t) => [l, t] as const)))('%s / %s: moi khung nam trong trang, mau #RRGGBB, co chu 1..20', (layout, theme) => {
    const c = presetConfig(layout, theme);
    const boxes = [...Object.values(c.fields)];
    for (const b of boxes) {
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.y).toBeGreaterThanOrEqual(0);
      expect(b.x + b.w).toBeLessThanOrEqual(1 + 1e-6);
      expect(b.y + b.h).toBeLessThanOrEqual(1 + 1e-6);
      if ('color' in b) {
        expect(b.color).toMatch(/^#[0-9a-f]{6}$/i);
        expect(b.fontSize).toBeGreaterThanOrEqual(1);
        expect(b.fontSize).toBeLessThanOrEqual(20);
      }
    }
    for (const col of Object.values(c.colors)) expect(col).toMatch(/^#[0-9a-f]{6}$/i);
  });
  it('giao dien do-vang tao dung mau rieng cho preview', () => {
    const red = presetConfig('A4_PRINT', 'RED');
    const svg = renderCertificateSvg({ layout: 'A4_PRINT', config: red, data: SAMPLE });
    expect(red.colors.primary).toBe(THEMES.RED.primary);
    expect(red.colors.accent).toBe(THEMES.RED.accent);
    expect(svg).toContain(`fill="${THEMES.RED.primary}"`);
    expect(red.font.family).toBe('OpenSans');
  });
});

describe('xu ly chu', () => {
  it('wrapLines tach dong theo do rong, khong dong nao vuot qua', () => {
    const lines = wrapLines('Đạt danh hiệu Sinh viên 5 tốt cấp trường năm học 2026–2027', 400, 28, false);
    expect(lines.length).toBeGreaterThan(1);
    for (const l of lines) expect(textWidth(l, 28, false)).toBeLessThanOrEqual(400);
  });
  it('wrapLines tach ca MSSV/tu dai khong co khoang trang', () => {
    const lines = wrapLines('A'.repeat(80), 200, 20, true);
    expect(lines.length).toBeGreaterThan(1);
    for (const l of lines) expect(textWidth(l, 20, true)).toBeLessThanOrEqual(200);
  });
  it('fitText thu nho co chu cho ten dai ve mot dong', () => {
    const r = fitText('NGUYỄN THỊ HOÀNG KIM NGỌC ANH THƯ', 900, 100, 72, true, 1);
    expect(r.lines).toHaveLength(1);
    expect(r.size).toBeLessThan(72);
    expect(textWidth(r.lines[0], r.size, true)).toBeLessThanOrEqual(900);
  });
  it('fitText cat va them dau ... khi qua dai', () => {
    const r = fitText('x'.repeat(40) + ' ' + 'y'.repeat(200), 300, 40, 30, false, 1);
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0].endsWith('…')).toBe(true);
    expect(textWidth(r.lines[0], r.size, false)).toBeLessThanOrEqual(300);
  });
});

describe('renderCertificateSvg', () => {
  it('co du chu lieu mau va anh chan dung gia', () => {
    const svg = renderCertificateSvg({ layout: 'A4_PRINT', config: presetConfig('A4_PRINT'), data: SAMPLE });
    expect(svg).toContain('VINH DANH');
    expect(svg).toContain('NGUYỄN VĂN A');
    expect(svg).toContain('MSSV: 123456');
    expect(svg).toContain('SINH VIÊN 5 TỐT');
  });
  it('[BM] thoat ky tu dac biet trong du lieu, khong chen duoc the', () => {
    const svg = renderCertificateSvg({
      layout: 'SQUARE_1_1', config: presetConfig('SQUARE_1_1'), data: { ...SAMPLE, fullName: '<script>alert(1)</script> & "x"' },
    });
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&lt;script&gt;');
  });
  it('co anh nen tuy chinh thi bo khung trang tri', () => {
    const svg = renderCertificateSvg({ layout: 'A4_PRINT', config: presetConfig('A4_PRINT'), data: SAMPLE, bgUrl: 'blob:abc' });
    expect(svg).toContain('blob:abc');
    expect(svg).not.toContain('VINH DANH');
  });
  it('preview dung trang tri rieng theo loai mau', () => {
    const config = presetConfig('LANDSCAPE_16_9');
    const banner = renderCertificateSvg({ layout: 'LANDSCAPE_16_9', type: 'BANNER', config, data: SAMPLE });
    const roster = renderCertificateSvg({ layout: 'LANDSCAPE_16_9', type: 'ROSTER_POSTER', config, data: SAMPLE });
    expect(banner).toContain('width="28"');
    expect(roster).toContain('DANH SÁCH VINH DANH');
    expect(roster).not.toEqual(banner);
  });
  it('thu nho tieu de khung anh de khong tran khoi trang', () => {
    const svg = renderCertificateSvg({ layout: 'PORTRAIT_4_5', type: 'AVATAR_FRAME', config: presetConfig('PORTRAIT_4_5'), data: SAMPLE });
    const titleSize = Number(svg.match(/font-size="([\d.]+)" letter-spacing="14"[^>]*>GƯƠNG MẶT VINH DANH/)?.[1]);
    expect(titleSize).toBeGreaterThan(0);
    expect(textWidth('GƯƠNG MẶT VINH DANH', titleSize, true) + 14 * ('GƯƠNG MẶT VINH DANH'.length - 1)).toBeLessThanOrEqual(1080 * 0.82);
  });
});
