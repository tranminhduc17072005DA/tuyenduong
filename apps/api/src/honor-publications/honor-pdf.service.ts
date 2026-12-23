import { BadRequestException, Injectable } from "@nestjs/common";
import PDFDocument from "pdfkit";
import { join } from "path";
import fontkit from "fontkit";
import {
  HonorTemplateConfig,
  TemplateTextField,
} from "../honor-templates/honor-template.entity";

export interface HonorRenderStudent {
  mssv: string;
  fullName: string;
  className: string;
  faculty: string;
  awardTitle: string;
  academicYear?: string;
  achievementContent: string;
  photoData?: string | null;
}
export type HonorRenderFormat = "PDF" | "PNG" | "JPG";

const academicYearLabel = (value: string) =>
  value && !value.toLowerCase().startsWith("năm học ")
    ? `Năm học ${value}`
    : value;

function fitText(
  font: any,
  value: string,
  box: TemplateTextField,
  pageWidth: number,
  pageHeight: number,
) {
  const width = box.w * pageWidth;
  const height = box.h * pageHeight;
  const maxLines = Math.max(1, box.maxLines ?? 8);
  const wrap = (fontSize: number) => {
    const lines: string[] = [];
    const measure = (text: string) =>
      (font.layout(text).advanceWidth * fontSize) / font.unitsPerEm;
    for (const paragraph of value.split(/\r?\n/)) {
      let current = "";
      for (const word of paragraph.split(/\s+/).filter(Boolean)) {
        const candidate = current ? `${current} ${word}` : word;
        if (measure(candidate) <= width) {
          current = candidate;
          continue;
        }
        if (current) lines.push(current);
        let piece = "";
        for (const char of Array.from(word)) {
          if (piece && measure(piece + char) > width) {
            lines.push(piece);
            piece = char;
          } else piece += char;
        }
        current = piece;
      }
      if (current || !paragraph) lines.push(current);
    }
    return lines;
  };
  const initial = Math.max(8, (box.fontSize / 100) * pageHeight);
  for (let fontSize = initial; fontSize >= 8; fontSize *= 0.92) {
    const lines = wrap(fontSize);
    const rows = Math.max(
      1,
      Math.min(maxLines, Math.floor(height / (fontSize * 1.2))),
    );
    if (lines.length <= rows) return { lines, fontSize };
  }
  const fontSize = 8;
  const rows = Math.max(
    1,
    Math.min(maxLines, Math.floor(height / (fontSize * 1.2))),
  );
  const wrapped = wrap(fontSize);
  const lines = wrapped.slice(0, rows);
  if (wrapped.length > rows && lines.length) {
    let last = lines[lines.length - 1].trimEnd();
    while (
      last &&
      (font.layout(`${last}…`).advanceWidth * fontSize) / font.unitsPerEm >
        width
    )
      last = last.slice(0, -1);
    lines[lines.length - 1] = `${last}…`;
  }
  return { lines, fontSize };
}

@Injectable()
export class HonorPdfService {
  async renderOutput(
    config: HonorTemplateConfig,
    layout: string,
    students: HonorRenderStudent[],
    format: HonorRenderFormat,
    background?: { mimeType: string; data: Buffer } | null,
    templateType?: string,
  ): Promise<Buffer> {
    if (format !== "PDF") {
      throw new BadRequestException(
        "PNG/JPG ph?i ???c d?ng tr?c ti?p t? Canvas Studio.",
      );
    }
    if (
      background &&
      !["image/png", "image/jpeg"].includes(background.mimeType)
    ) {
      throw new BadRequestException(
        "PDFKit ch? h? tr? ?nh n?n PNG ho?c JPEG. H?y t?i l?i ?nh ? m?t trong hai ??nh d?ng n?y.",
      );
    }
    for (const student of students) {
      if (
        student.photoData &&
        !/^data:image\/(png|jpeg);base64,/.test(student.photoData)
      ) {
        throw new BadRequestException(
          `?nh ch?n dung c?a ${student.mssv} ph?i l? PNG ho?c JPEG ?? xu?t PDF.`,
        );
      }
    }
    return this.render(config, layout, students, background, templateType);
  }

