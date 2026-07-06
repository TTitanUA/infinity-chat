// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  createSliceOfLifeSpeciesProfileFields,
  createStorySpeciesSystemProfileFields,
} from '@main/story/story-profile-field-seeds-species';
import {
  createSliceOfLifeSpeciesProfileFields as createLegacySliceOfLifeSpeciesProfileFields,
  createStorySpeciesSystemProfileFields as createLegacyStorySpeciesSystemProfileFields,
} from '@main/story/story-profile-field-seeds';

function getField(
  fields: readonly ReturnType<typeof createSliceOfLifeSpeciesProfileFields>[number][],
  key: string,
) {
  const field = fields.find((candidate) => candidate.key === key);

  expect(field).toBeDefined();

  return field;
}

describe('story profile field species seeds', () => {
  it('keeps required species system fields first and species-scoped', () => {
    const fields = createStorySpeciesSystemProfileFields();

    expect(fields.map((field) => field.key)).toEqual(['label', 'name']);
    expect(fields.every((field) => field.kindId === 'species')).toBe(true);
    expect(fields.every((field) => field.isSystem)).toBe(true);
    expect(fields.map((field) => field.sortOrder)).toEqual([10, 20]);
  });

  it('keeps slice-of-life species fields with explicit wiki groups', () => {
    const fields = createSliceOfLifeSpeciesProfileFields();

    expect(fields.map((field) => field.key)).toEqual([
      'label',
      'name',
      'description',
      'appearance',
      'abilities',
      'society',
      'notes',
    ]);
    expect(fields.every((field) => field.kindId === 'species')).toBe(true);

    expect(getField(fields, 'abilities')).toEqual(
      expect.objectContaining({
        fieldType: 'tag_list',
        valueFormat: 'compact_tags',
        storagePath: 'attributes.abilities',
        settings: { separator: '; ', group: 'traits' },
      }),
    );
    expect(getField(fields, 'appearance')).toEqual(
      expect.objectContaining({
        fieldType: 'short_text',
        storagePath: 'attributes.appearance',
        settings: { group: 'traits' },
      }),
    );
    // Каждое пользовательское поле несёт явную group в settings — не полагаемся на фолбэк клиента.
    expect(getField(fields, 'description').settings).toEqual({ group: 'core' });
    expect(getField(fields, 'society').settings).toEqual({ group: 'traits' });
    expect(getField(fields, 'notes').settings).toEqual({ group: 'notes' });
  });

  it('keeps the aggregated seed module as a compatibility re-export', () => {
    expect(createLegacyStorySpeciesSystemProfileFields()).toEqual(
      createStorySpeciesSystemProfileFields(),
    );
    expect(createLegacySliceOfLifeSpeciesProfileFields()).toEqual(
      createSliceOfLifeSpeciesProfileFields(),
    );
  });
});
