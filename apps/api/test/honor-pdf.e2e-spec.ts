import { HonorPdfService, HonorRenderStudent } from '../src/admin/honor-publications/honor-pdf.service';
import { HonorTemplateConfig } from '../src/honor-templates/honor-template.entity';

const field = (y: number) => ({ x: 0.1, y, w: 0.8, h: 0.1, fontSize: 5, align: 'center' as const, color: '#111111' });
const config: HonorTemplateConfig = {
  font: { family: 'OpenSans' }, colors: { primary: '#123456', text: '#111111', accent: '#ffaa00' },
  fields: { awardTitle: field(0.2), fullName: field(0.35), className: field(0.48), faculty: field(0.58), achievementContent: field(0.68) },
  signature: { enabled: false },
};
const student: HonorRenderStudent = { mssv: '12345', fullName: 'Nguyen Van A', className: 'CNTT22A', faculty: 'CNTT', awardTitle: 'Sinh viên 5 tốt', achievementContent: 'Thành tích nổi bật' };

describe('Honor product rendering', () => {
  const service = new HonorPdfService();
  it('exports valid high-resolution PNG and JPEG products', async () => {
    const png = await service.renderOutput(config, 'PORTRAIT_4_5', [student], 'PNG');
    const jpg = await service.renderOutput(config, 'PORTRAIT_4_5', [student], 'JPG');
    expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    expect(jpg.subarray(0, 3)).toEqual(Buffer.from([255, 216, 255]));
  });
});