  async render(
    config: HonorTemplateConfig,
    layout: string,
    students: HonorRenderStudent[],
    background?: { mimeType: string; data: Buffer } | null,
    templateType?: string,
  ): Promise<Buffer> {
    const size: Record<string, [number, number] | string> = {
      PORTRAIT_4_5: [800, 1000],
      SQUARE_1_1: [1000, 1000],
      LANDSCAPE_16_9: [1200, 675],
      A4_PRINT: "A4",
    };
    const doc = new PDFDocument({
      size: size[layout] ?? "A4",
      margin: 0,
      autoFirstPage: false,
      info: { Title: "Honor publication" },
    });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    const done = new Promise<Buffer>((resolve, reject) => {
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", reject);
    });
    const fontDir = join(__dirname, "..", "..", "assets", "fonts");
    const logoPath = join(
      __dirname,
      "..",
      "..",
      "assets",
      "brand",
      "cum3logo.png",
    );
    const regularFontPath = join(fontDir, "OpenSans-Regular.ttf");
    const boldFontPath = join(fontDir, "OpenSans-Bold.ttf");
    const regularFont = fontkit.openSync(regularFontPath);
    const boldFont = fontkit.openSync(boldFontPath);
    doc.registerFont("OpenSans", regularFontPath);
    doc.registerFont("OpenSans-Bold", boldFontPath);
    const pageGroups: HonorRenderStudent[][] =
      templateType === "ROSTER_POSTER" && students.length > 1
        ? Array.from({ length: Math.ceil(students.length / 36) }, (_, i) =>
            students.slice(i * 36, (i + 1) * 36),
          )
        : students.map((student) => [student]);
    for (const pageStudents of pageGroups) {
      const student = pageStudents[0];
      doc.addPage({ size: size[layout] ?? "A4", margin: 0 });
      const w = doc.page.width;
      const h = doc.page.height;
      doc.save().fillColor("#fbf8ef").rect(0, 0, w, h).fill().restore();
      if (background)
        doc.image(background.data, 0, 0, {
          cover: [w, h],
          align: "center",
          valign: "center",
        });
      if (!background && templateType === "CERTIFICATE") {
        const unit = Math.min(w, h) / 1080;
        doc.save().fillColor("#fcfaf3").rect(0, 0, w, h).fill();
        doc.save().rect(0, 0, w, h).clip();
        for (let offset = -h; offset < w; offset += 72 * unit) {
          doc
            .lineWidth(Math.max(0.35, unit * 0.35))
            .strokeColor("#eee5d0")
            .moveTo(offset, 0)
            .lineTo(offset + h, h)
            .stroke();
        }
        doc
          .fillColor("#f7f0df")
          .ellipse(w * 0.04, h * 0.04, w * 0.18, h * 0.13)
          .fill();
        doc
          .fillColor("#f7f0df")
          .ellipse(w * 0.96, h * 0.96, w * 0.2, h * 0.14)
          .fill();
        const portrait = config.fields.studentPhoto;
        if (portrait) {
          const cx = (portrait.x + portrait.w / 2) * w;
          const cy = (portrait.y + portrait.h / 2) * h;
          const radius = (Math.max(portrait.w * w, portrait.h * h) / 2) * 1.24;
          for (let ray = 0; ray < 32; ray++) {
            const angle = (Math.PI * 2 * ray) / 32;
            doc
              .lineWidth(Math.max(0.5, unit))
              .strokeColor("#e4cc87")
              .moveTo(
                cx + Math.cos(angle) * radius * 1.08,
                cy + Math.sin(angle) * radius * 1.08,
              )
              .lineTo(
                cx + Math.cos(angle) * radius * 1.2,
                cy + Math.sin(angle) * radius * 1.2,
              )
              .stroke();
          }
          for (const factor of [1.13, 1.22, 1.31]) {
            doc
              .lineWidth(Math.max(0.5, unit))
              .strokeColor("#e4cc87")
              .ellipse(cx, cy, radius * factor, radius * factor)
              .stroke();
          }
        }
        doc.restore().restore();
        doc
          .save()
          .lineWidth(Math.max(2, w * 0.006))
          .strokeColor(config.colors.accent)
          .rect(w * 0.018, h * 0.018, w * 0.964, h * 0.964)
          .stroke();
        doc
          .lineWidth(Math.max(1, w * 0.002))
          .strokeColor(config.colors.primary)
          .rect(w * 0.035, h * 0.035, w * 0.93, h * 0.93)
          .stroke();
        doc
          .fillColor(config.colors.primary)
          .rect(w * 0.04, h * 0.04, w * 0.92, h * 0.105)
          .fill();
        doc
          .fillColor(config.colors.accent)
          .rect(w * 0.04, h * 0.137, w * 0.92, h * 0.009)
          .fill();
        for (const [x, y] of [
          [0.052, 0.052],
          [0.932, 0.052],
          [0.052, 0.105],
          [0.932, 0.105],
        ])
          doc
            .rect(w * x, h * y, w * 0.038, h * 0.004)
            .rect(w * x, h * y, w * 0.004, h * 0.038)
            .fill();
        const medalX = w * 0.9,
          medalY = h * 0.091,
          medalR = Math.min(w, h) * 0.034;
        doc
          .fillColor(config.colors.accent)
          .circle(medalX, medalY, medalR)
          .fill();
        doc
          .fillColor("#fff8e7")
          .circle(medalX, medalY, medalR * 0.77)
          .fill();
        doc
          .fillColor(config.colors.primary)
          .circle(medalX, medalY, medalR * 0.59)
          .fill();
        doc
          .fillColor(config.colors.accent)
          .circle(medalX, medalY, medalR * 0.18)
          .fill();
        doc
          .rect(
            medalX - medalR * 0.52,
            medalY + medalR * 0.68,
            medalR * 0.42,
            medalR * 0.9,
          )
          .rect(
            medalX + medalR * 0.1,
            medalY + medalR * 0.68,
            medalR * 0.42,
            medalR * 0.9,
          )
          .fill();
        doc
          .font("OpenSans-Bold")
          .fontSize(Math.max(18, h * 0.032))
          .fillColor("#e5bd55")
          .text("VINH DANH", w * 0.2, h * 0.065, {
            width: w * 0.58,
            height: h * 0.04,
            align: "center",
          });
        doc
          .font("OpenSans")
          .fontSize(Math.max(8, h * 0.012))
          .fillColor("#f2d890")
          .text("GHI NHẬN THÀNH TÍCH XUẤT SẮC", w * 0.2, h * 0.112, {
            width: w * 0.58,
            height: h * 0.025,
            align: "center",
          });
        doc
          .fillColor(config.colors.accent)
          .rect(w * 0.25, h * 0.375, w * 0.5, h * 0.002)
          .fill()
          .circle(w * 0.25, h * 0.376, w * 0.006)
          .fill()
          .circle(w * 0.75, h * 0.376, w * 0.006)
          .fill()
          .restore();
      } else if (!background && templateType === "AVATAR_FRAME") {
        doc
          .save()
          .lineWidth(Math.max(4, w * 0.012))
          .strokeColor(config.colors.primary)
          .rect(w * 0.025, h * 0.025, w * 0.95, h * 0.95)
          .stroke();
        doc
          .lineWidth(Math.max(2, w * 0.006))
          .strokeColor(config.colors.accent)
          .rect(w * 0.045, h * 0.045, w * 0.91, h * 0.91)
          .stroke();
        doc
          .fillColor(config.colors.primary)
          .rect(w * 0.3, h * 0.035, w * 0.4, h * 0.055)
          .fill();
        doc
          .fillColor(config.colors.accent)
          .rect(w * 0.34, h * 0.09, w * 0.32, h * 0.008)
          .fill()
          .restore();
      } else if (!background && templateType === "BANNER") {
        doc
          .save()
          .fillColor(config.colors.primary)
          .rect(0, 0, w * 0.06, h)
          .rect(w * 0.94, 0, w * 0.06, h)
          .fill();
        doc
          .fillColor(config.colors.accent)
          .rect(w * 0.035, h * 0.045, w * 0.93, h * 0.014)
          .rect(w * 0.035, h * 0.94, w * 0.93, h * 0.014)
          .fill();
        doc
          .fillColor(config.colors.primary)
          .rect(w * 0.035, h * 0.06, w * 0.012, h * 0.88)
          .rect(w * 0.953, h * 0.06, w * 0.012, h * 0.88)
          .fill()
          .restore();
      } else if (templateType === "ROSTER_POSTER") {
        doc
          .save()
          .lineWidth(Math.max(2, w * 0.005))
          .strokeColor(config.colors.accent)
          .rect(w * 0.025, h * 0.02, w * 0.95, h * 0.96)
          .stroke();
        doc
          .fillColor(config.colors.primary)
          .rect(w * 0.025, h * 0.02, w * 0.95, h * 0.16)
          .fill();
        doc
          .fillColor(config.colors.accent)
          .rect(0, h * 0.16, w, h * 0.012)
          .fill();
        doc
          .font("OpenSans-Bold")
          .fontSize(Math.max(20, h * 0.05))
          .fillColor("#ffffff")
          .text(students[0].awardTitle, w * 0.07, h * 0.045, {
            width: w * 0.86,
            align: "center",
            ellipsis: true,
          });
        if (students[0].academicYear)
          doc
            .font("OpenSans")
            .fontSize(Math.max(12, h * 0.025))
            .text(
              academicYearLabel(students[0].academicYear),
              w * 0.07,
              h * 0.115,
              { width: w * 0.86, align: "center" },
            );
        const shown = pageStudents;
        const top = h * 0.22;
        const rowHeight = (h * 0.72) / Math.max(1, shown.length);
        shown.forEach((s, i) => {
          const y = top + i * rowHeight;
          if (i % 2 === 0)
            doc
              .fillColor("#f2f5f9")
              .rect(w * 0.07, y, w * 0.86, rowHeight)
              .fill();
          doc
            .font("OpenSans-Bold")
            .fontSize(Math.min(rowHeight * 0.36, h * 0.025))
            .fillColor(config.colors.primary)
            .text(`${i + 1}. ${s.fullName}`, w * 0.1, y + rowHeight * 0.12, {
              width: w * 0.8,
              height: rowHeight * 0.42,
              ellipsis: true,
            });
          doc
            .font("OpenSans")
            .fontSize(Math.min(rowHeight * 0.25, h * 0.018))
            .text(
              `${s.mssv} · ${s.className} · ${s.faculty}`,
              w * 0.13,
              y + rowHeight * 0.57,
              { width: w * 0.75, height: rowHeight * 0.3, ellipsis: true },
            );
        });
        doc.image(logoPath, w * 0.065, h * 0.065, {
          fit: [w * 0.075, h * 0.05],
        });
        continue;
      }
      const box = (name: keyof HonorTemplateConfig["fields"]) =>
        config.fields[name] as any;
      const draw = (
        name: keyof HonorTemplateConfig["fields"],
        text: string,
        bold = false,
      ) => {
        const b = box(name);
        if (!b || !text) return;
        const font = bold || b.bold ? boldFont : regularFont;
        const fitted = fitText(font, text, b, w, h);
        doc
          .font(bold || b.bold ? "OpenSans-Bold" : "OpenSans")
          .fontSize(fitted.fontSize)
          .fillColor(b.color ?? config.colors.text)
          .text(fitted.lines.join("\n"), b.x * w, b.y * h, {
            width: b.w * w,
            height: b.h * h,
            align: b.align ?? "left",
            ellipsis: true,
            lineBreak: false,
          });
      };
      if (templateType === "CERTIFICATE" && config.fields.awardTitle) {
        const b = config.fields.awardTitle,
          x = b.x * w,
          y = b.y * h,
          bw = b.w * w,
          bh = b.h * h;
        const unit = Math.min(w, h) / 1080,
          ext = 44 * unit,
          tail = 52 * unit,
          off = 16 * unit,
          left = x - ext,
          right = x + bw + ext;
        doc.save().fillColor(config.colors.primary);
        doc
          .moveTo(left - tail, y + off)
          .lineTo(left + 24 * unit, y + off)
          .lineTo(left + 24 * unit, y + bh + off)
          .lineTo(left - tail, y + bh + off)
          .lineTo(left - tail + 30 * unit, y + bh / 2 + off)
          .closePath()
          .fill();
        doc
          .moveTo(right + tail, y + off)
          .lineTo(right - 24 * unit, y + off)
          .lineTo(right - 24 * unit, y + bh + off)
          .lineTo(right + tail, y + bh + off)
          .lineTo(right + tail - 30 * unit, y + bh / 2 + off)
          .closePath()
          .fill();
        doc
          .fillColor(config.colors.accent)
          .rect(left, y, bw + 2 * ext, bh)
          .fill();
        doc
          .lineWidth(Math.max(1, 2.5 * unit))
          .strokeColor("#fff2c6")
          .rect(
            left + 8 * unit,
            y + 8 * unit,
            bw + 2 * ext - 16 * unit,
            bh - 16 * unit,
          )
          .stroke()
          .restore();
      }
      if (config.fields.studentPhoto && student.photoData) {
        const b = config.fields.studentPhoto;
        const bytes = Buffer.from(student.photoData.split(",")[1], "base64");
        if (b.shape === "CIRCLE") {
          doc
            .save()
            .circle(
              (b.x + b.w / 2) * w,
              (b.y + b.h / 2) * h,
              Math.min(b.w * w, b.h * h) / 2,
            )
            .clip();
        }
        doc.image(bytes, b.x * w, b.y * h, {
          cover: [b.w * w, b.h * h],
          align: "center",
          valign: "center",
        });
        if (b.shape === "CIRCLE") doc.restore();
        doc
          .save()
          .lineWidth(Math.max(2, w * 0.004))
          .strokeColor(config.colors.accent);
        if (b.shape === "CIRCLE")
          doc
            .circle(
              (b.x + b.w / 2) * w,
              (b.y + b.h / 2) * h,
              Math.min(b.w * w, b.h * h) / 2,
            )
            .stroke()
            .restore();
        else
          doc
            .rect(b.x * w, b.y * h, b.w * w, b.h * h)
            .stroke()
            .lineWidth(Math.max(1, w * 0.0015))
            .strokeColor("#ffffff")
            .rect(
              (b.x + 0.004) * w,
              (b.y + 0.004) * h,
              (b.w - 0.008) * w,
              (b.h - 0.008) * h,
            )
            .stroke()
            .restore();
      }
      draw("awardTitle", student.awardTitle, true);
      draw("fullName", student.fullName, true);
      draw("mssv", student.mssv);
      draw(
        "className",
        config.fields.mssv
          ? `Lớp: ${student.className}`
          : [
              student.mssv ? `MSSV: ${student.mssv}` : "",
              student.className ? `Lớp: ${student.className}` : "",
            ]
              .filter(Boolean)
              .join(" · "),
      );
      draw("faculty", student.faculty);
      draw("achievementContent", student.achievementContent);
      draw("academicYear", academicYearLabel(student.academicYear ?? ""));
      const sig = config.signature;
      if (sig.enabled && sig.box) {
        const b = sig.box;
        const signatureText = [sig.label, sig.signerName, sig.signerTitle]
          .filter(Boolean)
          .join("\n");
        const fitted = fitText(
          regularFont,
          signatureText,
          {
            ...b,
            fontSize: b.h * 20,
            align: "center",
            color: config.colors.text,
            maxLines: 3,
          },
          w,
          h,
        );
        doc
          .font("OpenSans")
          .fontSize(fitted.fontSize)
          .fillColor(config.colors.text)
          .text(fitted.lines.join("\n"), b.x * w, b.y * h, {
            width: b.w * w,
            height: b.h * h,
            align: "center",
            ellipsis: true,
            lineBreak: false,
          });
      }
      doc.image(logoPath, w * 0.065, h * 0.065, { fit: [w * 0.075, h * 0.05] });
    }
    doc.end();
    return done;
  }
}
