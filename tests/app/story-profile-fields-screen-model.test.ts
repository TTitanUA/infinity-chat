import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import {
  createEmptyProfileFieldForm,
  createProfileFieldKeySuggestion,
  describeFieldType,
  describeProfileFieldValueFormat,
  fieldTypeOptions,
  getProfileFieldsErrorMessage,
  getProfileFieldsKindLabel,
  isProfileFieldKey,
  normalizeProfileFieldsKindId,
  sortProfileFields,
  valueFormatOptions,
} from '@features/story/story-profile-fields-screen-model';

type StoryProfileField = IpcResponse<'storyCodex:listProfileFields'>[number];

const timestamp = '2026-06-08T14:00:00.000Z';

describe('story profile fields screen model', () => {
  it('normalizes profile field kind ids and resolves display labels', () => {
    expect(normalizeProfileFieldsKindId('character')).toBe('character');
    expect(normalizeProfileFieldsKindId('faction')).toBe('faction');
    expect(normalizeProfileFieldsKindId('unknown-kind')).toBeNull();
    expect(getProfileFieldsKindLabel('character')).toBe('Персонажи');
    expect(getProfileFieldsKindLabel('quest')).toBe('Линии истории');
    expect(getProfileFieldsKindLabel(null)).toBe('Сущности');
  });

  it('builds a default custom profile field draft', () => {
    expect(createEmptyProfileFieldForm()).toEqual({
      aiEditable: true,
      description: '',
      fieldType: 'tag_list',
      includeInContext: true,
      isRequired: false,
      key: '',
      label: '',
      promptHint: '',
      valueFormat: 'compact_tags',
    });
  });

  it('suggests latin snake case keys and validates profile field keys', () => {
    expect(createProfileFieldKeySuggestion('Боевой стиль')).toBe('boevoi_stil');
    expect(createProfileFieldKeySuggestion('  AI mood / tags  ')).toBe('ai_mood_tags');
    expect(createProfileFieldKeySuggestion('123')).toBe('custom_field');
    expect(isProfileFieldKey('combat_style')).toBe(true);
    expect(isProfileFieldKey('CombatStyle')).toBe(false);
    expect(isProfileFieldKey('1_combat_style')).toBe(false);
  });

  it('sorts profile fields by sort order', () => {
    expect(
      sortProfileFields([
        profileField({ id: 'late', key: 'late', sortOrder: 30 }),
        profileField({ id: 'early', key: 'early', sortOrder: 10 }),
        profileField({ id: 'middle', key: 'middle', sortOrder: 20 }),
      ]).map((field) => field.id),
    ).toEqual(['early', 'middle', 'late']);
  });

  it('describes field types, value formats and errors for the screen UI', () => {
    expect(fieldTypeOptions.map((option) => option.value)).toEqual([
      'short_text',
      'tag_list',
      'number',
      'select',
    ]);
    expect(valueFormatOptions.map((option) => option.value)).toContain('compact_tags');
    expect(describeFieldType('short_text')).toBe('короткий текст');
    expect(describeFieldType('select')).toBe('выбор');
    expect(describeProfileFieldValueFormat('sd_visual_tags')).toBe('SD visual');
    expect(describeProfileFieldValueFormat('range')).toBe('диапазон');
    expect(getProfileFieldsErrorMessage(new Error('Нет доступа.'))).toBe('Нет доступа.');
    expect(getProfileFieldsErrorMessage('plain failure')).toBe('Не удалось обновить поле профиля.');
  });
});

function profileField(overrides: Partial<StoryProfileField> = {}): StoryProfileField {
  return {
    id: 'field-1',
    projectId: 'project-1',
    kindId: 'character',
    key: 'role',
    label: 'role',
    description: '',
    storagePath: 'attributes.role',
    fieldType: 'tag_list',
    valueFormat: 'compact_tags',
    isSystem: false,
    isRequired: false,
    aiEditable: true,
    includeInContext: true,
    isEnabled: true,
    promptHint: '',
    sortOrder: 10,
    settings: {},
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}
