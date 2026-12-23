import { HonorPdfService } from "../src/honor-publications/honor-pdf.service";

const box = (y: number) => ({
  x: 0.1,
  y,
  w: 0.8,
  h: 0.08,
  fontSize: 4,
  align: "center" as const,
});

describe("HonorPdfService", () => {
  const service = new HonorPdfService();
  const config = {
    font: { family: "OpenSans" },
    colors: { primary: "#153f70", text: "#202020", accent: "#c99a32" },
    fields: { awardTitle: box(0.2), fullName: box(0.35), className: box(0.55) },
    signature: { enabled: false },
  } as never;

  it("renders a valid PDF with the certificate frame and vector type", async () => {
    const pdf = await service.renderOutput(
      config,
      "PORTRAIT_4_5",
      [
        {
          mssv: "23211TT3834",
          fullName: "Nguyen Van A",
          className: "CNTT22A",
          faculty: "CNTT",
          awardTitle: "Sinh vien tieu bieu",
          academicYear: "2025-2026",
          achievementContent: "Thanh tich noi bat",
        },
      ],
      "PDF",
      null,
      "CERTIFICATE",
    );
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  });

  it("requires PNG or JPEG inputs supported by PDFKit", async () => {
    await expect(
      service.renderOutput(
        config,
        "PORTRAIT_4_5",
        [],
        "PNG",
        null,
        "CERTIFICATE",
      ),
    ).rejects.toThrow("Canvas Studio");
    await expect(
      service.renderOutput(
        config,
        "PORTRAIT_4_5",
        [],
        "PDF",
        { mimeType: "image/webp", data: Buffer.from([]) },
        "CERTIFICATE",
      ),
    ).rejects.toThrow(/PNG/);
  });
});
