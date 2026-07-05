// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  createSliceOfLifeItemProfileFields,
  createStoryItemSystemProfileFields,
} from '@main/story/story-profile-field-seeds-item';
import {
  createSliceOfLifeItemProfileFields as createLegacySliceOfLifeItemProfileFields,
  createStoryItemSystemProfileFields as createLegacyStoryItemSystemProfileFields,
} from '@main/story/story-profile-field-seeds';

function getField(
  fields: readonly ReturnType<typeof createSliceOfLifeItemProfileFields>[number][],
  key: string,
) {
  const field = fields.find((candidate) => candidate.key === key);

  expect(field).toBeDefined();

  return field;
}

describe('story profile field item seeds', () => {
  it('keeps required item system fields first and item-scoped', () => {
    const fields = createStoryItemSystemProfileFields();

    expect(fields.map((field) => field.key)).toEqual(['label', 'name']);
    expect(fields.every((field) => field.kindId === 'item')).toBe(true);
    expect(fields.every((field) => field.isSystem)).toBe(true);
    expect(fields.map((field) => field.sortOrder)).toEqual([10, 20]);
  });

  it('keeps slice-of-life item fields with explicit wiki groups', () => {
    const fields = createSliceOfLifeItemProfileFields();

    expect(fields.map((field) => field.key)).toEqual([
      'label',
      'name',
      'type',
      'description',
      'purpose',
      'properties',
      'material',
      'owner',
      'extras',
    ]);
    expect(fields.every((field) => field.kindId === 'item')).toBe(true);

    expect(getField(fields, 'type')).toEqual(
      expect.objectContaining({
        fieldType: 'tag_list',
        valueFormat: 'compact_tags',
        storagePath: 'attributes.type',
        settings: { separator: '; ', group: 'core' },
      }),
    );
    expect(getField(fields, 'properties')).toEqual(
      expect.objectContaining({
        fieldType: 'tag_list',
        valueFormat: 'compact_tags',
        storagePath: 'attributes.properties',
        settings: { separator: '; ', group: 'traits' },
      }),
    );
    expect(getField(fields, 'owner')).toEqual(
      expect.objectContaining({
        fieldType: 'short_text',
        storagePath: 'attributes.owner',
        settings: { group: 'story' },
      }),
    );
    // Каждое пользовательское поле несёт явную group в settings — не полагаемся на фолбэк клиента.
    expect(getField(fields, 'description').settings).toEqual({ group: 'core' });
    expect(getField(fields, 'purpose').settings).toEqual({ group: 'core' });
    expect(getField(fields, 'material').settings).toEqual({ separator: '; ', group: 'traits' });
    expect(getField(fields, 'extras').settings).toEqual({ group: 'notes' });
  });

  it('keeps the aggregated seed module as a compatibility re-export', () => {
    expect(createLegacyStoryItemSystemProfileFields()).toEqual(
      createStoryItemSystemProfileFields(),
    );
    expect(createLegacySliceOfLifeItemProfileFields()).toEqual(
      createSliceOfLifeItemProfileFields(),
    );
  });
});
