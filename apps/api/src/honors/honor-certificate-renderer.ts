import { Injectable } from '@nestjs/common';
import { readFileSync } from 'fs';
import { join } from 'path';
import fontkit, { FontFace } from 'fontkit';
import PDFDocument from 'pdfkit';
import sharp from 'sharp';
import { HonorTemplate, HonorTemplateConfig, TemplateBox, TemplateTextField } from '../honor-templates/honor-template.entity';

interface RenderInput {
  template: HonorTemplate;
  values: Record<string, string>;
  background?: Buffer | null;
  portrait?: Buffer | null;
}

interface RenderedPage {
  width: number;
  height: number;
  png: Buffer;
}

const MAX_BACKGROUND_PIXELS = 25_000_000;
const MAX_OUTPUT_BYTES = 10 * 1024 * 1024;
const PAGE_DIMENSIONS: Record<HonorTemplate['layout'], [number, number]> = {
  PORTRAIT_4_5: [1200, 1500],
  SQUARE_1_1: [1500, 1500],
  LANDSCAPE_16_9: [1920, 1080],
  A4_PRINT: [1240, 1754],
};

function validBox(box: TemplateBox | undefined): box is TemplateBox {
  return Boolean(box)
    && Number.isFinite(box!.x) && Number.isFinite(box!.y)
    && Number.isFinite(box!.w) && Number.isFinite(box!.h)
    && box!.x >= 0 && box!.y >= 0 && box!.w > 0 && box!.h > 0
    && box!.x + box!.w <= 1 && box!.y + box!.h <= 1;
}

@Injectable()
export class HonorCertificateRenderer {
  private readonly regular = fontkit.create(readFileSync(join(__dirname, '../../assets/fonts/OpenSans-Regular.ttf')));
  private readonly bold = fontkit.create(readFileSync(join(__dirname, '../../assets/fonts/OpenSans-Bold.ttf')));

  async render(input: RenderInput): Promise<RenderedPage> {
    const config = input.template.config;
    this.validateConfig(config);
    const [width, height] = PAGE_DIMENSIONS[input.template.layout];
    const svg = this.createOverlay(config, input.values, width, height);
    const layers: sharp.OverlayOptions[] = [];

    if (input.portrait && config.fields.studentPhoto) {
      const box = config.fields.studentPhoto;
      const left = Math.round(box.x * width);
      const top = Math.round(box.y * height);
      const photoWidth = Math.max(1, Math.round(box.w * width));
      const photoHeight = Math.max(1, Math.round(box.h * height));
      let photo = await sharp(input.portrait, { limitInputPixels: MAX_BACKGROUND_PIXELS })
        .rotate()
        .resize(photoWidth, photoHeight, { fit: 'cover' })
        .png()
        .toBuffer();
      if (box.shape === 'CIRCLE') {
        const mask = Buffer.from(
          `<svg width="${photoWidth}" height="${photoHeight}" xmlns="http://www.w3.org/2000/svg"><ellipse cx="${photoWidth / 2}" cy="${photoHeight / 2}" rx="${photoWidth / 2}" ry="${photoHeight / 2}" fill="#fff"/></svg>`,
        );
        photo = await sharp(photo).composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
      }
      layers.push({ input: photo, left, top });
    }

    layers.push({ input: Buffer.from(svg) });
    let page = sharp({
      create: { width, height, channels: 4, background: '#ffffff' },
      limitInputPixels: MAX_BACKGROUND_PIXELS,
    });
    if (input.background) {
      const background = await sharp(input.background, { limitInputPixels: MAX_BACKGROUND_PIXELS })
        .rotate()
        .resize(width, height, { fit: 'cover' })
        .png()
        .toBuffer();
      page = sharp(background);
    }
    const png = await page.composite(layers).png().toBuffer();
    if (png.length > MAX_OUTPUT_BYTES) {
      throw new Error('Rendered certificate exceeds the 10 MB storage limit.');
    }
    return { width, height, png };
  }

  async toJpeg(page: RenderedPage): Promise<Buffer> {
    const output = await sharp(page.png).jpeg({ quality: 90, mozjpeg: true }).toBuffer();
    this.assertOutputSize(output);
    return output;
  }

