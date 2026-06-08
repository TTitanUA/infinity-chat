// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  createSliceOfLifeLocationProfileFields,
  createStoryLocationSystemProfileFields,
} from '@main/story/story-profile-field-seeds-location';
import {
  createSliceOfLifeLocationProfileFields as createLegacySliceOfLifeLocationProfileFields,
  createStoryLocationSystemProfileFields as createLegacyStoryLocationSystemProfileFields,
} from '@main/story/story-profile-field-seeds';

function getField(
  fields: readonly ReturnType<typeof createSliceOfLifeLocationProfileFields>[number][],
  key: string,
) {
  const field = fields.find((candidate) => candidate.key === key);

  expect(field).toBeDefined();

  return field;
}

describe('story profile field location seeds', () => {
  it('keeps required location system fields first and location-scoped', () => {
    const fields = createStoryLocationSystemProfileFields();

    expect(fields.map((field) => field.key)).toEqual(['label', 'name']);
    expect(fields.every((field) => field.kindId === 'location')).toBe(true);
    expect(fields.every((field) => field.isSystem)).toBe(true);
    expect(fields.map((field) => field.sortOrder)).toEqual([10, 20]);
  });

  it('keeps slice-of-life location fields and visual/profile metadata intact', () => {
    const fields = createSliceOfLifeLocationProfileFields();

    expect(fields.map((field) => field.key)).toEqual([
      'label',
      'name',
      'type',
      'visual',
      'atmosphere',
      'function',
      'geography',
      'landmarks',
      'access',
      'inhabitants',
      'secrets',
      'rules',
      'relations_summary',
      'extras',
    ]);
    expect(fields.every((field) => field.kindId === 'location')).toBe(true);

    expect(getField(fields, 'visual')).toEqual(
      expect.objectContaining({
        fieldType: 'tag_list',
        valueFormat: 'sd_visual_tags',
        storagePath: 'attributes.visual',
        aiEditable: true,
        includeInContext: true,
      }),
    );
    expect(getField(fields, 'relations_summary')).toEqual(
      expect.objectContaining({
        fieldType: 'tag_list',
        valueFormat: 'compact_tags',
        storagePath: 'attributes.relations_summary',
        sortOrder: 200,
      }),
    );
    expect(getField(fields, 'extras')).toEqual(
      expect.objectContaining({
        fieldType: 'short_text',
        storagePath: 'attributes.extras',
        sortOrder: 210,
      }),
    );
  });

  it('keeps the legacy seed module as a compatibility re-export', () => {
    expect(createLegacyStoryLocationSystemProfileFields()).toEqual(
      createStoryLocationSystemProfileFields(),
    );
    expect(createLegacySliceOfLifeLocationProfileFields()).toEqual(
      createSliceOfLifeLocationProfileFields(),
    );
  });
});
