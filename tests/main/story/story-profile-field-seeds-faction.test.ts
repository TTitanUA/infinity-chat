// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  createSliceOfLifeFactionProfileFields,
  createStoryFactionSystemProfileFields,
} from '@main/story/story-profile-field-seeds-faction';
import {
  createSliceOfLifeFactionProfileFields as createLegacySliceOfLifeFactionProfileFields,
  createStoryFactionSystemProfileFields as createLegacyStoryFactionSystemProfileFields,
} from '@main/story/story-profile-field-seeds';

function getField(
  fields: readonly ReturnType<typeof createSliceOfLifeFactionProfileFields>[number][],
  key: string,
) {
  const field = fields.find((candidate) => candidate.key === key);

  expect(field).toBeDefined();

  return field;
}

describe('story profile field faction seeds', () => {
  it('keeps required faction system fields first and faction-scoped', () => {
    const fields = createStoryFactionSystemProfileFields();

    expect(fields.map((field) => field.key)).toEqual(['label', 'name']);
    expect(fields.every((field) => field.kindId === 'faction')).toBe(true);
    expect(fields.every((field) => field.isSystem)).toBe(true);
    expect(fields.map((field) => field.sortOrder)).toEqual([10, 20]);
  });

  it('keeps slice-of-life faction fields and relationship metadata intact', () => {
    const fields = createSliceOfLifeFactionProfileFields();

    expect(fields.map((field) => field.key)).toEqual([
      'label',
      'name',
      'type',
      'members_summary',
      'role',
      'dynamics',
      'rules',
      'conflicts',
      'relations_summary',
      'extras',
    ]);
    expect(fields.every((field) => field.kindId === 'faction')).toBe(true);

    expect(getField(fields, 'members_summary')).toEqual(
      expect.objectContaining({
        fieldType: 'tag_list',
        valueFormat: 'compact_tags',
        storagePath: 'attributes.members_summary',
        sortOrder: 110,
      }),
    );
    expect(getField(fields, 'relations_summary')).toEqual(
      expect.objectContaining({
        fieldType: 'tag_list',
        valueFormat: 'compact_tags',
        storagePath: 'attributes.relations_summary',
        sortOrder: 160,
      }),
    );
    expect(getField(fields, 'extras')).toEqual(
      expect.objectContaining({
        fieldType: 'short_text',
        storagePath: 'attributes.extras',
        sortOrder: 170,
      }),
    );
  });

  it('keeps the legacy seed module as a compatibility re-export', () => {
    expect(createLegacyStoryFactionSystemProfileFields()).toEqual(
      createStoryFactionSystemProfileFields(),
    );
    expect(createLegacySliceOfLifeFactionProfileFields()).toEqual(
      createSliceOfLifeFactionProfileFields(),
    );
  });
});
