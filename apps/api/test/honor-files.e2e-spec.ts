import sharp from 'sharp';
import { HonorFilesService } from '../src/honors/honor-files.service';
import { MAX_EVIDENCE_PIXELS } from '../src/honors/honors.constants';

describe('Honor evidence image validation', () => {
  const service = new HonorFilesService();
  let png: Buffer;
  let jpeg: Buffer;
  let webp: Buffer;
  let oversizedPixels: Buffer;

  beforeAll(async () => {
    const image = { create: { width: 2, height: 2, channels: 3 as const, background: '#3178c6' } };
    png = await sharp(image).png().toBuffer();
    jpeg = await sharp(image).jpeg().toBuffer();
    webp = await sharp(image).webp().toBuffer();
    oversizedPixels = await sharp({
      create: {
        width: Math.ceil(Math.sqrt(MAX_EVIDENCE_PIXELS + 1)),
        height: Math.ceil(Math.sqrt(MAX_EVIDENCE_PIXELS + 1)),
        channels: 3,
        background: '#ffffff',
      },
    }).png().toBuffer();
  });

  it('decodes supported PNG, JPEG, and WebP files completely', async () => {
    await expect(service.validateImage(png, 'image/png', 'proof.png')).resolves.toEqual({
      mime: 'image/png',
      ext: 'png',
    });
    await expect(service.validateImage(jpeg, 'image/jpeg', 'proof.jpeg')).resolves.toEqual({
      mime: 'image/jpeg',
      ext: 'jpg',
    });
    await expect(service.validateImage(webp, 'image/webp', 'proof.webp')).resolves.toEqual({
      mime: 'image/webp',
      ext: 'webp',
    });
  });

  it('rejects fake, truncated, and mismatched image files', async () => {
    await expect(service.validateImage(Buffer.from('not an image'), 'image/png', 'fake.png'))
      .rejects.toThrow('Tệp không phải ảnh');
    await expect(service.validateImage(png.subarray(0, png.length - 8), 'image/png', 'truncated.png'))
      .rejects.toThrow();
    await expect(service.validateImage(png, 'image/jpeg', 'proof.png'))
      .rejects.toThrow('Loại nội dung và phần mở rộng');
    await expect(service.validateImage(png, 'image/png', 'proof.jpg'))
      .rejects.toThrow('Loại nội dung và phần mở rộng');
  });

  it('rejects images exceeding the pixel limit before full decoding', async () => {
    expect(oversizedPixels.length).toBeLessThan(500 * 1024);
    await expect(service.validateImage(oversizedPixels, 'image/png', 'large.png'))
      .rejects.toThrow('12 megapixel');
  });
});
