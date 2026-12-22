import type { QueryRunner } from 'typeorm';
import { AddHonors1794900000000 } from '../src/database/migrations/1794900000000-add-honors';

describe('Honors migration safety', () => {
  it('keeps an existing retention setting unchanged during up', async () => {
    const statements: string[] = [];
    const runner = {
      query: async (sql: string) => {
        statements.push(sql);
        return [];
      },
    } as QueryRunner;

    await new AddHonors1794900000000().up(runner);

    const settingInsert = statements.find((sql) => sql.startsWith('INSERT INTO `system_settings`'));
    expect(settingInsert).toContain('ON DUPLICATE KEY UPDATE');
    expect(settingInsert).not.toContain('INSERT IGNORE');
  });

  it('does not delete a possibly pre-existing retention setting during down', async () => {
    const statements: string[] = [];
    const runner = {
      query: async (sql: string) => {
        statements.push(sql);
        return [];
      },
    } as QueryRunner;

    await new AddHonors1794900000000().down(runner);

    expect(statements.some((sql) => sql.startsWith('DELETE FROM `system_settings`'))).toBe(false);
    expect(statements).toContain('DROP TABLE `honor_submission_files`');
  });
});
