import { getMetadataArgsStorage } from 'typeorm';
import { ENTITIES, MIGRATIONS } from '../src/database/data-source';
import {
  HonorApplication, HonorCriterion, HonorCriterionEntry, HonorEvidence, HonorFile, HonorProfile,
  HonorPublication, HonorReviewLog, HonorTitle,
} from '../src/honors/entities';
import { HonorPublicationArtifact } from '../src/honor-publications/honor-publication-artifact.entity';
import { HonorPublicationPhoto } from '../src/honor-publications/honor-publication-photo.entity';
import { HonorStudentProfile } from '../src/honor-publications/honor-student-profile.entity';
import { HonorTemplate } from '../src/honor-templates/honor-template.entity';

describe('gop nen tuyen duong va vinh danh', () => {
  it('dang ky moi entity dung mot lan, moi bang mot ten', () => {
    const shared = [
      HonorFile, HonorProfile, HonorTitle, HonorCriterion, HonorApplication, HonorCriterionEntry, HonorEvidence,
      HonorReviewLog, HonorTemplate, HonorPublication, HonorPublicationPhoto, HonorPublicationArtifact, HonorStudentProfile,
    ];
    const registered = new Set(ENTITIES);
    for (const entity of shared) expect(registered.has(entity)).toBe(true);
    const names = ENTITIES.map((e) => getMetadataArgsStorage().tables.find((t) => t.target === e)?.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain('honor_files');
    expect(names).not.toContain('honor_submission_files');
    expect(names).not.toContain('honor_publication_files');
  });

  it('chi con mot day migration honor, khong sync schema', () => {
    const names = MIGRATIONS.map((m) => m.name);
    expect(names).toEqual(expect.arrayContaining([
      'AddHonorTemplates1794800000000', 'AddHonors1794900000000', 'AddHonorPublications1795000000000',
    ]));
    expect(names.some((n) => n.includes('IntegrateHonorsFoundation') || n.includes('AddHonors1794000000000'))).toBe(false);
    expect(new Set(names).size).toBe(names.length);
  });
});
