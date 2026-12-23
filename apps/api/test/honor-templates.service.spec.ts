import { HttpException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { DataSource, EntityManager } from 'typeorm';
import { AuditService } from '../src/audit/audit.service';
import { CurrentUser } from '../src/common/current-user';
import { HonorTemplate, HonorTemplateConfig } from '../src/honor-templates/honor-template.entity';
import { HonorFilesService } from '../src/honor-templates/honor-files.service';
import { CreateHonorTemplateDto } from '../src/honor-templates/honor-templates.dto';
import { HonorTemplatesService, assertConfigGeometry } from '../src/honor-templates/honor-templates.service';

const box = { x: 0.1, y: 0.2, w: 0.5, h: 0.1, fontSize: 5, align: 'center' as const, color: '#112233' };
const config: HonorTemplateConfig = {
  font: { family: 'OpenSans' },
  colors: { primary: '#123456', text: '#112233', accent: '#abcdef' },
  fields: {
    fullName: box,
    className: box,
    faculty: box,
    awardTitle: box,
    achievementContent: box,
  },
  signature: { enabled: false },
};

const actor = (role: CurrentUser['role'] = 'SCHOOL_ADMIN'): CurrentUser => ({
  id: 'school-admin-id', email: 'admin@tdc.edu.vn', role, unitId: 'unit-id', mustChangePassword: false, ip: '127.0.0.1',
});

const template = (overrides: Partial<HonorTemplate> = {}): HonorTemplate => ({
  id: 'template-id', name: 'Template', type: 'CERTIFICATE', layout: 'A4_PRINT', status: 'DRAFT',
  backgroundFileId: null, config, createdBy: 'school-admin-id', updatedBy: 'school-admin-id',
  createdAt: new Date('2026-01-01T00:00:00Z'), updatedAt: new Date('2026-01-01T00:00:00Z'), deletedAt: null,
  ...overrides,
});

describe('HonorTemplatesService (unit)', () => {
  let service: HonorTemplatesService;
  let audit: jest.Mocked<Pick<AuditService, 'log'>>;
  let repository: { findOne: jest.Mock; save: jest.Mock };
  let manager: {
    findOne: jest.Mock;
    findOneBy: jest.Mock;
    save: jest.Mock;
    softRemove: jest.Mock;
  };
  let ds: { getRepository: jest.Mock; manager: object; transaction: jest.Mock };

  beforeEach(() => {
    audit = { log: jest.fn().mockResolvedValue(undefined) };
    repository = {
      findOne: jest.fn().mockResolvedValue(null),
      save: jest.fn(async (value: Partial<HonorTemplate>) => template(value)),
    };
    manager = {
      findOne: jest.fn().mockResolvedValue(template()),
      findOneBy: jest.fn().mockResolvedValue(null),
      save: jest.fn(async (value: HonorTemplate) => value),
      softRemove: jest.fn(async (value: HonorTemplate) => value),
    };
    ds = {
      getRepository: jest.fn().mockReturnValue(repository),
      manager,
      transaction: jest.fn(async (work: (m: EntityManager) => unknown) => work(manager as unknown as EntityManager)),
    };
    service = new HonorTemplatesService(
      ds as unknown as DataSource,
      audit as unknown as AuditService,
      {} as HonorFilesService,
    );
  });

  it('accepts optional signature fields left blank in the design form', () => {
    const dto = plainToInstance(CreateHonorTemplateDto, {
      name: 'Mẫu giấy khen', type: 'CERTIFICATE', layout: 'PORTRAIT_4_5',
      config: { ...config, signature: { enabled: false, label: '', signerName: '', signerTitle: '' } },
    });

    expect(validateSync(dto)).toEqual([]);
  });

  it('creates a shared template and records an audit entry', async () => {
    const result = await service.create(actor(), {
      name: 'Giấy khen', type: 'CERTIFICATE', layout: 'A4_PRINT', config,
    });

    expect(result).toMatchObject({ name: 'Giấy khen', status: 'DRAFT', hasBackground: false });
    expect(result.id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(repository.save).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Giấy khen', type: 'CERTIFICATE', layout: 'A4_PRINT', status: 'DRAFT', createdBy: actor().id,
    }));
    expect(audit.log).toHaveBeenCalledWith(actor(), 'HONOR_TEMPLATE_CREATE', 'honor_template', result.id, {
      after: expect.objectContaining({ name: 'Giấy khen', status: 'DRAFT' }),
    });
  });

  it('denies template mutations to faculty managers before touching persistence', async () => {
    await expectHttpStatus(service.create(actor('FACULTY_MANAGER'), {
      name: 'Giấy khen', type: 'CERTIFICATE', layout: 'A4_PRINT', config,
    }), 403);

    expect(ds.getRepository).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('rejects a layout box that extends beyond the page', () => {
    const invalid = {
      ...config,
      fields: { ...config.fields, fullName: { ...box, x: 0.8, w: 0.3 } },
    };

    expect(() => assertConfigGeometry(invalid)).toThrow(HttpException);
  });

  it('updates template metadata transactionally and audits before and after values', async () => {
    const result = await service.update(actor(), 'template-id', { name: 'Giấy khen 2026', status: 'ACTIVE' });

    expect(ds.transaction).toHaveBeenCalledTimes(1);
    expect(manager.findOne).toHaveBeenCalledWith(HonorTemplate, expect.objectContaining({
      where: { id: 'template-id' }, lock: { mode: 'pessimistic_write' },
    }));
    expect(result).toMatchObject({ name: 'Giấy khen 2026', status: 'ACTIVE' });
    expect(audit.log).toHaveBeenCalledWith(actor(), 'HONOR_TEMPLATE_UPDATE', 'honor_template', 'template-id', {
      before: expect.objectContaining({ name: 'Template', status: 'DRAFT' }),
      after: expect.objectContaining({ name: 'Giấy khen 2026', status: 'ACTIVE', configChanged: false }),
    });
  });

  it('soft deletes the template and records the supplied reason', async () => {
    await service.remove(actor(), 'template-id', 'Template retired');

    expect(manager.softRemove).toHaveBeenCalledWith(expect.objectContaining({ id: 'template-id', updatedBy: actor().id }));
    expect(audit.log).toHaveBeenCalledWith(actor(), 'HONOR_TEMPLATE_DELETE', 'honor_template', 'template-id', {
      before: expect.objectContaining({ name: 'Template' }), reason: 'Template retired',
    });
  });

  it('hides draft templates from faculty managers', async () => {
    await expectHttpStatus(service.get(actor('FACULTY_MANAGER'), 'template-id'), 404);
    expect(audit.log).not.toHaveBeenCalled();
  });
});

async function expectHttpStatus(promise: Promise<unknown>, status: number): Promise<void> {
  try {
    await promise;
    throw new Error(`Expected HTTP ${status} exception`);
  } catch (error) {
    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(status);
  }
}