  async toPdf(page: RenderedPage): Promise<Buffer> {
    const width = page.width * 72 / 150;
    const height = page.height * 72 / 150;
    return new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({
        size: [width, height],
        margin: 0,
        info: { Title: 'Chứng nhận tuyên dương', Creator: 'TDC Honors' },
      });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer | Uint8Array) => chunks.push(Buffer.from(chunk)));
      doc.on('error', reject);
      doc.on('end', () => {
        const output = Buffer.concat(chunks);
        try {
          this.assertOutputSize(output);
          resolve(output);
        } catch (error) {
          reject(error);
        }
      });
      doc.image(page.png, 0, 0, { width, height });
      doc.end();
    });
  }

  private createOverlay(config: HonorTemplateConfig, values: Record<string, string>, width: number, height: number): string {
    const frame = Math.max(10, Math.round(Math.min(width, height) * 0.02));
    const elements = [
      `<rect x="${frame}" y="${frame}" width="${width - frame * 2}" height="${height - frame * 2}" fill="none" stroke="${config.colors.primary}" stroke-width="5"/>`,
    ];

    for (const [key, field] of Object.entries(config.fields)) {
      if (key === 'studentPhoto' || !field || !('fontSize' in field)) continue;
      const textField = field as TemplateTextField;
      const text = values[key] ?? '';
      if (!text) continue;
      const font = textField.bold ? this.bold : this.regular;
      const scale = height * (textField.fontSize / 100) / font.unitsPerEm;
      const boxWidth = textField.w * width;
      const boxHeight = textField.h * height;
      const maxLines = Math.min(10, Math.max(1, textField.maxLines ?? 2));
      const lines = this.wrap(font, text, boxWidth, scale, maxLines);
      const lineHeight = Math.min(height * textField.fontSize / 100 * 1.2, boxHeight / lines.length);
      const firstBaseline = textField.y * height + (boxHeight - lineHeight * lines.length) / 2 + lineHeight * 0.85;
      lines.forEach((line, lineIndex) => {
        const run = font.layout(line);
        const lineWidth = run.positions.reduce((sum, position) => sum + position.xAdvance, 0) * scale;
        const availableWidth = Math.max(0, boxWidth - lineWidth);
        const startX = textField.x * width + (
          textField.align === 'center' ? availableWidth / 2
            : textField.align === 'right' ? availableWidth : 0
        );
        let cursorX = startX;
        run.glyphs.forEach((glyph, index) => {
          const position = run.positions[index];
          const x = cursorX + position.xOffset * scale;
          const baseline = firstBaseline + lineIndex * lineHeight - position.yOffset * scale;
          const path = glyph.path.toSVG();
          if (path) {
            elements.push(`<path d="${path}" transform="translate(${x.toFixed(2)} ${baseline.toFixed(2)}) scale(${scale.toFixed(6)} ${(-scale).toFixed(6)})" fill="${textField.color}"/>`);
          }
          cursorX += position.xAdvance * scale;
        });
      });
    }

    const photo = config.fields.studentPhoto;
    if (photo) {
      const x = photo.x * width;
      const y = photo.y * height;
      const w = photo.w * width;
      const h = photo.h * height;
      if (photo.shape === 'CIRCLE') {
        elements.push(`<ellipse cx="${x + w / 2}" cy="${y + h / 2}" rx="${w / 2}" ry="${h / 2}" fill="none" stroke="${config.colors.accent}" stroke-width="4"/>`);
      } else {
        elements.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="${config.colors.accent}" stroke-width="4"/>`);
      }
    }

    if (config.signature.enabled && config.signature.box) {
      const box = config.signature.box;
      const lineValues = [config.signature.label, config.signature.signerName, config.signature.signerTitle].filter(
        (value): value is string => Boolean(value),
      );
      lineValues.forEach((value, index) => {
        const textField: TemplateTextField = {
          ...box,
          y: box.y + box.h * index / lineValues.length,
          h: box.h / lineValues.length,
          fontSize: Math.min(3, 20 / Math.max(1, lineValues.length)),
          align: 'center',
          color: config.colors.text,
          bold: index === 1,
        };
        elements.push(...this.renderText(this.bold, textField, value, width, height));
      });
    }

    return `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">${elements.join('')}</svg>`;
  }

  private renderText(font: FontFace, field: TemplateTextField, value: string, width: number, height: number): string[] {
    const scale = height * (field.fontSize / 100) / font.unitsPerEm;
    const run = font.layout(value);
    const lineWidth = run.positions.reduce((sum, position) => sum + position.xAdvance, 0) * scale;
    const x = field.x * width + Math.max(0, field.w * width - lineWidth) / 2;
    const baseline = (field.y + field.h * 0.5) * height;
    let cursorX = x;
    return run.glyphs.flatMap((glyph, index) => {
      const position = run.positions[index];
      const path = glyph.path.toSVG();
      const currentX = cursorX + position.xOffset * scale;
      const currentBaseline = baseline - position.yOffset * scale;
      cursorX += position.xAdvance * scale;
      return path
        ? [`<path d="${path}" transform="translate(${currentX.toFixed(2)} ${currentBaseline.toFixed(2)}) scale(${scale.toFixed(6)} ${(-scale).toFixed(6)})" fill="${field.color}"/>`]
        : [];
    });
  }

  private wrap(font: FontFace, text: string, maxWidth: number, scale: number, maxLines: number): string[] {
    const words = text.trim().split(/\s+/u).filter(Boolean);
    if (!words.length) return [];
    const measure = (value: string) => font.layout(value).positions.reduce((sum, position) => sum + position.xAdvance, 0) * scale;
    const lines: string[] = [];
    let current = '';
    let truncated = false;
    for (const [index, word] of words.entries()) {
      const candidate = current ? `${current} ${word}` : word;
      if (measure(candidate) <= maxWidth || !current) {
        current = candidate;
      } else {
        lines.push(current);
        current = word;
        if (lines.length === maxLines) {
          truncated = index < words.length - 1;
          current = '';
          break;
        }
      }
    }
    if (lines.length < maxLines && current) lines.push(current);
    const lastIndex = lines.length - 1;
    if (lastIndex >= 0 && (truncated || measure(lines[lastIndex]) > maxWidth)) {
      let last = lines[lastIndex];
      while (last && measure(`${last}…`) > maxWidth) last = Array.from(last).slice(0, -1).join('');
      lines[lastIndex] = last && measure(`${last}…`) <= maxWidth ? `${last}…` : '';
    }
    return lines;
  }

  private validateConfig(config: HonorTemplateConfig): void {
    if (!config || !config.colors || !config.fields || !config.signature) {
      throw new Error('Active certificate template is missing required layout configuration.');
    }
    if (config.font?.family !== 'OpenSans') {
      throw new Error('Active certificate template requests an unsupported font.');
    }
    const requiredFields = [
      config.fields.fullName,
      config.fields.className,
      config.fields.faculty,
      config.fields.awardTitle,
      config.fields.achievementContent,
    ];
    if (requiredFields.some((field) => !field)) {
      throw new Error('Active certificate template is missing required text fields.');
    }
    const textFields = [
      ...requiredFields,
      config.fields.mssv,
      config.fields.academicYear,
    ].filter((field): field is TemplateTextField => Boolean(field));
    if (!textFields.every((field) => validBox(field)
      && Number.isFinite(field.fontSize) && field.fontSize >= 1 && field.fontSize <= 20
      && ['left', 'center', 'right'].includes(field.align)
      && /^#[0-9a-f]{6}$/i.test(field.color))) {
      throw new Error('Active certificate template contains invalid layout configuration.');
    }
    const photo = config.fields.studentPhoto;
    if (photo && (!validBox(photo) || !['RECT', 'CIRCLE'].includes(photo.shape))) {
      throw new Error('Active certificate template contains invalid photo configuration.');
    }
    if (config.signature.enabled && !validBox(config.signature.box)) {
      throw new Error('Active certificate template contains invalid signature configuration.');
    }
    if (![config.colors.primary, config.colors.text, config.colors.accent].every((color) => /^#[0-9a-f]{6}$/i.test(color))) {
      throw new Error('Active certificate template contains invalid theme colors.');
    }
  }

  private assertOutputSize(output: Buffer): void {
    if (output.length > MAX_OUTPUT_BYTES) {
      throw new Error('Rendered certificate exceeds the 10 MB storage limit.');
    }
  }
}
