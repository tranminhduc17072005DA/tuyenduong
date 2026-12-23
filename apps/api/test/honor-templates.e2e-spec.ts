// Test mau thiet ke vinh danh dung chung (CN 4.1): CRUD, phan quyen, validate, anh nen <= 500KB, audit
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { as, createTestApp, login, makeUser, resetDb, Session } from './helpers';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const url = '/api/admin/honor-templates';

const text = (o: object = {}) => ({ x: 0.1, y: 0.4, w: 0.8, h: 0.08, fontSize: 5, align: 'center', color: '#1a1a1a', ...o });
const config = (o: Record<string, unknown> = {}) => ({
  font: { family: 'OpenSans' },
  colors: { primary: '#0b3d91', text: '#1a1a1a', accent: '#c9a227' },
  fields: {
    fullName: text(), className: text({ y: 0.5 }), faculty: text({ y: 0.58 }), awardTitle: text({ y: 0.3 }), achievementContent: text({ y: 0.66, h: 0.15 }),
    studentPhoto: { x: 0.35, y: 0.05, w: 0.3, h: 0.2, shape: 'CIRCLE' },
  },
  signature: { enabled: true, label: 'Hiệu trưởng', signerName: 'Nguyễn Văn B', signerTitle: 'Hiệu trưởng', box: { x: 0.6, y: 0.85, w: 0.3, h: 0.1 } },
  ...o,
});
const body = (o: Record<string, unknown> = {}) => ({ name: 'Giấy chứng nhận SV5T', type: 'CERTIFICATE', layout: 'A4_PRINT', config: config(), ...o });

