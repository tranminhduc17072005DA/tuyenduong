import { QueryRunner } from 'typeorm';
import { AddHonorPublicationFiles1795000000000 } from '../src/database/migrations/1795000000000-add-honor-publication-files';

describe('honor publication file migration rollback guard', () => {
  it('refuses to drop stored certificate files', async () => {
    const query = jest.fn().mockResolvedValue([{ count: '1' }]);
    const runner = { query } as unknown as QueryRunner;

    await expect(new AddHonorPublicationFiles1795000000000().down(runner))
      .rejects.toThrow('Cannot roll back publication file storage');
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0][0]).toContain('SELECT COUNT(*)');
  });

  it('drops the new table only when it is empty', async () => {
    const query = jest.fn()
      .mockResolvedValueOnce([{ count: '0' }])
      .mockResolvedValueOnce(undefined);
    const runner = { query } as unknown as QueryRunner;

    await new AddHonorPublicationFiles1795000000000().down(runner);
    expect(query).toHaveBeenLastCalledWith('DROP TABLE `honor_publication_files`');
  });
});
