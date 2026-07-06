// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  createSliceOfLifeMagicSystemProfileFields,
  createStoryMagicSystemSystemProfileFields,
} from '@main/story/story-profile-field-seeds-magic-system';
import {
  createSliceOfLifeMagicSystemProfileFields as createLegacySliceOfLifeMagicSystemProfileFields,
  createStoryMagicSystemSystemProfileFields as createLegacyStoryMagicSystemSystemProfileFields,
} from '@main/story/story-profile-field-seeds';

function getField(
  fields: readonly ReturnType<typeof createSliceOfLifeMagicSystemProfileFields>[number][],
  key: string,
) {
  const field = fields.find((candidate) => candidate.key === key);

  expect(field).toBeDefined();

  return field;
}

describe('story profile field magic-system seeds', () => {
  it('keeps required magic-system system fields first and magic-system-scoped', () => {
    const fields = createStoryMagicSystemSystemProfileFields();

    expect(fields.map((field) => field.key)).toEqual(['label', 'name']);
    expect(fields.every((field) => field.kindId === 'magic-system')).toBe(true);
    expect(fields.every((field) => field.isSystem)).toBe(true);
    expect(fields.map((field) => field.sortOrder)).toEqual([10, 20]);
  });

  it('keeps slice-of-life magic-system fields with explicit wiki groups', () => {
    const fields = createSliceOfLifeMagicSystemProfileFields();

    expect(fields.map((field) => field.key)).toEqual([
      'label',
      'name',
      'description',
      'source',
      'rules',
      'limits',
      'cost',
      'notes',
    ]);
    expect(fields.every((field) => field.kindId === 'magic-system')).toBe(true);

    expect(getField(fields, 'rules')).toEqual(
      expect.objectContaining({
        fieldType: 'tag_list',
        valueFormat: 'compact_tags',
        storagePath: 'attributes.rules',
        settings: { separator: '; ', group: 'rules' },
      }),
    );
    expect(getField(fields, 'limits')).toEqual(
      expect.objectContaining({
        fieldType: 'tag_list',
        valueFormat: 'compact_tags',
        storagePath: 'attributes.limits',
        settings: { separator: '; ', group: 'rules' },
      }),
    );
    // Каждое пользовательское поле несёт явную group в settings — не полагаемся на фолбэк клиента.
    expect(getField(fields, 'description').settings).toEqual({ group: 'core' });
    expect(getField(fields, 'source').settings).toEqual({ group: 'core' });
    expect(getField(fields, 'cost').settings).toEqual({ group: 'rules' });
    expect(getField(fields, 'notes').settings).toEqual({ group: 'notes' });
  });

  it('keeps the aggregated seed module as a compatibility re-export', () => {
    expect(createLegacyStoryMagicSystemSystemProfileFields()).toEqual(
      createStoryMagicSystemSystemProfileFields(),
    );
    expect(createLegacySliceOfLifeMagicSystemProfileFields()).toEqual(
      createSliceOfLifeMagicSystemProfileFields(),
    );
  });
});
