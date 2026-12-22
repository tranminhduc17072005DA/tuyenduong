// Ham tro giup cho test e2e
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as argon2 from 'argon2';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.factory';
import { loadEnv } from '../src/config/env';
import { Unit } from '../src/units/entities/unit.entity';
import { AdminRole, AdminUser } from '../src/users/entities/admin-user.entity';

export const PW = 'Mat-khau-manh-2026!';

interface SeedTableSnapshot {
  tableName: string;
  rows: Array<Record<string, unknown>>;
  jsonColumns: string[];
}

const seedSnapshots = new WeakMap<DataSource, SeedTableSnapshot[]>();

export async function createTestApp(): Promise<INestApplication> {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = mod.createNestApplication();
  configureApp(app, loadEnv());
  await app.init();
  return app;
}

async function snapshotMigrationSeed(ds: DataSource): Promise<SeedTableSnapshot[]> {
  const runner = ds.createQueryRunner();
  await runner.connect();
  try {
    const tables = await runner.query(
      "SELECT TABLE_NAME AS tableName FROM information_schema.tables WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_NAME",
    ) as Array<{ tableName: string }>;
    const jsonColumns = await runner.query(
      "SELECT TABLE_NAME AS tableName, COLUMN_NAME AS columnName FROM information_schema.columns WHERE TABLE_SCHEMA = DATABASE() AND DATA_TYPE = 'json'",
    ) as Array<{ tableName: string; columnName: string }>;
    const snapshot: SeedTableSnapshot[] = [];
    for (const { tableName } of tables) {
      const rows = await runner.query(`SELECT * FROM \`${tableName.replace(/`/g, '``')}\``) as Array<Record<string, unknown>>;
      snapshot.push({
        tableName,
        rows,
        jsonColumns: jsonColumns.filter((column) => column.tableName === tableName).map((column) => column.columnName),
      });
    }
    return snapshot;
  } finally {
    await runner.release();
  }
}

async function restoreMigrationSeed(ds: DataSource, snapshot: SeedTableSnapshot[]): Promise<void> {
  const runner = ds.createQueryRunner();
  await runner.connect();
  try {
    await runner.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const { tableName } of snapshot) {
      await runner.query(`TRUNCATE TABLE \`${tableName.replace(/`/g, '``')}\``);
    }
    for (const { tableName, rows, jsonColumns } of snapshot) {
      if (rows.length === 0) continue;
      const columns = Object.keys(rows[0]);
      const quotedColumns = columns.map((column) => `\`${column.replace(/`/g, '``')}\``).join(', ');
      const placeholders = rows.map(() => `(${columns.map(() => '?').join(', ')})`).join(', ');
      const values = rows.flatMap((row) =>
        columns.map((column) => {
          const value = row[column];
          if (jsonColumns.includes(column)) {
            return Buffer.isBuffer(value) ? value.toString('utf8') : JSON.stringify(value);
          }
          if (Buffer.isBuffer(value)) return value.toString('utf8');
          return value && typeof value === 'object' && !(value instanceof Date)
            ? JSON.stringify(value)
            : value;
        }),
      );
      await runner.query(
        `INSERT INTO \`${tableName.replace(/`/g, '``')}\` (${quotedColumns}) VALUES ${placeholders}`,
        values,
      );
    }
  } finally {
    try {
      await runner.query('SET FOREIGN_KEY_CHECKS = 1');
    } finally {
      await runner.release();
    }
  }
}

// Reset to the post-migration seed without rerunning DDL for every test.
export async function resetDb(app: INestApplication): Promise<DataSource> {
  const ds = app.get(DataSource);
  let snapshot = seedSnapshots.get(ds);
  if (!snapshot) {
    await ds.dropDatabase();
    await ds.runMigrations();
    snapshot = await snapshotMigrationSeed(ds);
    seedSnapshots.set(ds, snapshot);
  } else {
    await restoreMigrationSeed(ds, snapshot);
  }
  return ds;
}

export async function unitId(ds: DataSource, code: string): Promise<string> {
  return (await ds.getRepository(Unit).findOneByOrFail({ code })).id;
}

export async function makeUser(
  ds: DataSource,
  o: { email: string; role?: AdminRole; unit?: string; password?: string; mustChange?: boolean; active?: boolean },
): Promise<AdminUser> {
  const role = o.role ?? 'FACULTY_MANAGER';
  const unit = o.unit ?? (role === 'SCHOOL_ADMIN' ? 'DTN' : 'CNTT');
  return ds.getRepository(AdminUser).save({
    email: o.email,
    fullName: 'Nguoi dung ' + o.email.split('@')[0],
    role,
    unitId: await unitId(ds, unit),
    // chi phi thap cho test chay nhanh; verify doc tham so tu chinh hash
    passwordHash: await argon2.hash(o.password ?? PW, { type: argon2.argon2id, memoryCost: 1024, timeCost: 2 }),
    isActive: o.active ?? true,
    mustChangePassword: o.mustChange ?? false,
  });
}

export interface Session {
  token: string;
  cookie: string; // gia tri cookie refresh (name=value)
  id: string;
}

export async function login(app: INestApplication, email: string, password = PW): Promise<Session> {
  const res = await request(app.getHttpServer()).post('/api/admin/auth/login').send({ email, password }).expect(200);
  const raw = ([] as string[]).concat(res.headers['set-cookie'] as unknown as string[]);
  return { token: res.body.accessToken, cookie: raw[0].split(';')[0], id: res.body.user.id };
}

// request co gan token
export const as = (app: INestApplication, s: Session) => ({
  get: (u: string) => request(app.getHttpServer()).get(u).set('Authorization', `Bearer ${s.token}`),
  post: (u: string) => request(app.getHttpServer()).post(u).set('Authorization', `Bearer ${s.token}`),
  patch: (u: string) => request(app.getHttpServer()).patch(u).set('Authorization', `Bearer ${s.token}`),
  del: (u: string) => request(app.getHttpServer()).delete(u).set('Authorization', `Bearer ${s.token}`),
});
