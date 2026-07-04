import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import {
  applyLibraryTemplateGroupResolution,
  buildDeleteGroupConfirmText,
  buildFieldGroupOptions,
  buildProfileFieldSettings,
  countFieldsInGroup,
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
  PROFILE_FIELD_GROUP_NEW_VALUE,
  PROFILE_FIELD_GROUP_NONE_VALUE,
  resolveLibraryTemplateGroupOnPick,
  resolvePendingLibraryGroupTransferLabel,
  sortProfileFieldGroups,
  sortProfileFields,
  validateNewProfileFieldForm,
  valueFormatOptions,
} from '@features/story/story-profile-fields-screen-model';

type StoryProfileField = IpcResponse<'storyCodex:listProfileFields'>[number];
type StoryProfileFieldGroup = IpcResponse<'storyCodex:listProfileFieldGroups'>[number];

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
      newGroupLabel: '',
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
      newGroupLabel: '',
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

  it('reads settings.group as-is (data now, no per-kind dictionary validation)', () => {
    expect(
      createProfileFieldFormFromField(
        profileField({ key: 'goals', settings: { separator: '; ', group: 'social' } }),
      ).group,
    ).toBe('social');
    // No explicit group -> '' (falls into the wiki's virtual "Прочее" section, not a dictionary
    // key-based fallback — that resolver no longer exists).
    expect(
      createProfileFieldFormFromField(profileField({ key: 'goals', settings: {} })).group,
    ).toBe('');
    // A group key that is not part of ANY old dictionary is still read as-is — categories are
    // arbitrary project data now, not a validated union. The create screen is responsible for
    // flagging a key absent from the loaded project catalog (separate concern from this model).
    expect(
      createProfileFieldFormFromField(profileField({ settings: { group: 'bogus' } })).group,
    ).toBe('bogus');
  });

  it('merges a chosen group into buildProfileFieldSettings regardless of fieldType', () => {
    const tagForm = { ...createEmptyProfileFieldForm(), group: 'inner' };
    const selectForm = {
      ...createProfileFieldFormWithFieldType(createEmptyProfileFieldForm(), 'select'),
      group: 'social',
      settings: { ...createEmptyProfileFieldForm().settings, selectOptionsText: 'A' },
    };

    expect(buildProfileFieldSettings(tagForm)).toMatchObject({ group: 'inner' });
    expect(buildProfileFieldSettings(selectForm)).toEqual({ options: ['A'], group: 'social' });
    // No group chosen ('') -> settings carry no group key at all.
    expect(buildProfileFieldSettings(createEmptyProfileFieldForm())).not.toHaveProperty('group');
    // '__new__' left unresolved (defensive: the screen must resolve it before calling this
    // function) is treated the same as no group — never written as a literal group key.
    expect(
      buildProfileFieldSettings({
        ...createEmptyProfileFieldForm(),
        group: PROFILE_FIELD_GROUP_NEW_VALUE,
      }),
    ).not.toHaveProperty('group');
  });

  describe('buildFieldGroupOptions', () => {
    it('always includes "none" and "new category" alongside the supplied catalog', () => {
      const options = buildFieldGroupOptions([
        { key: 'gear', label: 'Снаряжение' },
        { key: 'notes', label: 'Заметки' },
      ]);

      expect(options).toEqual([
        { label: 'Без категории (Прочее)', value: PROFILE_FIELD_GROUP_NONE_VALUE },
        { label: 'Снаряжение', value: 'gear' },
        { label: 'Заметки', value: 'notes' },
        { label: '+ Новая категория…', value: PROFILE_FIELD_GROUP_NEW_VALUE },
      ]);
    });

    it('still returns "none"/"new" for an empty catalog', () => {
      expect(buildFieldGroupOptions([])).toEqual([
        { label: 'Без категории (Прочее)', value: PROFILE_FIELD_GROUP_NONE_VALUE },
        { label: '+ Новая категория…', value: PROFILE_FIELD_GROUP_NEW_VALUE },
      ]);
    });
  });

  describe('sortProfileFieldGroups', () => {
    it('sorts by sortOrder, then by key for ties', () => {
      const groups = [
        profileFieldGroup({ id: 'g-notes', key: 'notes', sortOrder: 40 }),
        profileFieldGroup({ id: 'g-appearance', key: 'appearance', sortOrder: 10 }),
        profileFieldGroup({ id: 'g-z-tie', key: 'z_tie', sortOrder: 20 }),
        profileFieldGroup({ id: 'g-a-tie', key: 'a_tie', sortOrder: 20 }),
      ];

      expect(sortProfileFieldGroups(groups).map((group) => group.id)).toEqual([
        'g-appearance',
        'g-a-tie',
        'g-z-tie',
        'g-notes',
      ]);
    });

    it('does not mutate the input array', () => {
      const groups = [
        profileFieldGroup({ id: 'g-notes', sortOrder: 40 }),
        profileFieldGroup({ id: 'g-appearance', sortOrder: 10 }),
      ];
      const original = [...groups];

      sortProfileFieldGroups(groups);

      expect(groups).toEqual(original);
    });
  });

  describe('countFieldsInGroup', () => {
    it('counts only fields whose settings.group matches the given key', () => {
      const fields = [
        profileField({ id: 'field-1', settings: { group: 'gear' } }),
        profileField({ id: 'field-2', settings: { group: 'gear' } }),
        profileField({ id: 'field-3', settings: { group: 'notes' } }),
        profileField({ id: 'field-4', settings: {} }),
      ];

      expect(countFieldsInGroup(fields, 'gear')).toBe(2);
      expect(countFieldsInGroup(fields, 'notes')).toBe(1);
      expect(countFieldsInGroup(fields, 'unknown')).toBe(0);
    });
  });

  describe('buildDeleteGroupConfirmText', () => {
    it('mentions the category label and the field count', () => {
      expect(buildDeleteGroupConfirmText({ label: 'Снаряжение', fieldCount: 3 })).toBe(
        'Удалить категорию «Снаряжение»? Поля (3) перейдут в «Прочее».',
      );
    });

    it('still renders a sentence when the field count is zero', () => {
      expect(buildDeleteGroupConfirmText({ label: 'Магия', fieldCount: 0 })).toBe(
        'Удалить категорию «Магия»? Поля (0) перейдут в «Прочее».',
      );
    });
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

  it('requires a non-empty newGroupLabel when group is "+ Новая категория…"', () => {
    const baseForm = {
      ...createEmptyProfileFieldForm(),
      key: 'combat_style',
      label: 'Боевой стиль',
      group: PROFILE_FIELD_GROUP_NEW_VALUE,
    };

    expect(validateNewProfileFieldForm({ ...baseForm, newGroupLabel: '' })).toBe(
      'Укажите название новой категории.',
    );
    expect(validateNewProfileFieldForm({ ...baseForm, newGroupLabel: '   ' })).toBe(
      'Укажите название новой категории.',
    );
    expect(validateNewProfileFieldForm({ ...baseForm, newGroupLabel: 'Снаряжение' })).toBeNull();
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

  // Перенос категории при добавлении шаблона в проект (ТЗ п.7): шаблон несёт ГЛОБАЛЬНЫЙ groupKey,
  // которого обычно нет в проектном справочнике — resolveLibraryTemplateGroupOnPick решает, что с
  // ним делать ДО того, как пользователь увидит форму.
  describe('resolveLibraryTemplateGroupOnPick', () => {
    const projectGroups = [
      { key: 'appearance', label: 'Облик' },
      { key: 'g_project_custom', label: 'Инвентарь' },
    ];
    const globalGroups = [
      { key: 'appearance', label: 'Облик' },
      { key: 'g_lib_custom', label: 'Инвентарь' },
      { key: 'g_lib_unmatched', label: 'Магия' },
    ];

    it('leaves the key as-is when it is already valid for the project (including "none")', () => {
      expect(
        resolveLibraryTemplateGroupOnPick({
          templateGroupKey: 'appearance',
          projectGroups,
          globalGroups,
        }),
      ).toEqual({ kind: 'asIs', groupKey: 'appearance' });
      expect(
        resolveLibraryTemplateGroupOnPick({
          templateGroupKey: PROFILE_FIELD_GROUP_NONE_VALUE,
          projectGroups,
          globalGroups,
        }),
      ).toEqual({ kind: 'asIs', groupKey: PROFILE_FIELD_GROUP_NONE_VALUE });
    });

    it('matches an unknown global key to an existing project group by label (case/locale-insensitive)', () => {
      expect(
        resolveLibraryTemplateGroupOnPick({
          templateGroupKey: 'g_lib_custom',
          projectGroups,
          globalGroups,
        }),
      ).toEqual({ kind: 'matchedProjectGroup', groupKey: 'g_project_custom' });
    });

    it('flags a pending transfer when the global label has no project match', () => {
      expect(
        resolveLibraryTemplateGroupOnPick({
          templateGroupKey: 'g_lib_unmatched',
          projectGroups,
          globalGroups,
        }),
      ).toEqual({ kind: 'pendingTransfer', groupKey: 'g_lib_unmatched', label: 'Магия' });
    });

    it('degrades to as-is when the global catalog is unavailable (null) or the key is unknown to it', () => {
      expect(
        resolveLibraryTemplateGroupOnPick({
          templateGroupKey: 'g_legacy_key',
          projectGroups,
          globalGroups: null,
        }),
      ).toEqual({ kind: 'asIs', groupKey: 'g_legacy_key' });
      expect(
        resolveLibraryTemplateGroupOnPick({
          templateGroupKey: 'g_legacy_key',
          projectGroups,
          globalGroups,
        }),
      ).toEqual({ kind: 'asIs', groupKey: 'g_legacy_key' });
    });
  });

  describe('applyLibraryTemplateGroupResolution', () => {
    it('substitutes the matched project key and clears any stale newGroupLabel', () => {
      const form = { ...createEmptyProfileFieldForm(), group: 'g_lib_custom', newGroupLabel: 'stale' };

      expect(
        applyLibraryTemplateGroupResolution(form, {
          kind: 'matchedProjectGroup',
          groupKey: 'g_project_custom',
        }),
      ).toMatchObject({ group: 'g_project_custom', newGroupLabel: '' });
    });

    it('keeps the global key and stashes the label for a pending transfer', () => {
      const form = { ...createEmptyProfileFieldForm(), group: PROFILE_FIELD_GROUP_NONE_VALUE };

      expect(
        applyLibraryTemplateGroupResolution(form, {
          kind: 'pendingTransfer',
          groupKey: 'g_lib_unmatched',
          label: 'Магия',
        }),
      ).toMatchObject({ group: 'g_lib_unmatched', newGroupLabel: 'Магия' });
    });

    it('leaves the form untouched for asIs', () => {
      const form = { ...createEmptyProfileFieldForm(), group: 'g_legacy_key' };

      expect(applyLibraryTemplateGroupResolution(form, { kind: 'asIs', groupKey: 'g_legacy_key' })).toBe(
        form,
      );
    });
  });

  describe('resolvePendingLibraryGroupTransferLabel', () => {
    const projectGroups = [{ key: 'appearance', label: 'Облик' }];

    it('returns the stashed label for an unresolved non-project key with a known label', () => {
      const form = {
        ...createEmptyProfileFieldForm(),
        group: 'g_lib_unmatched',
        newGroupLabel: 'Магия',
      };

      expect(resolvePendingLibraryGroupTransferLabel(form, projectGroups)).toBe('Магия');
    });

    it('returns null once the key is already a known project group', () => {
      const form = {
        ...createEmptyProfileFieldForm(),
        group: 'appearance',
        newGroupLabel: 'Магия',
      };

      expect(resolvePendingLibraryGroupTransferLabel(form, projectGroups)).toBeNull();
    });

    it('returns null for "none", for the explicit "__new__" sentinel, and for an empty label', () => {
      expect(
        resolvePendingLibraryGroupTransferLabel(
          { ...createEmptyProfileFieldForm(), group: PROFILE_FIELD_GROUP_NONE_VALUE },
          projectGroups,
        ),
      ).toBeNull();
      expect(
        resolvePendingLibraryGroupTransferLabel(
          {
            ...createEmptyProfileFieldForm(),
            group: PROFILE_FIELD_GROUP_NEW_VALUE,
            newGroupLabel: 'Новая',
          },
          projectGroups,
        ),
      ).toBeNull();
      expect(
        resolvePendingLibraryGroupTransferLabel(
          { ...createEmptyProfileFieldForm(), group: 'g_lib_unmatched', newGroupLabel: '  ' },
          projectGroups,
        ),
      ).toBeNull();
    });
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

function profileFieldGroup(
  overrides: Partial<StoryProfileFieldGroup> = {},
): StoryProfileFieldGroup {
  return {
    id: 'group-1',
    projectId: 'project-1',
    kindId: 'character',
    key: 'notes',
    label: 'Заметки',
    sortOrder: 40,
    isSystem: false,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}
