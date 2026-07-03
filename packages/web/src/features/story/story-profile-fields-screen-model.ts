import type { IpcResponse } from '@shared/ipc';
import { storyEntityKindIdSchema, type StoryEntityKindId } from '@shared/story-codex';
import {
  getStoryProfileFieldGroups,
  type StoryProfileFieldGroupKey,
} from '@shared/story-profile-field-groups';

export type StoryProfileField = IpcResponse<'storyCodex:listProfileFields'>[number];

export type NewProfileFieldSettingsForm = {
  readonly numberMax: string;
  readonly numberMin: string;
  readonly numberStep: string;
  readonly numberUnit: string;
  readonly selectOptionsText: string;
  readonly tagSeparator: string;
};

export type NewProfileFieldForm = {
  readonly defaultVisibility: StoryProfileField['defaultVisibility'];
  readonly description: string;
  readonly fieldType: StoryProfileField['fieldType'];
  readonly genderScope: StoryProfileField['genderScope'];
  // Группа вики-документа (Ф3b character; Ф3c location/faction); '' = не задано явно — вики
  // применит собственный фолбэк по ключу (resolveStoryProfileFieldGroup). Не часть settings-подформы
  // ниже: это ортогонально fieldType, а settings-подформа завязана на тип поля.
  readonly group: StoryProfileFieldGroupKey | '';
  readonly includeInContext: boolean;
  readonly isRequired: boolean;
  readonly key: string;
  readonly label: string;
  readonly promptHint: string;
  readonly settings: NewProfileFieldSettingsForm;
  readonly valueFormat: StoryProfileField['valueFormat'];
};

export const fieldTypeOptions = [
  { label: 'Короткий текст', value: 'short_text' },
  { label: 'Список тегов', value: 'tag_list' },
  { label: 'Число', value: 'number' },
  { label: 'Выбор', value: 'select' },
] satisfies readonly { readonly label: string; readonly value: StoryProfileField['fieldType'] }[];

export const valueFormatOptions = [
  { label: 'Свободный текст', value: 'free_text' },
  { label: 'SD visual tags', value: 'sd_visual_tags' },
  { label: 'Compact tags', value: 'compact_tags' },
  { label: 'Диапазон', value: 'range' },
  { label: 'Число', value: 'number' },
  { label: 'Один вариант', value: 'enum_one' },
  { label: 'Несколько вариантов', value: 'enum_many' },
] satisfies readonly {
  readonly label: string;
  readonly value: StoryProfileField['valueFormat'];
}[];

export const genderScopeOptions = [
  { label: 'Все', value: 'all' },
  { label: 'Мужчина', value: 'male' },
  { label: 'Женщина', value: 'female' },
] satisfies readonly {
  readonly label: string;
  readonly value: StoryProfileField['genderScope'];
}[];

export const defaultVisibilityOptions = [
  { label: 'Публичная (видна другим)', value: 'public' },
  { label: 'Приватная (скрыта, пока не раскроют)', value: 'private' },
] satisfies readonly {
  readonly label: string;
  readonly value: StoryProfileField['defaultVisibility'];
}[];

/**
 * Опции селекта «Группа» на экране поля профиля (kindId ∈ {character, location, faction}, Ф3b
 * character + Ф3c location/faction): пустой вариант = не задано явно, вики резолвит группу по
 * своему фолбэку для этого вида (resolveStoryProfileFieldGroup). Словарь групп зависит от вида —
 * "Тип" у локации попадёт в другую секцию вики, чем "Тип" у группы (faction).
 */
export function getFieldGroupOptions(
  kindId: string,
): readonly { readonly label: string; readonly value: StoryProfileFieldGroupKey | '' }[] {
  return [
    { label: 'Авто (по умолчанию)', value: '' },
    ...getStoryProfileFieldGroups(kindId).map((group) => ({ label: group.label, value: group.key })),
  ];
}

const kindLabels: Record<StoryEntityKindId, string> = {
  character: 'Персонажи',
  faction: 'Группы',
  item: 'Предметы',
  location: 'Локации',
  'magic-system': 'Магия',
  quest: 'Линии истории',
  rule: 'Канон',
  species: 'Виды',
};

const profileFieldKeyPattern = /^[a-z][a-z0-9_]*$/u;

export function normalizeProfileFieldsKindId(value: string): StoryEntityKindId | null {
  const result = storyEntityKindIdSchema.safeParse(value);

  return result.success ? result.data : null;
}

export function getProfileFieldsKindLabel(kindId: StoryEntityKindId | null): string {
  return kindId === null ? 'Сущности' : kindLabels[kindId];
}

export function createEmptyProfileFieldForm(): NewProfileFieldForm {
  return {
    // Privacy-by-default (Ф7): новое поле создаётся приватным, автор открывает явно.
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
    settings: createEmptyProfileFieldSettingsForm(),
    valueFormat: 'compact_tags',
  };
}

export function createEmptyProfileFieldSettingsForm(): NewProfileFieldSettingsForm {
  return {
    numberMax: '',
    numberMin: '',
    numberStep: '',
    numberUnit: '',
    selectOptionsText: '',
    tagSeparator: '; ',
  };
}

