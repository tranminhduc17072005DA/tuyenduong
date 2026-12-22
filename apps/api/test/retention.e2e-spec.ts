// Luu tru du lieu:
// 1. Sau data_retention_months thang xoa lat/lng/IP/trinh duyet cua luot diem danh, giu phan con lai.
// 2. Sau honor_evidence_retention_months thang (mac dinh 24 thang = 2 nam) tu dong xoa anh minh chung tuyen duong qua han.
import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { as, createTestApp } from './helpers';
import { at, checkinAs, openEvent, setupWorld, World } from './public-helpers';
import { monthsAgo, RetentionService } from '../src/retention/retention.service';

const VALID_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

describe('Luu tru du lieu vi tri', () => {
  let app: INestApplication;
  let w: World;
  let ds: DataSource;
  let svc: RetentionService;

  beforeAll(async () => {
    app = await createTestApp();
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(async () => {
    w = await setupWorld(app);
    ds = w.ds;
    svc = app.get(RetentionService);
  });

  const setRetention = (n: unknown) => as(app, w.admin).patch('/api/admin/settings').send({ data_retention_months: n });
  const location = async (id: string) =>
    (await ds.query('SELECT lat, lng, distance_m, ip, user_agent, mssv, full_name, checkin_at FROM attendances WHERE id = ?', [id]))[0];
  const fill = (id: string, whenSql: string) =>
    ds.query(`UPDATE attendances SET lat = 10.850000, lng = 106.770000, distance_m = 12, ip = '203.0.113.7', user_agent = 'UA-test', checkin_at = ${whenSql} WHERE id = ?`, [id]);

  it('monthsAgo: lui dung thang, kep cuoi thang (31/8 lui 6 thang -> 28/2)', () => {
    expect(monthsAgo(new Date('2026-11-01T00:00:00Z'), 6).toISOString()).toBe('2026-05-01T00:00:00.000Z');
    expect(monthsAgo(new Date('2026-08-31T00:00:00Z'), 6).toISOString()).toBe('2026-02-28T00:00:00.000Z');
    expect(monthsAgo(new Date('2026-01-15T00:00:00Z'), 13).toISOString()).toBe('2024-12-15T00:00:00.000Z');
  });

  it('chi xoa du lieu vi tri / mang cua luot qua han; giu MSSV, ten, thoi gian va luot moi', async () => {
    const ev = await openEvent(w);
    const old = (await checkinAs(w, ev.token)).attendance;
    const fresh = (await checkinAs(w, ev.token)).attendance;
    await fill(old.id, 'DATE_SUB(NOW(3), INTERVAL 7 MONTH)');
    await fill(fresh.id, 'DATE_SUB(NOW(3), INTERVAL 5 MONTH)');
    const before = await location(old.id);

    expect(await svc.run()).toBe(1); // mac dinh 6 thang
    const after = await location(old.id);
    expect(after).toMatchObject({ lat: null, lng: null, distance_m: null, ip: null, user_agent: null });
    expect({ mssv: after.mssv, name: after.full_name, at: after.checkin_at }).toEqual({ mssv: before.mssv, name: before.full_name, at: before.checkin_at });
    expect(await location(fresh.id)).toMatchObject({ distance_m: 12, ip: '203.0.113.7', user_agent: 'UA-test' });
    expect(Number((await location(fresh.id)).lat)).toBeCloseTo(10.85, 5);
    expect(await svc.run()).toBe(0); // chay lai khong con gi de xoa
  });

  it('theo cau hinh: 12 thang thi luot 7 thang tuoi con nguyen; ha xuong 1 thang thi ca luot 7 va 5 thang bi xoa', async () => {
    const ev = await openEvent(w);
    const seven = (await checkinAs(w, ev.token)).attendance;
    const five = (await checkinAs(w, ev.token)).attendance;
    await fill(seven.id, 'DATE_SUB(NOW(3), INTERVAL 7 MONTH)');
    await fill(five.id, 'DATE_SUB(NOW(3), INTERVAL 5 MONTH)');
    await setRetention(12).expect(200);
    expect(await svc.run()).toBe(0);
    expect((await location(seven.id)).ip).toBe('203.0.113.7');
    await setRetention(1).expect(200);
    expect(await svc.run()).toBe(2);
    expect((await location(five.id)).ip).toBeNull();
    expect((await location(seven.id)).ip).toBeNull();
  });

  it('cau hinh hong (0) thi khong xoa gi', async () => {
    const ev = await openEvent(w);
    const a = (await checkinAs(w, ev.token)).attendance;
    await fill(a.id, 'DATE_SUB(NOW(3), INTERVAL 30 MONTH)');
    // API chan gia tri 0 (toi thieu 1), nen ghi thang vao DB va xoa cache cau hinh de mo phong du lieu hong
    await ds.query("UPDATE system_settings SET value_json = '0' WHERE `key` = 'data_retention_months'");
    (svc as unknown as { settings: { cache: Map<string, unknown> } }).settings.cache.clear();
    expect(await svc.run()).toBe(0);
    expect((await location(a.id)).ip).toBe('203.0.113.7');
  });

  it('cau hinh data_retention_months: API tu choi 0, so am, chu', async () => {
    for (const bad of [0, -3, 'sau', 61, 2.5]) await setRetention(bad).expect(400);
    await as(app, w.cntt).patch('/api/admin/settings').send({ data_retention_months: 3 }).expect(403);
  });

  describe('Tu dong xoa anh minh chung tuyen duong sau 2 nam (24 thang)', () => {
    const setEvidenceRetention = (n: unknown) =>
      as(app, w.admin).patch('/api/admin/settings').send({ honor_evidence_retention_months: n });

    async function createSampleEvidence() {
      const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);
      const yearId = (
        await as(app, w.admin)
          .post('/api/admin/academic-years')
          .send({ name: '2024-2025', startDate: ymd(Date.now() - 800 * 86_400_000), endDate: ymd(Date.now() + 100 * 86_400_000) })
          .expect(201)
      ).body.id as string;
      const title = (
        await as(app, w.admin)
          .post('/api/admin/honors')
          .send({
            academicYearId: yearId,
            code: 'SV5T_RET',
            name: 'Sinh viên 5 tốt',
            submissionOpenAt: at(-10 * 86_400_000),
            submissionCloseAt: at(10 * 86_400_000),
            criteria: [{ name: 'Học tập tốt', isRequired: true, isHard: true, maxFiles: 5, sortOrder: 1 }],
          })
          .expect(201)
      ).body;
      const critId = title.criteria[0].id as string;
      const applyRes = await request(app.getHttpServer())
        .post('/api/public/honors/applications')
        .send({
          titleId: title.id,
          mssv: '24211TM2001',
          fullName: 'Sinh viên Lưu trữ',
          facultyUnitId: w.faculty,
          criteria: [{ criterionId: critId, content: 'GPA 3.6', achievedPeriod: 'HK1', confirmingUnit: 'Phòng ĐT' }],
        })
        .expect(201);
      const appId = applyRes.body.application.id as string;
      const code = applyRes.body.accessCode as string;

      const oldEv = (
        await request(app.getHttpServer())
          .post(`/api/public/honors/applications/${appId}/criteria/${critId}/evidence`)
          .field('mssv', '24211TM2001')
          .field('accessCode', code)
          .attach('file', VALID_PNG, 'old-evidence.png')
          .expect(201)
      ).body;

      const freshEv = (
        await request(app.getHttpServer())
          .post(`/api/public/honors/applications/${appId}/criteria/${critId}/evidence`)
          .field('mssv', '24211TM2001')
          .field('accessCode', code)
          .attach('file', VALID_PNG, 'fresh-evidence.png')
          .expect(201)
      ).body;

      const oldEvRow = (await ds.query('SELECT file_id FROM honor_evidences WHERE id = ?', [oldEv.id]))[0];
      const freshEvRow = (await ds.query('SELECT file_id FROM honor_evidences WHERE id = ?', [freshEv.id]))[0];

      // Tao them 1 anh chan dung sinh vien qua 25 thang de dam bao khong bi xoa nham
      const portraitFileId = randomUUID();
      await ds.query(
        `INSERT INTO honor_submission_files (id, logical_path, mime_type, size_bytes, sha256, data, created_at)
         VALUES (?, '24211TM2001/portrait.png', 'image/png', ?, REPEAT('a', 64), ?, DATE_SUB(UTC_TIMESTAMP(6), INTERVAL 25 MONTH))`,
        [portraitFileId, VALID_PNG.length, VALID_PNG],
      );
      await ds.query('UPDATE honor_profiles SET portrait_file_id = ? WHERE mssv = ?', [portraitFileId, '24211TM2001']);

      await ds.query('UPDATE honor_submission_files SET created_at = DATE_SUB(UTC_TIMESTAMP(6), INTERVAL 25 MONTH) WHERE id = ?', [oldEvRow.file_id]);
      await ds.query('UPDATE honor_submission_files SET created_at = DATE_SUB(UTC_TIMESTAMP(6), INTERVAL 23 MONTH) WHERE id = ?', [freshEvRow.file_id]);

      return { appId, oldEvId: oldEv.id as string, oldFileId: oldEvRow.file_id as string, freshEvId: freshEv.id as string, freshFileId: freshEvRow.file_id as string, portraitFileId };
    }

    it('chi xoa anh minh chung qua 24 thang (2 nam); giu anh con han, anh chan dung va ho so; ghi log he thong', async () => {
      const s = await createSampleEvidence();

      expect(await svc.purgeExpiredHonorEvidences()).toBe(1);
      // Chay lai khong con gi de xoa
      expect(await svc.purgeExpiredHonorEvidences()).toBe(0);

      // Anh qua 2 nam da bi xoa khoi honor_evidences va honor_submission_files
      expect(await ds.query('SELECT id FROM honor_evidences WHERE id = ?', [s.oldEvId])).toHaveLength(0);
      expect(await ds.query('SELECT id FROM honor_submission_files WHERE id = ?', [s.oldFileId])).toHaveLength(0);

      // Anh 23 thang, anh chan dung 25 thang va ho so tuyen duong van con nguyen
      expect(await ds.query('SELECT id FROM honor_evidences WHERE id = ?', [s.freshEvId])).toHaveLength(1);
      expect(await ds.query('SELECT id FROM honor_submission_files WHERE id = ?', [s.freshFileId])).toHaveLength(1);
      expect(await ds.query('SELECT id FROM honor_submission_files WHERE id = ?', [s.portraitFileId])).toHaveLength(1);
      expect(await ds.query('SELECT id FROM honor_applications WHERE id = ?', [s.appId])).toHaveLength(1);

      // Chi tiet ho so van mo binh thuong va co log he thong tu dong xoa
      const detail = await as(app, w.admin).get(`/api/admin/honors/applications/${s.appId}`).expect(200);
      expect(detail.body.criteria[0].entry.evidences).toHaveLength(1);
      expect(detail.body.criteria[0].entry.evidences[0].id).toBe(s.freshEvId);
      expect(detail.body.logs.some((l: any) => l.actorType === 'SYSTEM' && l.comment?.includes('Tự động xóa ảnh minh chứng quá hạn 24 tháng'))).toBe(true);

      const audits = await ds.query("SELECT action, after_json FROM audit_logs WHERE action = 'HONOR_EVIDENCE_RETENTION_PURGE'");
      expect(audits).toHaveLength(1);
    });

    it('svc.run() cung thuc thi don anh minh chung qua han va ton trong cau hinh honor_evidence_retention_months', async () => {
      const s = await createSampleEvidence();
      await setEvidenceRetention(30).expect(200);
      await svc.run();
      expect(await ds.query('SELECT id FROM honor_evidences WHERE id = ?', [s.oldEvId])).toHaveLength(1);

      await setEvidenceRetention(12).expect(200);
      await svc.run();
      expect(await ds.query('SELECT id FROM honor_evidences WHERE id = ?', [s.oldEvId])).toHaveLength(0);
      expect(await ds.query('SELECT id FROM honor_evidences WHERE id = ?', [s.freshEvId])).toHaveLength(0);
    });

    it('cau hinh hong (0) khong xoa gi; API tu choi gia tri ngoai 1-60 va chan FACULTY_MANAGER', async () => {
      const s = await createSampleEvidence();
      await ds.query("UPDATE system_settings SET value_json = '0' WHERE `key` = 'honor_evidence_retention_months'");
      (svc as unknown as { settings: { cache: Map<string, unknown> } }).settings.cache.clear();
      expect(await svc.purgeExpiredHonorEvidences()).toBe(0);
      expect(await ds.query('SELECT id FROM honor_evidences WHERE id = ?', [s.oldEvId])).toHaveLength(1);

      for (const bad of [0, -1, 'hai-nam', 61, 24.5]) await setEvidenceRetention(bad).expect(400);
      await as(app, w.cntt).patch('/api/admin/settings').send({ honor_evidence_retention_months: 24 }).expect(403);
    });
  });
});
