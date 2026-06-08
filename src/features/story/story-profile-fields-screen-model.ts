import type { IpcResponse } from '@shared/ipc';
import { storyEntityKindIdSchema, type StoryEntityKindId } from '@shared/story-codex';

export type StoryProfileField = IpcResponse<'storyCodex:listProfileFields'>[number];

export type NewProfileFieldForm = {
  readonly aiEditable: boolean;
  readonly description: string;
  readonly fieldType: StoryProfileField['fieldType'];
  readonly includeInContext: boolean;
  readonly isRequired: boolean;
  readonly key: string;
  readonly label: string;
  readonly promptHint: string;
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
    aiEditable: true,
    description: '',
    fieldType: 'tag_list',
    includeInContext: true,
    isRequired: false,
    key: '',
    label: '',
    promptHint: '',
    valueFormat: 'compact_tags',
  };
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