export function createProfileFieldFormWithFieldType(
  form: NewProfileFieldForm,
  fieldType: StoryProfileField['fieldType'],
): NewProfileFieldForm {
  return {
    ...form,
    fieldType,
    valueFormat: getDefaultValueFormatForFieldType(fieldType),
  };
}

export function createProfileFieldFormFromField(field: StoryProfileField): NewProfileFieldForm {
  const settings = getProfileFieldSettingsObject(field.settings);
  let formSettings = createEmptyProfileFieldSettingsForm();

  if (field.fieldType === 'number') {
    formSettings = {
      ...formSettings,
      numberMax: stringifySettingValue(settings.max),
      numberMin: stringifySettingValue(settings.min),
      numberStep: stringifySettingValue(settings.step),
      numberUnit: stringifySettingValue(settings.unit),
    };
  }

  if (field.fieldType === 'select') {
    formSettings = {
      ...formSettings,
      selectOptionsText: Array.isArray(settings.options)
        ? settings.options
            .filter((option): option is string => typeof option === 'string')
            .join('\n')
        : '',
    };
  }

  if (field.fieldType === 'tag_list') {
    formSettings = {
      ...formSettings,
      tagSeparator:
        typeof settings.separator === 'string' && settings.separator.length > 0
          ? settings.separator
          : formSettings.tagSeparator,
    };
  }

  return {
    defaultVisibility: field.defaultVisibility,
    description: field.description,
    fieldType: field.fieldType,
    genderScope: field.genderScope,
    group: getExplicitFieldGroup(settings, field.kindId),
    includeInContext: field.includeInContext,
    isRequired: field.isRequired,
    key: field.key,
    label: field.label,
    promptHint: field.promptHint,
    settings: formSettings,
    valueFormat: field.valueFormat,
  };
}

/**
 * Явный `settings.group`, если это валидный ключ словаря группы ИМЕННО этого вида — БЕЗ фолбэка по
 * ключу поля. Форма должна отличать «явно задано» от «не задано» (пусто), иначе редактирование
 * системного/сидового поля без явной группы молча перезаписало бы фолбэк первым же сохранением.
 * Ключ группы чужого вида (например 'inner' у location) тоже считается «не задано».
 */
function getExplicitFieldGroup(
  settings: Record<string, unknown>,
  kindId: string,
): StoryProfileFieldGroupKey | '' {
  const candidate = settings.group;
  const validGroupKeys = new Set(getStoryProfileFieldGroups(kindId).map((group) => group.key));

  return typeof candidate === 'string' && validGroupKeys.has(candidate as StoryProfileFieldGroupKey)
    ? (candidate as StoryProfileFieldGroupKey)
    : '';
}

export function getDefaultValueFormatForFieldType(
  fieldType: StoryProfileField['fieldType'],
): StoryProfileField['valueFormat'] {
  if (fieldType === 'short_text') {
    return 'free_text';
  }

  if (fieldType === 'number') {
    return 'number';
  }

  if (fieldType === 'select') {
    return 'enum_one';
  }

  return 'compact_tags';
}

export function getValueFormatOptionsForFieldType(
  fieldType: StoryProfileField['fieldType'],
): readonly (typeof valueFormatOptions)[number][] {
  const allowedFormats = getAllowedValueFormatsForFieldType(fieldType);

  return allowedFormats
    .map((format) => valueFormatOptions.find((option) => option.value === format))
    .filter((option): option is (typeof valueFormatOptions)[number] => option !== undefined);
}

export function validateNewProfileFieldForm(form: NewProfileFieldForm): string | null {
  const label = form.label.trim();
  const key = form.key.trim();

  if (label.length === 0) {
    return 'Укажите название поля.';
  }

  if (!isProfileFieldKey(key)) {
    return 'Ключ поля должен быть в формате latin_snake_case.';
  }

  if (
    form.fieldType === 'select' &&
    parseSelectOptions(form.settings.selectOptionsText).length === 0
  ) {
    return 'Добавьте хотя бы один вариант выбора.';
  }

  if (form.fieldType === 'number') {
    const min = parseOptionalNumber(form.settings.numberMin);
    const max = parseOptionalNumber(form.settings.numberMax);
    const step = parseOptionalNumber(form.settings.numberStep);

    if (min === null || max === null || step === null) {
      return 'Числовые настройки должны быть числами.';
    }

    if (min !== undefined && max !== undefined && min > max) {
      return 'Минимум не может быть больше максимума.';
    }

    if (step !== undefined && step <= 0) {
      return 'Шаг должен быть больше нуля.';
    }
  }

  return null;
}

