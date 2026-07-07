// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  createSliceOfLifeCharacterProfileFields,
  createStoryCharacterSystemProfileFields,
} from '@main/story/story-profile-field-seeds-character';
import {
  createSliceOfLifeCharacterProfileFields as createLegacySliceOfLifeCharacterProfileFields,
  createStoryCharacterSystemProfileFields as createLegacyStoryCharacterSystemProfileFields,
} from '@main/story/story-profile-field-seeds';

function getField(
  fields: readonly ReturnType<typeof createSliceOfLifeCharacterProfileFields>[number][],
  key: string,
) {
  const field = fields.find((candidate) => candidate.key === key);

  expect(field).toBeDefined();

  return field;
}

describe('story profile field character seeds', () => {
  it('keeps required character system fields first and character-scoped', () => {
    const fields = createStoryCharacterSystemProfileFields();

    expect(fields.map((field) => field.key)).toEqual(['label', 'name', 'age', 'gender']);
    expect(fields.every((field) => field.kindId === 'character')).toBe(true);
    expect(fields.every((field) => field.isSystem)).toBe(true);
    expect(fields.map((field) => field.sortOrder)).toEqual([10, 20, 30, 40]);
  });

  it('keeps slice-of-life character fields and visual/profile metadata intact', () => {
    const fields = createSliceOfLifeCharacterProfileFields();

    expect(fields.map((field) => field.key)).toEqual([
      'label',
      'name',
      'age',
      'gender',
      'appearance',
      'clothing',
      'personality',
      'manners',
      'role',
      'goals',
      'boundaries',
      'fears',
      'extras',
    ]);
    expect(fields.every((field) => field.kindId === 'character')).toBe(true);

    expect(getField(fields, 'boundaries')).toEqual(
      expect.objectContaining({
        fieldType: 'tag_list',
        valueFormat: 'compact_tags',
        storagePath: 'attributes.boundaries',
        defaultVisibility: 'private',
        sortOrder: 155,
        settings: { separator: '; ', group: 'inner' },
      }),
    );

    expect(getField(fields, 'gender')).toEqual(
      expect.objectContaining({
        fieldType: 'select',
        valueFormat: 'enum_one',
        storagePath: 'attributes.gender',
        settings: { options: ['Мужчина', 'Женщина', 'Оно'] },
      }),
    );
    expect(getField(fields, 'appearance')).toEqual(
      expect.objectContaining({
        fieldType: 'tag_list',
        valueFormat: 'sd_visual_tags',
        storagePath: 'attributes.appearance',
        includeInContext: true,
        settings: { separator: '; ', group: 'appearance' },
      }),
    );
    expect(getField(fields, 'extras')).toEqual(
      expect.objectContaining({
        fieldType: 'short_text',
        storagePath: 'attributes.extras',
        sortOrder: 180,
        settings: { group: 'notes' },
      }),
    );
  });

  it('tags every slice-of-life field with a wiki field group (Ф3b)', () => {
    const fields = createSliceOfLifeCharacterProfileFields();
    const groupByKey = Object.fromEntries(
      fields.map((field) => [
        field.key,
        (field.settings as { readonly group?: unknown } | undefined)?.group,
      ]),
    );

    // Системные поля (label/name/age/gender) уходят в лид вики, а не в секции — группы не несут.
    expect(groupByKey.label).toBeUndefined();
    expect(groupByKey.name).toBeUndefined();
    expect(groupByKey.age).toBeUndefined();
    expect(groupByKey.gender).toBeUndefined();

    expect(groupByKey).toMatchObject({
      appearance: 'appearance',
      clothing: 'appearance',
      personality: 'inner',
      manners: 'inner',
      role: 'social',
      goals: 'inner',
      boundaries: 'inner',
      fears: 'inner',
      extras: 'notes',
    });
  });

  it('keeps the legacy seed module as a compatibility re-export', () => {
    expect(createLegacyStoryCharacterSystemProfileFields()).toEqual(
      createStoryCharacterSystemProfileFields(),
    );
    expect(createLegacySliceOfLifeCharacterProfileFields()).toEqual(
      createSliceOfLifeCharacterProfileFields(),
    );
  });
});
