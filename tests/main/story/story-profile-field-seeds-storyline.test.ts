// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  createSliceOfLifeStorylineProfileFields,
  createStoryStorylineSystemProfileFields,
} from '@main/story/story-profile-field-seeds-storyline';
import {
  createSliceOfLifeStorylineProfileFields as createLegacySliceOfLifeStorylineProfileFields,
  createStoryStorylineSystemProfileFields as createLegacyStoryStorylineSystemProfileFields,
} from '@main/story/story-profile-field-seeds';

function getField(
  fields: readonly ReturnType<typeof createSliceOfLifeStorylineProfileFields>[number][],
  key: string,
) {
  const field = fields.find((candidate) => candidate.key === key);

  expect(field).toBeDefined();

  return field;
}

describe('story profile field storyline seeds', () => {
  it('keeps required storyline system fields first and quest-scoped', () => {
    const fields = createStoryStorylineSystemProfileFields();

    expect(fields.map((field) => field.key)).toEqual(['label', 'name']);
    expect(fields.every((field) => field.kindId === 'quest')).toBe(true);
    expect(fields.every((field) => field.isSystem)).toBe(true);
    expect(fields.map((field) => field.sortOrder)).toEqual([10, 20]);
  });

  it('keeps slice-of-life storyline fields and planning metadata intact', () => {
    const fields = createSliceOfLifeStorylineProfileFields();

    expect(fields.map((field) => field.key)).toEqual([
      'label',
      'name',
      'dramatic_question',
      'engine',
      'stakes',
      'entry_point',
      'beats',
      'resolution_options',
      'related_entities',
      'state',
      'extras',
    ]);
    expect(fields.every((field) => field.kindId === 'quest')).toBe(true);

    expect(getField(fields, 'dramatic_question')).toEqual(
      expect.objectContaining({
        fieldType: 'short_text',
        valueFormat: 'free_text',
        storagePath: 'attributes.dramatic_question',
        sortOrder: 100,
        settings: { group: 'core' },
      }),
    );
    expect(getField(fields, 'beats')).toEqual(
      expect.objectContaining({
        fieldType: 'tag_list',
        valueFormat: 'compact_tags',
        storagePath: 'attributes.beats',
        sortOrder: 140,
        settings: { separator: '; ', group: 'development' },
      }),
    );
    expect(getField(fields, 'state')).toEqual(
      expect.objectContaining({
        fieldType: 'select',
        valueFormat: 'enum_one',
        storagePath: 'attributes.state',
        settings: {
          options: ['черновик', 'активна', 'пауза', 'закрыта', 'спорная'],
          group: 'core',
        },
      }),
    );
    // Каждое пользовательское поле несёт явную group в settings (Ф3d) — не полагаемся только на
    // фолбэк-резолвер клиента.
    expect(getField(fields, 'engine').settings).toEqual({ separator: '; ', group: 'core' });
    expect(getField(fields, 'stakes').settings).toEqual({ separator: '; ', group: 'core' });
    expect(getField(fields, 'entry_point').settings).toEqual({ group: 'development' });
    expect(getField(fields, 'resolution_options').settings).toEqual({
      separator: '; ',
      group: 'development',
    });
    expect(getField(fields, 'related_entities').settings).toEqual({
      separator: '; ',
      group: 'notes',
    });
    expect(getField(fields, 'extras').settings).toEqual({ group: 'notes' });
  });

  it('keeps the legacy seed module as a compatibility re-export', () => {
    expect(createLegacyStoryStorylineSystemProfileFields()).toEqual(
      createStoryStorylineSystemProfileFields(),
    );
    expect(createLegacySliceOfLifeStorylineProfileFields()).toEqual(
      createSliceOfLifeStorylineProfileFields(),
    );
  });
});