describe('Mau thiet ke vinh danh dung chung', () => {
  let app: INestApplication;
  let ds: DataSource;
  let admin: Session;
  let mgr: Session;

  beforeAll(async () => {
    app = await createTestApp();
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(async () => {
    ds = await resetDb(app);
    await makeUser(ds, { email: 'admin@tdc.edu.vn', role: 'SCHOOL_ADMIN' });
    await makeUser(ds, { email: 'cntt@tdc.edu.vn' });
    admin = await login(app, 'admin@tdc.edu.vn');
    mgr = await login(app, 'cntt@tdc.edu.vn');
  });

  const create = async (o: Record<string, unknown> = {}) => (await as(app, admin).post(url).send(body(o)).expect(201)).body;
  const audit = (id: string) => ds.query('SELECT action FROM audit_logs WHERE entity_id = ? ORDER BY id', [id]).then((r: { action: string }[]) => r.map((x) => x.action));
  const upload = (s: Session, id: string, buf: Buffer, filename = 'nen.png', contentType = 'image/png') =>
    request(app.getHttpServer()).post(`${url}/${id}/background`).set('Authorization', `Bearer ${s.token}`).attach('file', buf, { filename, contentType });

  describe('tao / sua / xoa (QTV truong)', () => {
    it('tao mau: 201, mac dinh DRAFT, ghi audit', async () => {
      const t = await create();
      expect(t).toMatchObject({ name: 'Giấy chứng nhận SV5T', type: 'CERTIFICATE', layout: 'A4_PRINT', status: 'DRAFT', hasBackground: false });
      expect(await audit(t.id)).toEqual(['HONOR_TEMPLATE_CREATE']);
    });

    it('dung toa do chu ky tieu chuan khi box cu thieu chieu cao', async () => {
      const defaultBox = await as(app, admin).post(url).send(body({
        name: 'Mẫu chữ ký tọa độ mặc định',
        config: config({ signature: { enabled: false, box: { x: 0.25, y: 0.89, w: 0.5, h: 0.07 } } }),
      })).expect(201);
      expect(defaultBox.body.config.signature.box.h).toBe(0.07);
      const response = await as(app, admin).post(url).send(body({
        name: 'Mẫu chữ ký thiếu tọa độ',
        config: config({ signature: { enabled: false, box: { x: 0.25, y: 0.89, w: 0.5, h: null } } }),
      })).expect(201);
      expect(response.body.config.signature.box).toMatchObject({ x: 0.25, y: 0.89, w: 0.5, h: 0.07 });
    });

    it('tu dong them khung chu ky khi client khong gui box', async () => {
      const response = await as(app, admin).post(url).send(body({
        name: 'Mau khong gui khung chu ky',
        config: config({ signature: { enabled: false } }),
      })).expect(201);
      expect(response.body.config.signature.box).toMatchObject({ x: 0.25, y: 0.89, w: 0.5, h: 0.07 });
    });

    it('sua ten, trang thai, cau hinh: 200 va ghi audit; trung ten 409', async () => {
      const t = await create();
      await create({ name: 'Banner 16:9', type: 'BANNER', layout: 'LANDSCAPE_16_9' });
      const res = await as(app, admin).patch(`${url}/${t.id}`).send({ name: 'GCN SV5T 2026', status: 'ACTIVE', config: config({ colors: { primary: '#112233', text: '#000000', accent: '#ffcc00' } }) }).expect(200);
      expect(res.body).toMatchObject({ name: 'GCN SV5T 2026', status: 'ACTIVE' });
      expect(res.body.config.colors.primary).toBe('#112233');
      expect(await audit(t.id)).toEqual(['HONOR_TEMPLATE_CREATE', 'HONOR_TEMPLATE_UPDATE']);
      const dup = await as(app, admin).patch(`${url}/${t.id}`).send({ name: 'Banner 16:9' }).expect(409);
      expect(dup.body.code).toBe('TEMPLATE_NAME_TAKEN');
    });

    it('xoa mem: bat buoc ly do; sau khi xoa GET 404 va ten duoc dung lai', async () => {
      const t = await create();
      await as(app, admin).del(`${url}/${t.id}`).send({}).expect(400);
      await as(app, admin).del(`${url}/${t.id}`).send({ reason: 'Mẫu cũ không dùng nữa' }).expect(204);
      await as(app, admin).get(`${url}/${t.id}`).expect(404);
      expect(await audit(t.id)).toEqual(['HONOR_TEMPLATE_CREATE', 'HONOR_TEMPLATE_DELETE']);
      await create(); // cung ten
    });
  });

  describe('phan quyen', () => {
    it('TU CHOI: chua dang nhap 401; quan ly khoa tao / sua / xoa / doi anh nen 403', async () => {
      const t = await create();
      await request(app.getHttpServer()).get(url).expect(401);
      await as(app, mgr).post(url).send(body()).expect(403);
      await as(app, mgr).patch(`${url}/${t.id}`).send({ name: 'Doi ten' }).expect(403);
      await as(app, mgr).del(`${url}/${t.id}`).send({ reason: 'khong duoc phep' }).expect(403);
      await upload(mgr, t.id, PNG).expect(403);
      await as(app, mgr).del(`${url}/${t.id}/background`).expect(403);
    });

    it('quan ly khoa chi thay mau ACTIVE; mau nhap tra 404', async () => {
      const draft = await create();
      const active = await create({ name: 'Mẫu đang dùng', status: 'ACTIVE' });
      const list = await as(app, mgr).get(url).expect(200);
      expect(list.body.items.map((x: { id: string }) => x.id)).toEqual([active.id]);
      await as(app, mgr).get(`${url}/${draft.id}`).expect(404);
      await as(app, mgr).get(`${url}/${active.id}`).expect(200);
      // QTV truong thay ca hai; loc theo trang thai
      expect((await as(app, admin).get(url).expect(200)).body.total).toBe(2);
      expect((await as(app, admin).get(`${url}?status=DRAFT`).expect(200)).body.items.map((x: { id: string }) => x.id)).toEqual([draft.id]);
    });
  });

  describe('kiem tra du lieu', () => {
    const bad = async (o: Record<string, unknown>, status = 400) => (await as(app, admin).post(url).send(body(o)).expect(status)).body;

    it('TU CHOI: loai / bo cuc / ten sai; truong la; thieu cau hinh', async () => {
      await bad({ type: 'DIPLOMA' });
      await bad({ layout: 'TALL' });
      await bad({ name: 'ab' });
      await bad({ extra: 1 });
      await bad({ config: undefined });
      await bad({ config: config({ fields: { fullName: text() } }) });
    });

    it('TU CHOI: toa do ngoai 0..1, mau sai, font la, co chu qua lon', async () => {
      await bad({ config: config({ fields: { ...config().fields, fullName: text({ x: 1.2 }) } }) });
      await bad({ config: config({ fields: { ...config().fields, fullName: text({ color: 'red' }) } }) });
      await bad({ config: config({ fields: { ...config().fields, fullName: text({ fontSize: 50 }) } }) });
      await bad({ config: config({ font: { family: 'Comic Sans' } }) });
      await bad({ config: config({ colors: { primary: '#xyz', text: '#000000', accent: '#ffffff' } }) });
    });

    it('TU CHOI: khung vuot ra ngoai trang (x + w > 1) -> BOX_OUT_OF_PAGE', async () => {
      const b = await bad({ config: config({ fields: { ...config().fields, fullName: text({ x: 0.5, w: 0.8 }) } }) });
      expect(b.code).toBe('BOX_OUT_OF_PAGE');
    });

    it('id sai dang 400; id la 404', async () => {
      await as(app, admin).get(`${url}/abc`).expect(400);
      await as(app, admin).get(`${url}/3f0c1b6e-8a4d-4c9e-9b1a-2d7e5f6a7b8c`).expect(404);
    });
  });

  describe('anh nen (<= 500KB)', () => {
    it('tai PNG hop le: gan vao mau, doc lai dung loai; ghi audit', async () => {
      const t = await create();
      const res = await upload(admin, t.id, PNG).expect(201);
      expect(res.body).toMatchObject({ hasBackground: true, background: { mimeType: 'image/png', sizeBytes: PNG.length } });
      const img = await as(app, admin).get(`${url}/${t.id}/background`).expect(200);
      expect(img.headers['content-type']).toContain('image/png');
      expect(img.headers['x-content-type-options']).toBe('nosniff');
      expect(Buffer.compare(img.body, PNG)).toBe(0);
      expect(await audit(t.id)).toEqual(['HONOR_TEMPLATE_CREATE', 'HONOR_TEMPLATE_BACKGROUND_SET']);
    });

    it('thay anh nen: tep cu bi xoa, chi con 1 tep; go anh nen: tep bi xoa', async () => {
      const t = await create();
      await upload(admin, t.id, PNG).expect(201);
      await upload(admin, t.id, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]), 'nen.jpg', 'image/jpeg').expect(201);
      const count = async () => Number((await ds.query('SELECT COUNT(*) AS c FROM honor_files'))[0].c);
      expect(await count()).toBe(1);
      await as(app, admin).del(`${url}/${t.id}/background`).expect(204);
      expect(await count()).toBe(0);
      await as(app, admin).get(`${url}/${t.id}/background`).expect(404);
    });

    it('TU CHOI: > 500KB 413; khong phai anh (gia mimetype) 400; SVG 400; thieu tep 400', async () => {
      const t = await create();
      const big = Buffer.concat([PNG, Buffer.alloc(500 * 1024)]);
      await upload(admin, t.id, big).expect(413);
      await upload(admin, t.id, Buffer.from('<html>khong phai anh</html>')).expect(400);
      await upload(admin, t.id, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'nen.svg', 'image/svg+xml').expect(400);
      await request(app.getHttpServer()).post(`${url}/${t.id}/background`).set('Authorization', `Bearer ${admin.token}`).expect(400);
      expect(Number((await ds.query('SELECT COUNT(*) AS c FROM honor_files'))[0].c)).toBe(0);
    });

    it('quan ly khoa khong lay duoc anh nen cua mau nhap (404)', async () => {
      const t = await create();
      await upload(admin, t.id, PNG).expect(201);
      await as(app, mgr).get(`${url}/${t.id}/background`).expect(404);
      await as(app, admin).patch(`${url}/${t.id}`).send({ status: 'ACTIVE' }).expect(200);
      await as(app, mgr).get(`${url}/${t.id}/background`).expect(200);
    });
  });
});
