import { INestApplication } from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { AcademicYear } from '../src/activities/entities/academic-year.entity';
import { HonorTemplate, HonorTemplateConfig } from '../src/honor-templates/honor-template.entity';
import { HonorApplication } from '../src/honors/entities/honor-application.entity';
import { HonorProfile } from '../src/honors/entities/honor-profile.entity';
import { HonorTitle } from '../src/honors/entities/honor-title.entity';
import { as, createTestApp, login, makeUser, resetDb, Session, unitId } from './helpers';

const binary = (res: NodeJS.ReadableStream, callback: (error: Error | null, data?: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer) => chunks.push(chunk));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
};

const field = (y: number) => ({
  x: 0.1,
  y,
  w: 0.8,
  h: 0.08,
  fontSize: 5,
  align: 'center' as const,
  color: '#183A63',
  maxLines: 2,
});

const certificateConfig: HonorTemplateConfig = {
  font: { family: 'OpenSans' },
  colors: { primary: '#0B3D91', text: '#183A63', accent: '#C9A227' },
  fields: {
    fullName: field(0.35),
    className: field(0.45),
    faculty: field(0.55),
    awardTitle: field(0.25),
    achievementContent: { ...field(0.65), h: 0.15, maxLines: 3 },
  },
  signature: { enabled: false },
};

describe('honor certificate API with MySQL 8.4', () => {
  let app: INestApplication;
  let ds: DataSource;
  let admin: Session;
  let facultyManager: Session;
  let applicationId: string;
  let templateId: string;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    ds = await resetDb(app);
    const adminUser = await makeUser(ds, { email: 'certificate-admin@tdc.edu.vn', role: 'SCHOOL_ADMIN' });
    await makeUser(ds, { email: 'certificate-faculty@tdc.edu.vn', role: 'FACULTY_MANAGER' });
    admin = await login(app, adminUser.email);
    facultyManager = await login(app, 'certificate-faculty@tdc.edu.vn');

    const facultyId = await unitId(ds, 'CNTT');
    const yearId = randomUUID();
    const titleId = randomUUID();
    const profileId = randomUUID();
    applicationId = randomUUID();
    templateId = randomUUID();
    const year = await ds.getRepository(AcademicYear).save({
      id: yearId,
      name: `CERT-${Date.now()}`,
      startDate: '2026-09-01',
      endDate: '2027-08-31',
      planDeadline: null,
      reportDeadline: null,
      lockedAt: null,
    });
    const title = await ds.getRepository(HonorTitle).save({
      id: titleId,
      academicYearId: year.id,
      code: `CERT-${randomUUID().slice(0, 8)}`,
      name: 'Sinh viên tiêu biểu',
      description: 'Danh hiệu kiểm thử',
      submissionOpenAt: null,
      submissionCloseAt: null,
      reviewCloseAt: null,
      lockedAt: null,
      lockedBy: null,
    });
    const profile = await ds.getRepository(HonorProfile).save({
      id: profileId,
      mssv: `TEST${randomUUID().slice(0, 8)}`,
      fullName: 'Nguyễn Thị An',
      className: 'CNTT-K45',
      facultyUnitId: facultyId,
      portraitFileId: null,
      createdBy: admin.id,
    });
    await ds.getRepository(HonorApplication).save({
      id: applicationId,
      profileId: profile.id,
      titleId: title.id,
      facultyUnitId: facultyId,
      className: profile.className,
      status: 'APPROVED',
      accessCodeHash: null,
      honorHighlight: 'Đạt thành tích học tập và hoạt động tình nguyện nổi bật.',
      decisionNote: null,
      submittedAt: new Date(),
      reviewedBy: admin.id,
      reviewedAt: new Date(),
      createdBy: admin.id,
    });
    await ds.getRepository(HonorTemplate).save({
      id: templateId,
      name: 'Mẫu giấy chứng nhận tích hợp',
      type: 'CERTIFICATE',
      layout: 'A4_PRINT',
      status: 'ACTIVE',
      backgroundFileId: null,
      config: certificateConfig,
      createdBy: admin.id,
      updatedBy: admin.id,
    });
  });

  it('migrates schema, issues and persists exact PDF bytes, enforces role, and downloads history after status changes', async () => {
    const createPath = `/api/admin/honors/applications/${applicationId}/publications`;
    const issue = await as(app, admin).post(createPath).send({ templateId, format: 'PDF' })
      .buffer(true).parse(binary).expect(201);
    expect(issue.headers['content-type']).toContain('application/pdf');
    expect(issue.headers['x-content-type-options']).toBe('nosniff');
    expect(issue.body.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    const expectedHash = createHash('sha256').update(issue.body).digest('hex');

    const publications = await ds.query(
      'SELECT id, format FROM honor_publications WHERE application_id = ?',
      [applicationId],
    ) as Array<{ id: string; format: string }>;
    expect(publications).toHaveLength(1);
    expect(publications[0].format).toBe('PDF');
    const files = await ds.query(
      'SELECT mime_type, size_bytes, sha256, data FROM honor_publication_files WHERE publication_id = ?',
      [publications[0].id],
    ) as Array<{ mime_type: string; size_bytes: number; sha256: string; data: Buffer }>;
    expect(files).toHaveLength(1);
    expect(files[0]).toMatchObject({
      mime_type: 'application/pdf',
      size_bytes: issue.body.length,
      sha256: expectedHash,
    });
    expect(Buffer.compare(files[0].data, issue.body)).toBe(0);

    const history = await as(app, admin)
      .get(`/api/admin/honors/applications/${applicationId}/publications`).expect(200);
    expect(history.body).toHaveLength(1);
    expect(history.body[0]).toMatchObject({
      id: publications[0].id,
      templateId,
      templateName: 'Mẫu giấy chứng nhận tích hợp',
      format: 'PDF',
      sizeBytes: issue.body.length,
      sha256: expectedHash,
    });

    await as(app, facultyManager).post(createPath).send({ templateId, format: 'PDF' }).expect(403);
    await ds.getRepository(HonorApplication).update({ id: applicationId }, { status: 'SUBMITTED' });
    await as(app, admin).post(createPath).send({ templateId, format: 'PDF' }).expect(409);

    const downloaded = await as(app, admin)
      .get(`/api/admin/honors/publications/${publications[0].id}/download`)
      .buffer(true).parse(binary).expect(200);
    expect(downloaded.headers['content-type']).toContain('application/pdf');
    expect(Buffer.compare(downloaded.body, issue.body)).toBe(0);
    expect((await as(app, admin).get(`/api/admin/honors/applications/${applicationId}/publications`).expect(200)).body)
      .toHaveLength(1);
  });

  it('rejects invalid format before creating publication rows', async () => {
    await as(app, admin)
      .post(`/api/admin/honors/applications/${applicationId}/publications`)
      .send({ templateId, format: 'SVG' })
      .expect(400);
    expect(await ds.getRepository(HonorApplication).countBy({ id: applicationId })).toBe(1);
    expect(Number((await ds.query('SELECT COUNT(*) AS count FROM honor_publications'))[0].count)).toBe(0);
  });
});
