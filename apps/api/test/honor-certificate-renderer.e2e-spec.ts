import sharp from 'sharp';
import { HonorTemplate, HonorTemplateConfig } from '../src/honor-templates/honor-template.entity';
import { HonorCertificateRenderer } from '../src/honors/honor-certificate-renderer';

const field = (y: number, bold = false) => ({
  x: 0.1,
  y,
  w: 0.8,
  h: 0.08,
  fontSize: 5,
  align: 'center' as const,
  color: '#183A63',
  bold,
  maxLines: 2,
});

const config: HonorTemplateConfig = {
  font: { family: 'OpenSans' },
  colors: { primary: '#0B3D91', text: '#183A63', accent: '#C9A227' },
  fields: {
    fullName: field(0.3, true),
    className: field(0.42),
    faculty: field(0.5),
    awardTitle: field(0.2, true),
    achievementContent: { ...field(0.6), h: 0.16, maxLines: 3 },
    studentPhoto: { x: 0.42, y: 0.7, w: 0.16, h: 0.16, shape: 'CIRCLE' },
  },
  signature: {
    enabled: true,
    label: 'ĐẠI DIỆN NHÀ TRƯỜNG',
    signerName: 'Nguyễn Văn A',
    signerTitle: 'Hiệu trưởng',
    box: { x: 0.65, y: 0.78, w: 0.25, h: 0.12 },
  },
};

const template: HonorTemplate = {
  id: '39a6f450-8eac-49cd-abfd-b8ba457a0627',
  name: 'A4 certificate test',
  type: 'CERTIFICATE',
  layout: 'A4_PRINT',
  status: 'ACTIVE',
  backgroundFileId: null,
  config,
  createdBy: 'test-admin',
  updatedBy: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  deletedAt: null,
};

describe('honor certificate renderer', () => {
  const renderer = new HonorCertificateRenderer();

  it('renders Vietnamese text, a circular portrait and the supported file formats', async () => {
    const portrait = await sharp({
      create: { width: 40, height: 50, channels: 3, background: '#b05040' },
    }).png().toBuffer();
    const page = await renderer.render({
      template,
      portrait,
      values: {
        fullName: 'Nguyễn Thị Đoàn',
        className: 'CNTT-K45',
        faculty: 'Khoa Công nghệ thông tin',
        awardTitle: 'Sinh viên tiêu biểu',
        achievementContent: 'Thành tích học tập và hoạt động tình nguyện nổi bật.',
      },
    });
    const metadata = await sharp(page.png).metadata();
    const jpeg = await renderer.toJpeg(page);
    const pdf = await renderer.toPdf(page);

    expect(metadata).toMatchObject({ width: 1240, height: 1754, format: 'png' });
    expect(jpeg.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
    expect(pdf.toString('ascii', 0, 5)).toBe('%PDF-');
  });

  it('rejects malformed active template coordinates instead of issuing a broken certificate', async () => {
    const malformed = {
      ...template,
      config: {
        ...config,
        fields: { ...config.fields, fullName: { ...config.fields.fullName, x: -0.5 } },
      },
    };

    await expect(renderer.render({ template: malformed, values: { fullName: 'Test' } }))
      .rejects.toThrow('invalid layout configuration');
  });
});
