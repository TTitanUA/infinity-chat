// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  createSliceOfLifeCanonProfileFields,
  createStoryCanonSystemProfileFields,
} from '@main/story/story-profile-field-seeds-canon';
import {
  createSliceOfLifeCanonProfileFields as createLegacySliceOfLifeCanonProfileFields,
  createStoryCanonSystemProfileFields as createLegacyStoryCanonSystemProfileFields,
} from '@main/story/story-profile-field-seeds';

function getField(
  fields: readonly ReturnType<typeof createSliceOfLifeCanonProfileFields>[number][],
  key: string,
) {
  const field = fields.find((candidate) => candidate.key === key);

  expect(field).toBeDefined();

  return field;
}

describe('story profile field canon seeds', () => {
  it('keeps required canon system fields first and rule-scoped', () => {
    const fields = createStoryCanonSystemProfileFields();

    expect(fields.map((field) => field.key)).toEqual(['label', 'name']);
    expect(fields.every((field) => field.kindId === 'rule')).toBe(true);
    expect(fields.every((field) => field.isSystem)).toBe(true);
    expect(fields.map((field) => field.sortOrder)).toEqual([10, 20]);
  });

  it('keeps slice-of-life canon fields and status metadata intact', () => {
    const fields = createSliceOfLifeCanonProfileFields();

    expect(fields.map((field) => field.key)).toEqual([
      'label',
      'name',
      'fact',
      'status',
      'scope',
      'source',
      'implications',
      'contradictions',
      'extras',
    ]);
    expect(fields.every((field) => field.kindId === 'rule')).toBe(true);

    expect(getField(fields, 'status')).toEqual(
      expect.objectContaining({
        fieldType: 'select',
        valueFormat: 'enum_one',
        storagePath: 'attributes.status',
        settings: { options: ['принято', 'секрет', 'гипотеза', 'отклонено'] },
      }),
    );
    expect(getField(fields, 'implications')).toEqual(
      expect.objectContaining({
        fieldType: 'tag_list',
        valueFormat: 'compact_tags',
        storagePath: 'attributes.implications',
        sortOrder: 140,
      }),
    );
    expect(getField(fields, 'extras')).toEqual(
      expect.objectContaining({
        fieldType: 'short_text',
        storagePath: 'attributes.extras',
        sortOrder: 160,
      }),
    );
  });

  it('keeps the legacy seed module as a compatibility re-export', () => {
    expect(createLegacyStoryCanonSystemProfileFields()).toEqual(
      createStoryCanonSystemProfileFields(),
    );
    expect(createLegacySliceOfLifeCanonProfileFields()).toEqual(
      createSliceOfLifeCanonProfileFields(),
    );
  });
});
