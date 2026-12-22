// E2E test tron luong Vinh danh - Tuyen duong tren 10 bang M1 honor_* (CN 2.1, 2.2, 2.3 & Public Portal)
import { INestApplication } from '@nestjs/common';
import sharp from 'sharp';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { as, createTestApp, login, makeUser, Session } from './helpers';
import { at, setupWorld, World } from './public-helpers';

const DAY = 86_400_000;
const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);
// Anh PNG 1x1 hop le (~67 bytes)
const VALID_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
const TOO_BIG_PNG = Buffer.concat([VALID_PNG, Buffer.alloc(512 * 1024)]);
let VALID_JPEG: Buffer;

describe('Tuyen duong & Cong sinh vien Public - Schema M1 (CN 2.2, 2.3)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let w: World;
  let admin: Session;
  let cntt: Session;
  let kt: Session;
  let yearId: string;

  beforeAll(async () => {
    app = await createTestApp();
    VALID_JPEG = await sharp({
      create: { width: 2, height: 2, channels: 3, background: '#3178c6' },
    }).jpeg().toBuffer();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    w = await setupWorld(app);
    ds = w.ds;
    admin = w.admin;
    cntt = w.cntt;
    await makeUser(ds, { email: 'kt@tdc.edu.vn', unit: 'KT' });
    kt = await login(app, 'kt@tdc.edu.vn');
    yearId = (
      await as(app, admin)
        .post('/api/admin/academic-years')
        .send({ name: '2026-2027', startDate: ymd(Date.now() - 30 * DAY), endDate: ymd(Date.now() + 300 * DAY) })
        .expect(201)
    ).body.id;
  });

  async function createTitle(code = 'SV5T', o: Record<string, unknown> = {}) {
    return (
      await as(app, admin)
        .post('/api/admin/honors')
        .send({
          academicYearId: yearId,
          code,
          name: `Danh hiệu ${code}`,
          description: 'Xét tuyên dương cấp trường',
          submissionOpenAt: at(-DAY),
          submissionCloseAt: at(10 * DAY),
          criteria: [
            { name: 'Học tập tốt', description: 'GPA >= 3.2', isRequired: true, isHard: true, maxFiles: 5, sortOrder: 1 },
            { name: 'Tình nguyện tốt', description: 'Tham gia tình nguyện', isRequired: false, isHard: false, maxFiles: 5, sortOrder: 2 },
          ],
          ...o,
        })
        .expect(201)
    ).body;
  }

  it('tron luong nop -> luu DB BLOB <= 500KB -> tra cuu -> bo sung -> cham 3 trang thai -> cap lai ma -> khoa so', async () => {
    const h1 = await createTitle('SV5T');
    const h2 = await createTitle('TNTT');
    const c1 = h1.criteria[0].id as string;
    const c2 = h1.criteria[1].id as string;

    // 1. Public xem danh sach danh hieu dang mo
    const openRes = await request(app.getHttpServer()).get('/api/public/honors').expect(200);
    expect(openRes.headers['cache-control']).toBe('no-store');
    expect(openRes.body).toHaveLength(2);

    // 2. SV nop ho so danh hieu 1 va nhan AccessCode 8 ky tu 1 lan (chi luu HMAC trong honor_applications.access_code_hash)
    const mssv = '24211TM1001';
    const apply1 = await request(app.getHttpServer())
      .post('/api/public/honors/applications')
      .send({
        titleId: h1.id,
        mssv,
        fullName: 'Nguyễn Hồ Tuấn Tài',
        className: 'CD24TT1',
        facultyUnitId: w.faculty,
        criteria: [
          {
            criterionId: c1,
            content: 'GPA 3.75/4.0 học kỳ 1',
            achievedPeriod: 'Học kỳ 1 2026-2027',
            confirmingUnit: 'Phòng Đào tạo',
            note: 'Bảng điểm học kỳ',
          },
        ],
      })
      .expect(201);

    expect(apply1.headers['cache-control']).toBe('no-store');
    const code1 = apply1.body.accessCode as string;
    expect(code1).toMatch(/^[A-Z0-9]{8}$/);
    const app1Id = apply1.body.application.id as string;

    // DB chi luu HMAC-SHA256 tren honor_applications, khong luu ma goc
    const dbRows = await ds.query('SELECT access_code_hash FROM honor_applications WHERE id = ?', [app1Id]);
    expect(dbRows).toHaveLength(1);
    expect(dbRows[0].access_code_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(dbRows[0].access_code_hash).not.toBe(code1);

    // Kiem tra honor_profiles da duoc tao theo MSSV
    const profRows = await ds.query('SELECT mssv, class_name FROM honor_profiles WHERE mssv = ?', [mssv]);
    expect(profRows).toHaveLength(1);
    expect(profRows[0].class_name).toBe('CD24TT1');

    // 3. Upload anh minh chung vao bang tep rieng: gioi han multipart, giai ma anh va toi da 5 anh
    await request(app.getHttpServer())
      .post(`/api/public/honors/applications/${app1Id}/criteria/${c1}/evidence`)
      .field('mssv', mssv)
      .field('accessCode', code1)
      .attach('file', TOO_BIG_PNG, 'big.png')
      .expect(413)
      .then((res) => expect(res.body.code).toBe('PAYLOAD_TOO_LARGE'));

    await request(app.getHttpServer())
      .post(`/api/public/honors/applications/${app1Id}/criteria/${c1}/evidence`)
      .field('mssv', mssv)
      .field('accessCode', code1)
      .attach('file', Buffer.from('not-an-image'), 'fake.png')
      .expect(400);

    await request(app.getHttpServer())
      .post(`/api/public/honors/applications/${app1Id}/criteria/${c1}/evidence`)
      .field('mssv', mssv)
      .field('accessCode', code1)
      .field('unexpected', 'reject-me')
      .attach('file', VALID_PNG, 'unknown-field.png')
      .expect(400);

    await request(app.getHttpServer())
      .post(`/api/public/honors/applications/${app1Id}/criteria/${c1}/evidence`)
      .field('mssv', mssv)
      .field('accessCode', code1)
      .field('content', 'x'.repeat(9000))
      .attach('file', VALID_PNG, 'oversized-field.png')
      .expect(400)
      .then((res) => expect(res.body.code).toBe('INVALID_MULTIPART_REQUEST'));

    await request(app.getHttpServer())
      .post(`/api/public/honors/applications/${app1Id}/criteria/${c1}/evidence`)
      .field('mssv', mssv)
      .field('accessCode', code1)
      .attach('file', VALID_PNG.subarray(0, VALID_PNG.length - 8), 'truncated.png')
      .expect(400);

    await request(app.getHttpServer())
      .post(`/api/public/honors/applications/${app1Id}/criteria/${c1}/evidence`)
      .field('mssv', mssv)
      .field('accessCode', code1)
      .attach('file', VALID_PNG, 'mismatched.jpg')
      .expect(400);

    await request(app.getHttpServer())
      .post(`/api/public/honors/applications/${app1Id}/criteria/${c1}/evidence`)
      .field('mssv', mssv)
      .field('accessCode', code1)
      .attach('file', VALID_PNG, 'extra-one.png')
      .attach('file', VALID_PNG, 'extra-two.png')
      .expect(400);

    const up1 = await request(app.getHttpServer())
      .post(`/api/public/honors/applications/${app1Id}/criteria/${c1}/evidence`)
      .field('mssv', mssv)
      .field('accessCode', code1)
      .attach('file', VALID_PNG, 'bangdiem.png')
      .expect(201);
    const ev1Id = up1.body.id as string;
    expect(up1.body.logicalPath).toBeUndefined();

    await as(app, cntt)
      .post(`/api/admin/honors/applications/${app1Id}/criteria/${c1}/evidence`)
      .field('unexpected', 'reject-me')
      .attach('file', VALID_PNG, 'admin-extra-field.png')
      .expect(400);

    // Kiem tra logical_path theo MSSV/nam-hoc/danh-hieu/tc-order
    const [fileRow] = await ds.query(
      'SELECT f.logical_path FROM honor_evidences e JOIN honor_submission_files f ON f.id = e.file_id WHERE e.id = ?',
      [ev1Id],
    );
    expect(fileRow.logical_path).toContain(`${mssv}/2026-2027/SV5T/tc-1/`);

    // Toi da 5 anh / tieu chi
    let lastExtraId = '';
    for (let i = 0; i < 4; i++) {
      const evidence = i === 0 ? VALID_JPEG : VALID_PNG;
      const fileName = i === 0 ? 'extra-0.jpg' : `extra-${i}.png`;
      const ex = await request(app.getHttpServer())
        .post(`/api/public/honors/applications/${app1Id}/criteria/${c1}/evidence`)
        .field('mssv', mssv)
        .field('accessCode', code1)
        .attach('file', evidence, fileName)
        .expect(201);
      lastExtraId = ex.body.id as string;
    }
    await request(app.getHttpServer())
      .post(`/api/public/honors/applications/${app1Id}/criteria/${c1}/evidence`)
      .field('mssv', mssv)
      .field('accessCode', code1)
      .attach('file', VALID_PNG, 'overflow.png')
      .expect(400);
    // Xoa bot 1 anh qua admin API -> ghi HonorReviewLog + AuditService (HONOR_EVIDENCE_DELETE)
    await as(app, cntt).del(`/api/admin/honors/evidence/${lastExtraId}`).expect(204);

    // 4. Chan trung cung 1 danh hieu; nop danh hieu thu 2 can dung AccessCode cu va khong cap lai ma moi
    await request(app.getHttpServer())
      .post('/api/public/honors/applications')
      .send({ titleId: h1.id, mssv, fullName: 'Nguyễn Hồ Tuấn Tài', facultyUnitId: w.faculty, accessCode: code1 })
      .expect(409);

    await request(app.getHttpServer())
      .post('/api/public/honors/applications')
      .send({ titleId: h2.id, mssv, fullName: 'Nguyễn Hồ Tuấn Tài', facultyUnitId: w.faculty })
      .expect(403);

    const apply2 = await request(app.getHttpServer())
      .post('/api/public/honors/applications')
      .send({ titleId: h2.id, mssv, fullName: 'Nguyễn Hồ Tuấn Tài', facultyUnitId: w.faculty, accessCode: code1 })
      .expect(201);
    expect(apply2.body.accessCode).toBeNull();
    expect(apply2.body.hasExistingAccessCode).toBe(true);

    // 5. Tra cuu bang MSSV + accessCode (no-store, loc rieng tu, xem anh BLOB)
    const lookupRes = await request(app.getHttpServer())
      .post('/api/public/honors/lookup')
      .send({ mssv, accessCode: code1 })
      .expect(200);
    expect(lookupRes.headers['cache-control']).toBe('no-store');
    expect(lookupRes.body.applications).toHaveLength(2);
    expect(JSON.stringify(lookupRes.body)).not.toContain('logicalPath');

    await request(app.getHttpServer()).get(`/api/public/honors/evidence/${ev1Id}`).expect(401);
    const imgRes = await request(app.getHttpServer())
      .get(`/api/public/honors/evidence/${ev1Id}`)
      .set('x-honor-mssv', mssv)
      .set('x-honor-access-code', code1)
      .expect(200);
    expect(imgRes.headers['cache-control']).toBe('no-store');
    expect(imgRes.headers['content-type']).toBe('image/png');

    // 6. Pham vi don vi (UnitScopeService): khoa KT khong xem/duyet/ra soat duoc ho so khoa CNTT
    await as(app, kt).get(`/api/admin/honors/applications/${app1Id}`).expect(404);
    await as(app, kt)
      .post(`/api/admin/honors/applications/${app1Id}/criteria/${c1}/review`)
      .send({ status: 'PASSED' })
      .expect(404);
    await as(app, kt)
      .post(`/api/admin/honors/applications/${app1Id}/faculty-review`)
      .send({ result: 'RECOMMEND_APPROVE' })
      .expect(404);

    // Thong bao chuong khi SV nop ho so moi
    const adminNotifAfterSubmit = await as(app, admin).get('/api/admin/notifications').expect(200);
    expect(adminNotifAfterSubmit.body.items.some((n: any) => n.type === 'HONOR_APP_SUBMITTED')).toBe(true);

    // Khoa CNTT cham tieu chi can bo sung (NEEDS_INFO)
    const revSupp = await as(app, cntt)
      .post(`/api/admin/honors/applications/${app1Id}/criteria/${c1}/review`)
      .send({ status: 'NEEDS_INFO', reviewNote: 'Ảnh bảng điểm hơi mờ, vui lòng chụp rõ con dấu.' })
      .expect(200);
    expect(revSupp.body.status).toBe('NEEDS_INFO');

    // Khong duoc chot Dat khi tieu chi cung (isHard) chua PASSED
    await as(app, admin)
      .post(`/api/admin/honors/applications/${app1Id}/decide`)
      .send({ decision: 'APPROVED' })
      .expect(409);

    // Doan truong co the tra ho so o muc toan ho so (NEEDS_INFO)
    await as(app, admin)
      .post(`/api/admin/honors/applications/${app1Id}/decide`)
      .send({ decision: 'NEEDS_INFO', note: 'Bổ sung minh chứng bản rõ hơn' })
      .expect(200);

    const cnttNotifs = await as(app, cntt).get('/api/admin/notifications').expect(200);
    expect(cnttNotifs.body.items.some((n: any) => n.type === 'HONOR_NEED_SUPPLEMENT')).toBe(true);

    // 7. SV xem nhan xet va gui bo sung thong tin + thay the anh minh chung
    const afterRev = await request(app.getHttpServer())
      .post('/api/public/honors/lookup')
      .send({ mssv, accessCode: code1 })
      .expect(200);
    const app1View = afterRev.body.applications.find((a: any) => a.id === app1Id);
    expect(app1View.status).toBe('NEEDS_INFO');
    expect(app1View.criteria[0].entry.reviewNote).toContain('con dấu');

    await request(app.getHttpServer())
      .patch(`/api/public/honors/applications/${app1Id}/criteria/${c1}`)
      .send({
        mssv,
        accessCode: code1,
        content: 'GPA 3.75/4.0 học kỳ 1 (đã bổ sung bản rõ nét)',
        achievedPeriod: 'Học kỳ 1 2026-2027',
        confirmingUnit: 'Phòng Đào tạo',
      })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/public/honors/evidence/${ev1Id}/replace`)
      .field('mssv', mssv)
      .field('accessCode', code1)
      .attach('file', VALID_PNG, 'bangdiem-ro.png')
      .expect(200);

    // Khoa CNTT duyet Dat tieu chi cung + gui Khoa ra soat (FACULTY_REVIEWED)
    await as(app, cntt)
      .post(`/api/admin/honors/applications/${app1Id}/criteria/${c1}/review`)
      .send({ status: 'PASSED' })
      .expect(200);

    const facRev = await as(app, cntt)
      .post(`/api/admin/honors/applications/${app1Id}/faculty-review`)
      .send({ result: 'RECOMMEND_APPROVE', note: 'Khoa CNTT đề xuất tuyên dương' })
      .expect(200);
    expect(facRev.body.status).toBe('FACULTY_REVIEWED');
    expect(facRev.body.facultyNote).toContain('Khoa CNTT đề xuất tuyên dương');
    expect(facRev.body.studentReference).toBeDefined();

    // Tieu chi thuong (isHard=false) co the FAILED ma van chot duoc Dat
    await request(app.getHttpServer())
      .put(`/api/admin/honors/applications/${app1Id}/criteria/${c2}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ content: 'Tham gia 1 ngày', achievedPeriod: 'HK1', confirmingUnit: 'Đoàn khoa' })
      .expect(200);
    await as(app, cntt)
      .post(`/api/admin/honors/applications/${app1Id}/criteria/${c2}/review`)
      .send({ status: 'FAILED', reviewNote: 'Chưa đủ số ngày tình nguyện' })
      .expect(200);

    // Doan truong chot APPROVED kem Noi dung vinh danh (honorHighlight) phuc vu CN 4
    const decided = await as(app, admin)
      .post(`/api/admin/honors/applications/${app1Id}/decide`)
      .send({
        decision: 'APPROVED',
        note: 'Đủ điều kiện tuyên dương',
        honorHighlight: 'Đạt danh hiệu Sinh viên 5 Tốt cấp Trường năm học 2026-2027 với GPA 3.75/4.0.',
      })
      .expect(200);
    expect(decided.body.status).toBe('APPROVED');
    expect(decided.body.honorHighlight).toContain('Sinh viên 5 Tốt');
    expect(decided.body.logs.some((l: any) => l.comment?.includes('Thay thế ảnh minh chứng: bangdiem-ro.png'))).toBe(true);
    expect(decided.body.logs.some((l: any) => l.comment?.includes('Xóa ảnh minh chứng: extra-3.png'))).toBe(true);
    expect(decided.body.logs.some((l: any) => l.toStatus === 'FACULTY_REVIEWED' && l.actorName)).toBe(true);
    expect(decided.body.logs.some((l: any) => l.toStatus === 'APPROVED' && l.actorId)).toBe(true);

    // Cap nhat Noi dung vinh danh rieng (honorHighlight)
    const citUpdated = await as(app, admin)
      .patch(`/api/admin/honors/applications/${app1Id}/highlight`)
      .send({ honorHighlight: 'Thành tích xuất sắc học tập và rèn luyện năm học 2026-2027.' })
      .expect(200);
    expect(citUpdated.body.honorHighlight).toBe('Thành tích xuất sắc học tập và rèn luyện năm học 2026-2027.');

    // Khoa khong duoc sua Noi dung vinh danh hay chot ho so
    await as(app, cntt)
      .patch(`/api/admin/honors/applications/${app1Id}/highlight`)
      .send({ honorHighlight: 'Unauthorized' })
      .expect(403);

    // Thong bao chuong cho admin (ho so moi, can bo sung, SV bo sung, Khoa ra soat va Doan truong chot Dat)
    const adminNotifs = await as(app, admin).get('/api/admin/notifications').expect(200);
    expect(adminNotifs.body.items.some((n: any) => n.type === 'HONOR_NEED_SUPPLEMENT' && n.message.includes('Đoàn trường kết luận'))).toBe(true);
    expect(adminNotifs.body.items.some((n: any) => n.type === 'HONOR_SUPPLEMENT_SUBMITTED')).toBe(true);
    expect(adminNotifs.body.items.some((n: any) => n.type === 'HONOR_FACULTY_REVIEWED')).toBe(true);
    expect(adminNotifs.body.items.some((n: any) => n.type === 'HONOR_DECIDED' && n.message.includes('ĐẠT'))).toBe(true);
    const cnttNotifsAfterDecide = await as(app, cntt).get('/api/admin/notifications').expect(200);
    expect(cnttNotifsAfterDecide.body.items.some((n: any) => n.type === 'HONOR_DECIDED')).toBe(true);

    // 8. Cap lai ma truy cap -> ma cu mat hieu luc tren toan bo ho so cua SV
    const reissue = await as(app, admin)
      .post(`/api/admin/honors/students/${mssv}/reissue-access-code`)
      .send({ reason: 'Sinh viên xác minh qua văn phòng Đoàn xin cấp lại mã' })
      .expect(200);
    const code2 = reissue.body.accessCode as string;
    expect(code2).toMatch(/^[A-Z0-9]{8}$/);
    expect(code2).not.toBe(code1);

    // Kiem tra nhat ky AuditService (audit_logs) da ghi day du cac thao tac xet duyet & cap lai ma
    const auditActions = (await ds.query('SELECT DISTINCT action FROM audit_logs')).map((r: any) => r.action);
    expect(auditActions).toEqual(
      expect.arrayContaining([
        'HONOR_CRITERION_REVIEW',
        'HONOR_EVIDENCE_DELETE',
        'HONOR_FACULTY_REVIEW',
        'HONOR_APPLICATION_DECIDE',
        'HONOR_HIGHLIGHT_UPDATE',
        'HONOR_ACCESS_CODE_REISSUE',
      ]),
    );

    await request(app.getHttpServer())
      .post('/api/public/honors/lookup')
      .send({ mssv, accessCode: code1 })
      .expect(403);

    const lookupNew = await request(app.getHttpServer())
      .post('/api/public/honors/lookup')
      .send({ mssv, accessCode: code2 })
      .expect(200);
    expect(lookupNew.body.applications).toHaveLength(2);

    // 9. Khoa so danh hieu -> chan moi thao tac dang ky / chinh sua / bo sung / duyet
    await as(app, admin).post(`/api/admin/honors/${h1.id}/lock`).expect(200);

    await request(app.getHttpServer())
      .post('/api/public/honors/applications')
      .send({ titleId: h1.id, mssv: '24211TM1999', fullName: 'Sinh viên trễ', facultyUnitId: w.faculty })
      .expect(409);

    await as(app, admin)
      .post('/api/admin/honors/applications')
      .send({ titleId: h1.id, mssv: '24211TM1998', fullName: 'Sinh viên trễ 2', facultyUnitId: w.faculty })
      .expect(409);

    await as(app, admin)
      .post(`/api/admin/honors/applications/${app1Id}/decide`)
      .send({ decision: 'REJECTED', note: 'Thử khi đã khóa sổ' })
      .expect(409);

    // 10. Chong do ma (5 lan sai khoa tam 429)
    for (let i = 0; i < 5; i++) {
      await request(app.getHttpServer())
        .post('/api/public/honors/lookup')
        .send({ mssv, accessCode: 'WRONG999' })
        .expect(403);
    }
    await request(app.getHttpServer())
      .post('/api/public/honors/lookup')
      .send({ mssv, accessCode: code2 })
      .expect(429);

    // 11. Tieu chi cung chua duyet PASSED -> bi chan 409 khi chot APPROVED; cham Chua dat cho ho so 2
    const app2Id = apply2.body.application.id as string;
    await as(app, admin)
      .post(`/api/admin/honors/applications/${app2Id}/decide`)
      .send({ decision: 'APPROVED' })
      .expect(409);

    const rej = await as(app, admin)
      .post(`/api/admin/honors/applications/${app2Id}/decide`)
      .send({ decision: 'REJECTED', note: 'Chưa đủ minh chứng' })
      .expect(200);
    expect(rej.body.status).toBe('REJECTED');

    // Chong CSRF qua Origin
    await request(app.getHttpServer())
      .post('/api/public/honors/lookup')
      .set('Origin', 'https://evil.example')
      .send({ mssv, accessCode: code2 })
      .expect(403);
  });
});