export function buildProfileFieldSettings(
  form: NewProfileFieldForm,
): Record<string, number | string | readonly string[]> {
  // group (Ф3b) — ортогонален fieldType, поэтому вливается независимо от типоспецифичной части ниже.
  const groupSettings = form.group === '' ? {} : { group: form.group };

  if (form.fieldType === 'select') {
    return { options: parseSelectOptions(form.settings.selectOptionsText), ...groupSettings };
  }

  if (form.fieldType === 'number') {
    return compactSettings({
      max: parseOptionalNumber(form.settings.numberMax),
      min: parseOptionalNumber(form.settings.numberMin),
      step: parseOptionalNumber(form.settings.numberStep),
      unit: normalizeOptionalString(form.settings.numberUnit),
      ...groupSettings,
    });
  }

  if (form.fieldType === 'tag_list') {
    return { separator: form.settings.tagSeparator.trim() || '; ', ...groupSettings };
  }

  return { ...groupSettings };
}

export function createProfileFieldKeySuggestion(value: string): string {
  const transliterated = transliterateCyrillic(value.toLocaleLowerCase('ru-RU'));
  const key = transliterated
    .replace(/[^a-z0-9]+/gu, '_')
    .replace(/^_+|_+$/gu, '')
    .replace(/_{2,}/gu, '_');

  if (isProfileFieldKey(key)) {
    return key;
  }

  return 'custom_field';
}

export function isProfileFieldKey(value: string): boolean {
  return profileFieldKeyPattern.test(value);
}

export function sortProfileFields(
  fields: readonly StoryProfileField[],
): readonly StoryProfileField[] {
  return [...fields].sort((left, right) => left.sortOrder - right.sortOrder);
}

export function describeFieldType(value: StoryProfileField['fieldType']): string {
  if (value === 'short_text') {
    return 'короткий текст';
  }

  if (value === 'tag_list') {
    return 'список тегов';
  }

  if (value === 'number') {
    return 'число';
  }

  return 'выбор';
}

export function describeProfileFieldValueFormat(value: StoryProfileField['valueFormat']): string {
  if (value === 'sd_visual_tags') {
    return 'SD visual';
  }

  if (value === 'compact_tags') {
    return 'compact tags';
  }

  if (value === 'free_text') {
    return 'свободный текст';
  }

  if (value === 'enum_one') {
    return 'один вариант';
  }

  if (value === 'enum_many') {
    return 'несколько вариантов';
  }

  if (value === 'number') {
    return 'числовое';
  }

  return 'диапазон';
}

export function describeProfileFieldGenderScope(value: StoryProfileField['genderScope']): string {
  return genderScopeOptions.find((option) => option.value === value)?.label ?? 'Все';
}

export function describeDefaultVisibility(value: StoryProfileField['defaultVisibility']): string {
  return value === 'private' ? 'Приватная' : 'Публичная';
}

function getAllowedValueFormatsForFieldType(
  fieldType: StoryProfileField['fieldType'],
): readonly StoryProfileField['valueFormat'][] {
  if (fieldType === 'short_text') {
    return ['free_text'];
  }

  if (fieldType === 'tag_list') {
    return ['compact_tags', 'sd_visual_tags'];
  }

  if (fieldType === 'number') {
    return ['number', 'range'];
  }

  return ['enum_one', 'enum_many'];
}

function parseSelectOptions(value: string): readonly string[] {
  return uniqueNonEmpty(value.split(/\r?\n/gu));
}

function parseOptionalNumber(value: string): number | null | undefined {
  const normalized = value.trim().replace(',', '.');

  if (normalized.length === 0) {
    return undefined;
  }

  const parsed = Number(normalized);

  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeOptionalString(value: string): string | undefined {
  const normalized = value.trim();

  return normalized.length > 0 ? normalized : undefined;
}

function compactSettings(
  settings: Record<string, number | string | null | undefined>,
): Record<string, number | string> {
  return Object.fromEntries(
    Object.entries(settings).filter((entry): entry is [string, number | string] => {
      const value = entry[1];

      return typeof value === 'number' || typeof value === 'string';
    }),
  );
}

function getProfileFieldSettingsObject(
  value: StoryProfileField['settings'],
): Record<string, unknown> {
  const candidate: unknown = value;

  if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) {
    return {};
  }

  return candidate as Record<string, unknown>;
}

function stringifySettingValue(value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }

  if (typeof value === 'string') {
    return value;
  }

  return '';
}

function uniqueNonEmpty(values: readonly string[]): readonly string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

export function getProfileFieldsErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }

  return 'Не удалось обновить поле профиля.';
}

function transliterateCyrillic(value: string): string {
  const letters: Record<string, string> = {
    а: 'a',
    б: 'b',
    в: 'v',
    г: 'g',
    д: 'd',
    е: 'e',
    ё: 'e',
    ж: 'zh',
    з: 'z',
    и: 'i',
    й: 'i',
    к: 'k',
    л: 'l',
    м: 'm',
    н: 'n',
    о: 'o',
    п: 'p',
    р: 'r',
    с: 's',
    т: 't',
    у: 'u',
    ф: 'f',
    х: 'h',
    ц: 'c',
    ч: 'ch',
    ш: 'sh',
    щ: 'sch',
    ъ: '',
    ы: 'y',
    ь: '',
    э: 'e',
    ю: 'yu',
    я: 'ya',
  };

  return Array.from(value)
    .map((letter) => letters[letter] ?? letter)
    .join('');
}
