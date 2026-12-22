// Quan ly AccessCode dung chung theo MSSV (luu HMAC-SHA256 tren honor_applications.access_code_hash, chong do ma)
import { Inject, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { createHmac, randomInt, timingSafeEqual } from 'crypto';
import { DataSource, EntityManager } from 'typeorm';
import { appError } from '../common/errors';
import { RedisStateStore } from '../common/redis-state.store';
import { APP_ENV } from '../config/app-config.module';
import { AppEnv } from '../config/env';
import { HonorApplication, HonorProfile } from './entities';
import {
  ACCESS_CODE_ALPHABET, ACCESS_CODE_LEN, ACCESS_CODE_LOCK_MS, ACCESS_CODE_MAX_FAILS, ACCESS_CODE_RE,
} from './honors.constants';

export interface IssueAccessCodeResult {
  code: string | null;
  isNew: boolean;
}

interface FailBucket {
  fails: number;
  lockedUntil: number | null;
}

@Injectable()
export class HonorAccessService {
  // Theo doi so lan nhap sai theo MSSV trong bo nho de khoa ngay khi du 5 lan (chong race condition)
  private readonly attempts = new Map<string, FailBucket>();

  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    @Inject(APP_ENV) private readonly env: AppEnv,
    private readonly shared: RedisStateStore,
  ) {}

  generatePlainCode(): string {
    let out = '';
    for (let i = 0; i < ACCESS_CODE_LEN; i++) {
      out += ACCESS_CODE_ALPHABET[randomInt(0, ACCESS_CODE_ALPHABET.length)];
    }
    return out;
  }

  normalizeCode(raw: string): string {
    return raw.trim().toUpperCase();
  }

  hmacCode(mssv: string, code: string): string {
    return createHmac('sha256', this.env.deviceSecret)
      .update(`honor-access:${mssv.trim().toUpperCase()}:${this.normalizeCode(code)}`)
      .digest('hex');
  }

  async findStoredHash(mssv: string, manager?: EntityManager): Promise<{ profileId: string; codeHash: string } | null> {
    const clean = mssv.trim().toUpperCase();
    const runner = manager ?? this.ds;
    const rows = await runner.query(
      `SELECT p.id AS profileId, a.access_code_hash AS codeHash
         FROM honor_profiles p
         JOIN honor_applications a ON a.profile_id = p.id
        WHERE p.mssv = ? AND a.access_code_hash IS NOT NULL
        ORDER BY a.submitted_at DESC, a.created_at DESC
        LIMIT 1`,
      [clean],
    );
    if (!rows.length || !rows[0].codeHash) return null;
    return { profileId: String(rows[0].profileId), codeHash: String(rows[0].codeHash) };
  }

  async hasCode(mssv: string): Promise<boolean> {
    return (await this.findStoredHash(mssv)) !== null;
  }

  async lockedUntilFor(mssv: string, now = new Date()): Promise<Date | null> {
    const clean = mssv.trim().toUpperCase();
    if (this.shared.configured) return this.shared.accessLockedUntil(clean, ACCESS_CODE_MAX_FAILS);
    const b = this.attempts.get(clean);
    if (!b || !b.lockedUntil || b.lockedUntil <= now.getTime()) return null;
    return new Date(b.lockedUntil);
  }

  // Gan ma chung theo MSSV cho ho so moi; neu chua co thi sinh moi 8 ky tu va luu HMAC vao toan bo ho so cua SV
  async ensureIssued(m: EntityManager, profileId: string, mssv: string, applicationId: string): Promise<IssueAccessCodeResult> {
    const clean = mssv.trim().toUpperCase();
    const existing = await this.findStoredHash(clean, m);
    if (existing) {
      await m.update(HonorApplication, { id: applicationId }, { accessCodeHash: existing.codeHash });
      return { code: null, isNew: false };
    }
    const code = this.generatePlainCode();
    const hash = this.hmacCode(clean, code);
    await m.update(HonorApplication, { profileId }, { accessCodeHash: hash });
    await this.clearAttempts(clean);
    return { code, isNew: true };
  }

  // Cap lai ma moi (sau khi xac minh), vo hieu hoa ma cu tren toan bo ho so cua sinh vien
  async reissue(m: EntityManager, mssv: string): Promise<string> {
    const clean = mssv.trim().toUpperCase();
    const profile = await m.findOne(HonorProfile, { where: { mssv: clean } });
    if (!profile) {
      throw appError(404, 'NOT_FOUND', 'Không tìm thấy hồ sơ sinh viên để cấp lại mã.');
    }
    const code = this.generatePlainCode();
    const hash = this.hmacCode(clean, code);
    await m.update(HonorApplication, { profileId: profile.id }, { accessCodeHash: hash });
    await this.clearAttempts(clean);
    return code;
  }

  private async takeAttempt(mssv: string, nowMs: number): Promise<void> {
    if (this.shared.configured) {
      const state = await this.shared.takeAccessAttempt(mssv, ACCESS_CODE_MAX_FAILS);
      if (state.locked) {
        throw appError(429, 'ACCESS_CODE_LOCKED', 'Bạn đã nhập sai mã truy cập quá nhiều lần, vui lòng thử lại sau 15 phút.');
      }
      return;
    }
    const cur = this.attempts.get(mssv);
    if (cur?.lockedUntil && cur.lockedUntil > nowMs) {
      throw appError(429, 'ACCESS_CODE_LOCKED', 'Bạn đã nhập sai mã truy cập quá nhiều lần, vui lòng thử lại sau 15 phút.');
    }
    const fails = cur?.lockedUntil && cur.lockedUntil <= nowMs ? 1 : (cur?.fails ?? 0) + 1;
    const lockedUntil = fails >= ACCESS_CODE_MAX_FAILS ? nowMs + ACCESS_CODE_LOCK_MS : null;
    this.attempts.set(mssv, { fails, lockedUntil });
  }

  private async clearAttempts(mssv: string): Promise<void> {
    this.attempts.delete(mssv);
    if (this.shared.configured) await this.shared.clearAccessAttempts(mssv);
  }

  // [BM] Chong do ma: khoa sau 5 lan sai lien tiep + so sanh hang thoi gian timingSafeEqual tren HMAC-SHA256
  async verifyOrThrow(rawMssv: string, rawCode: string, now = new Date()): Promise<void> {
    const mssv = rawMssv.trim().toUpperCase();
    const code = this.normalizeCode(rawCode);
    const invalid = () => appError(403, 'INVALID_ACCESS_CODE', 'MSSV hoặc mã truy cập không đúng.');

    await this.takeAttempt(mssv, now.getTime());

    const storedRow = await this.findStoredHash(mssv);
    if (!storedRow || !ACCESS_CODE_RE.test(code)) {
      if (!storedRow) await this.clearAttempts(mssv);
      throw invalid();
    }

    const given = Buffer.from(this.hmacCode(mssv, code), 'hex');
    const stored = Buffer.from(storedRow.codeHash, 'hex');
    const ok = given.length === stored.length && timingSafeEqual(given, stored);
    if (!ok) throw invalid();

    await this.clearAttempts(mssv);
  }
}
