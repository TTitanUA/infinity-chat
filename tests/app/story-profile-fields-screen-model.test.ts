import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import {
  buildProfileFieldSettings,
  createEmptyProfileFieldForm,
  createProfileFieldFormFromField,
  createProfileFieldFormWithFieldType,
  createProfileFieldKeySuggestion,
  describeDefaultVisibility,
  describeProfileFieldGenderScope,
  describeFieldType,
  describeProfileFieldValueFormat,
  fieldTypeOptions,
  getValueFormatOptionsForFieldType,
  getProfileFieldsErrorMessage,
  getProfileFieldsKindLabel,
  isProfileFieldKey,
  normalizeProfileFieldsKindId,
  sortProfileFields,
  validateNewProfileFieldForm,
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
      defaultVisibility: 'private',
      description: '',
      fieldType: 'tag_list',
      genderScope: 'all',
      group: '',
      includeInContext: true,
      isRequired: false,
      key: '',
      label: '',
      promptHint: '',
      settings: {
        numberMax: '',
        numberMin: '',
        numberStep: '',
        numberUnit: '',
        selectOptionsText: '',
        tagSeparator: '; ',
      },
      valueFormat: 'compact_tags',
    });
  });

  it('keeps value format and settings aligned with the selected field type', () => {
    const baseForm = {
      ...createEmptyProfileFieldForm(),
      valueFormat: 'compact_tags',
    };
    const selectForm = createProfileFieldFormWithFieldType(baseForm, 'select');
    const numberForm = createProfileFieldFormWithFieldType(baseForm, 'number');
    const textForm = createProfileFieldFormWithFieldType(baseForm, 'short_text');

    expect(selectForm).toMatchObject({ fieldType: 'select', valueFormat: 'enum_one' });
    expect(numberForm).toMatchObject({ fieldType: 'number', valueFormat: 'number' });
    expect(textForm).toMatchObject({ fieldType: 'short_text', valueFormat: 'free_text' });
    expect(getValueFormatOptionsForFieldType('select').map((option) => option.value)).toEqual([
      'enum_one',
      'enum_many',
    ]);
    expect(getValueFormatOptionsForFieldType('tag_list').map((option) => option.value)).toEqual([
      'compact_tags',
      'sd_visual_tags',
    ]);
  });

  it('creates an editable form draft from an existing profile field', () => {
    expect(
      createProfileFieldFormFromField(
        profileField({
          defaultVisibility: 'private',
          description: 'Оценка внешней привлекательности персонажа.',
          fieldType: 'number',
          includeInContext: false,
          isRequired: true,
          genderScope: 'female',
          key: 'attractiveness_level',
          label: 'Уровень привлекательности',
          promptHint: 'Введите число от 1 до 10.',
          settings: {
            max: 10,
            min: 1,
            step: 1,
            unit: 'ур.',
          },
          valueFormat: 'number',
        }),
      ),
    ).toEqual({
      defaultVisibility: 'private',
      description: 'Оценка внешней привлекательности персонажа.',
      fieldType: 'number',
      genderScope: 'female',
      group: '',
      includeInContext: false,
      isRequired: true,
      key: 'attractiveness_level',
      label: 'Уровень привлекательности',
      promptHint: 'Введите число от 1 до 10.',
      settings: {
        numberMax: '10',
        numberMin: '1',
        numberStep: '1',
        numberUnit: 'ур.',
        selectOptionsText: '',
        tagSeparator: '; ',
      },
      valueFormat: 'number',
    });

    expect(
      createProfileFieldFormFromField(
        profileField({
          fieldType: 'select',
          settings: { options: ['Фехтование', 'Магия'] },
          valueFormat: 'enum_many',
        }),
      ).settings.selectOptionsText,
    ).toBe('Фехтование\nМагия');
  });

  it('reads an explicit settings.group (Ф3b) without applying the wiki default-key fallback', () => {
    expect(
      createProfileFieldFormFromField(
        profileField({ key: 'goals', settings: { separator: '; ', group: 'social' } }),
      ).group,
    ).toBe('social');
    // No explicit group -> '' (not the wiki's own key-based fallback, which lives in the shared
    // resolver, not in this form-editing model).
    expect(
      createProfileFieldFormFromField(profileField({ key: 'goals', settings: {} })).group,
    ).toBe('');
    // An invalid group value in settings is treated the same as absent.
    expect(
      createProfileFieldFormFromField(profileField({ settings: { group: 'bogus' } })).group,
    ).toBe('');
  });

  it('merges a chosen group into buildProfileFieldSettings regardless of fieldType', () => {
    const tagForm = { ...createEmptyProfileFieldForm(), group: 'inner' as const };
    const selectForm = {
      ...createProfileFieldFormWithFieldType(createEmptyProfileFieldForm(), 'select'),
      group: 'social' as const,
      settings: { ...createEmptyProfileFieldForm().settings, selectOptionsText: 'A' },
    };

    expect(buildProfileFieldSettings(tagForm)).toMatchObject({ group: 'inner' });
    expect(buildProfileFieldSettings(selectForm)).toEqual({ options: ['A'], group: 'social' });
    // No group chosen ('') -> settings carry no group key at all.
    expect(buildProfileFieldSettings(createEmptyProfileFieldForm())).not.toHaveProperty('group');
  });

  it('builds typed profile field settings and validates required type-specific values', () => {
    const selectForm = {
      ...createProfileFieldFormWithFieldType(createEmptyProfileFieldForm(), 'select'),
      key: 'combat_style',
      label: 'Боевой стиль',
      settings: {
        ...createEmptyProfileFieldForm().settings,
        selectOptionsText: 'Фехтование\nМагия\nФехтование',
      },
    };
    const numberForm = {
      ...createProfileFieldFormWithFieldType(createEmptyProfileFieldForm(), 'number'),
      key: 'power_level',
      label: 'Уровень силы',
      settings: {
        ...createEmptyProfileFieldForm().settings,
        numberMax: '10',
        numberMin: '1',
        numberStep: '0.5',
        numberUnit: 'ур.',
      },
    };
    const tagForm = {
      ...createEmptyProfileFieldForm(),
      key: 'personality',
      label: 'Характер',
      settings: {
        ...createEmptyProfileFieldForm().settings,
        tagSeparator: '|',
      },
    };

    expect(buildProfileFieldSettings(selectForm)).toEqual({
      options: ['Фехтование', 'Магия'],
    });
    expect(buildProfileFieldSettings(numberForm)).toEqual({
      max: 10,
      min: 1,
      step: 0.5,
      unit: 'ур.',
    });
    expect(buildProfileFieldSettings(tagForm)).toEqual({ separator: '|' });
    expect(
      validateNewProfileFieldForm({
        ...selectForm,
        settings: { ...selectForm.settings, selectOptionsText: '' },
      }),
    ).toBe('Добавьте хотя бы один вариант выбора.');
    expect(
      validateNewProfileFieldForm({
        ...numberForm,
        settings: { ...numberForm.settings, numberMin: '10', numberMax: '1' },
      }),
    ).toBe('Минимум не может быть больше максимума.');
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
    expect(describeProfileFieldGenderScope('all')).toBe('Все');
    expect(describeProfileFieldGenderScope('male')).toBe('Мужчина');
    expect(describeProfileFieldGenderScope('female')).toBe('Женщина');
    expect(describeDefaultVisibility('public')).toBe('Публичная');
    expect(describeDefaultVisibility('private')).toBe('Приватная');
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
    includeInContext: true,
    genderScope: 'all',
    defaultVisibility: 'public',
    isEnabled: true,
    promptHint: '',
    sortOrder: 10,
    settings: {},
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}
