import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { as, createTestApp, login, makeUser, resetDb, Session, unitId } from './helpers';

const url = '/api/admin/honor-publications';
const templateUrl = '/api/admin/honor-templates';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const box = (y: number) => ({ x: 0.1, y, w: 0.8, h: 0.08, fontSize: 5, align: 'center', color: '#111111' });
const template = {
  name: 'Mẫu tuyên dương', type: 'CERTIFICATE', layout: 'A4_PRINT', status: 'ACTIVE',
  config: {
    font: { family: 'OpenSans' }, colors: { primary: '#123456', text: '#111111', accent: '#ffaa00' },
    fields: { fullName: box(0.3), className: box(0.4), faculty: box(0.5), awardTitle: box(0.2), achievementContent: box(0.6), studentPhoto: { x: 0.35, y: 0.05, w: 0.3, h: 0.2, shape: 'CIRCLE' } },
    signature: { enabled: false },
  },
};

describe('Honor publications', () => {
  let app: INestApplication; let ds: DataSource; let admin: Session; let facultyId: string;
  beforeAll(async () => { app = await createTestApp(); });
  afterAll(async () => { if (app) await app.close(); });
  beforeEach(async () => {
    ds = await resetDb(app);
    await makeUser(ds, { email: 'admin@tdc.edu.vn', role: 'SCHOOL_ADMIN' });
    admin = await login(app, 'admin@tdc.edu.vn');
    facultyId = await unitId(ds, 'CNTT');
    const eventId = '2a7fb5ca-4ef5-4ef9-bf1f-c84c266ad3ea';
    await ds.query('INSERT INTO events (id, unit_id, title, start_at, end_at, checkin_open_at, checkin_close_at, has_drl, created_by) VALUES (?, ?, ?, NOW(), DATE_ADD(NOW(), INTERVAL 1 HOUR), NOW(), DATE_ADD(NOW(), INTERVAL 30 MINUTE), 0, ?)', [eventId, facultyId, 'Fixture', admin.id]);
    await ds.query('INSERT INTO students (mssv, full_name_latest, faculty_unit_id, first_seen_at) VALUES (?, ?, ?, NOW())', ['2212345678', 'Nguyen Van A', facultyId]);
    await ds.query("INSERT INTO attendances (id, event_id, mssv, full_name, faculty_unit_id, checkin_at, timeliness, confirm_code, review_status) VALUES (?, ?, ?, ?, ?, NOW(), 'ON_TIME', '1234', 'APPROVED')", ['c96c37a4-54f6-48db-a71c-5ad7b3b4e7c8', eventId, '2212345678', 'Nguyen Van A', facultyId]);
  });

  it('creates an audited publication, returns a valid PDF, and stores the accurate student snapshot', async () => {
    const made = await as(app, admin).post(templateUrl).send(template).expect(201);
    expect(made.body.config.signature.box).toMatchObject({ x: 0.25, y: 0.89, w: 0.5, h: 0.07 });
    await request(app.getHttpServer()).patch('/api/admin/honor-student-profiles/2212345678').set('Authorization', `Bearer ${admin.token}`)
      .field('className', 'CNTT22A').attach('photo', PNG, { filename: 'portrait.png', contentType: 'image/png' }).expect(200);
    const input = { templateId: made.body.id, academicYear: '2025-2026', awardTitle: 'Sinh viên 5 tốt', students: [{ mssv: '2212345678' }] };
    const created = await as(app, admin).post(url).send(input).expect(201);
    expect(created.body.studentCount).toBe(1);
    const pdf = await request(app.getHttpServer()).get(`${url}/${created.body.id}/pdf`).set('Authorization', `Bearer ${admin.token}`).buffer(true).parse((res, callback) => {
      const chunks: Buffer[] = []; res.on('data', (chunk: Buffer) => chunks.push(chunk)); res.on('end', () => callback(null, Buffer.concat(chunks)));
    }).expect(200);
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    const stored = await ds.query('SELECT template_name, academic_year, award_title, student_count, student_data FROM honor_publications WHERE id = ?', [created.body.id]);
    expect(stored[0].template_name).toBe(template.name);
    expect(stored[0].academic_year).toBe('2025-2026');
    expect(stored[0].award_title).toBe('Sinh viên 5 tốt');
    expect(Number(stored[0].student_count)).toBe(1);
    const students = typeof stored[0].student_data === 'string' ? JSON.parse(stored[0].student_data) : stored[0].student_data;
    expect(students[0]).toMatchObject({ mssv: '2212345678', fullName: 'Nguyen Van A', className: 'CNTT22A', faculty: expect.any(String) });
    const photos = await ds.query('SELECT mssv, mime_type FROM honor_publication_photos WHERE publication_id = ?', [created.body.id]);
    expect(photos).toEqual([{ mssv: '2212345678', mime_type: 'image/png' }]);
    const log = await ds.query("SELECT action FROM audit_logs WHERE entity = 'honor_publication' AND entity_id = ?", [created.body.id]);
    expect(log.map((x: { action: string }) => x.action)).toEqual(['HONOR_PUBLICATION_CREATE', 'HONOR_PUBLICATION_DOWNLOAD']);
    const filtered = await as(app, admin).get(`${url}?q=2212345678&format=PDF&from=2020-01-01&to=2099-12-31`).expect(200);
    expect(filtered.body.total).toBe(1);
    expect(filtered.body.items[0].id).toBe(created.body.id);
    await as(app, admin).get(`${url}?from=2026-12-31&to=2026-01-01`).expect(400);
  });

  it("stores and serves the exact PNG rendered by the browser Canvas", async () => {
    const made = await as(app, admin).post(templateUrl).send(template).expect(201);
    await request(app.getHttpServer()).patch('/api/admin/honor-student-profiles/2212345678').set('Authorization', `Bearer ${admin.token}`).field('className', 'CNTT22A').expect(200);
    const payload = { templateId: made.body.id, academicYear: '2025-2026', awardTitle: 'Test Canvas', format: 'PNG', students: [{ mssv: '2212345678' }] };
    const created = await as(app, admin).post(`${url}/rendered`).field('payload', JSON.stringify(payload)).attach('file', PNG, { filename: 'honor.png', contentType: 'image/png' }).expect(201);
    const downloaded = await request(app.getHttpServer()).get(`${url}/${created.body.id}/file`).set('Authorization', `Bearer ${admin.token}`).buffer(true).parse((res, callback) => {
      const chunks: Buffer[] = []; res.on('data', (chunk: Buffer) => chunks.push(chunk)); res.on('end', () => callback(null, Buffer.concat(chunks)));
    }).expect(200);
    expect((downloaded.body as Buffer).equals(PNG)).toBe(true);
    const stored = await ds.query('SELECT output_format FROM honor_publications WHERE id = ?', [created.body.id]);
    expect(stored[0].output_format).toBe('PNG');
  });

  it("rejects an image whose file signature differs from its declared format", async () => {
    const made = await as(app, admin).post(templateUrl).send(template).expect(201);
    const payload = { templateId: made.body.id, academicYear: '2025-2026', awardTitle: 'Invalid', format: 'JPG', students: [{ mssv: '2212345678' }] };
    await as(app, admin).post(`${url}/rendered`).field('payload', JSON.stringify(payload)).attach('file', PNG, { filename: 'image.jpg', contentType: 'image/jpeg' }).expect(400);
  });

  it("restricts Studio and student-photo APIs to SCHOOL_ADMIN", async () => {
    await makeUser(ds, { email: 'manager@tdc.edu.vn', role: 'FACULTY_MANAGER', unit: 'CNTT' });
    const manager = await login(app, 'manager@tdc.edu.vn');
    await as(app, manager).get(url).expect(403);
    await as(app, manager).get('/api/admin/honor-student-profiles/2212345678').expect(403);
  });

});
