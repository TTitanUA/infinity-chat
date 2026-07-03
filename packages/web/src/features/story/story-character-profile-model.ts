import type { IpcResponse, JsonValue } from '@shared/ipc';
import { normalizeStoryAttributeVisibilityMap } from '@shared/story-attribute-visibility';
import type { StoryInitiativeScale, StoryVoiceScale } from '@shared/story-character-agents';
import type { StoryAttributeVisibilityMap, StoryEntityVisibility } from '@shared/story-codex';
import { formatStoryEntityRef } from '@shared/story-entity-refs';
import { isStoryProfileFieldGenderScopeApplicable } from '@shared/story-profile-fields';
import type { StoryProfilePromptJsonValue } from '@shared/story-profile-field-prompts';
import {
  extractAgeTokenFromAppearance,
  isKnownCharacterProfileFieldKey,
  normalizeImportanceInput,
  normalizeImportanceNumber,
  stripAgeFromAppearance,
} from './story-character-profile-primitives';
import type { CharacterProfileFieldKey } from './story-character-profile-primitives';

export type CharacterEntity = IpcResponse<'storyCodex:listEntities'>[number];
export type CharacterAgent = IpcResponse<'storyCharacterAgents:list'>[number];
export type ProfileFieldSchema = IpcResponse<'storyCodex:listProfileFields'>[number];
// Перенесено из снесённого story-character-screen-model.ts (Ф0-снос классики): тип нужен вики-модели
// и вики-экрану для связей персонажа, живёт здесь — рядом с остальными IPC-производными алиасами.
export type StoryRelation = IpcResponse<'storyCodex:listRelations'>[number];
export type { CharacterProfileFieldKey } from './story-character-profile-primitives';

// Ф7b: перенесено из снесённого entity-drawer-model.ts (тип используется живым createAssistantProfile
// здесь же и в story-group-screen-model.ts/story-location-screen-model.ts — оба реализуют такой же
// профиль для своей сущности, поэтому тип живёт в общем модуле, а не в модуле конкретного экрана).
export type StoryCharacterAssistantAgentProfile = {
  readonly boundariesText: string;
  readonly displayName: string;
  readonly enabled: boolean;
  readonly goalsText: string;
};

export type StoryCharacterAssistantProfile = {
  readonly agent?: StoryCharacterAssistantAgentProfile;
  readonly description: string;
  readonly fields: readonly StoryCharacterAssistantProfileField[];
  readonly displayName: string;
  readonly id: string;
  readonly importance: string;
  readonly name: string;
  readonly profile: Readonly<Record<string, string>>;
  readonly refSlug: string;
  readonly visibility: string;
};

export type StoryCharacterAssistantProfileField = {
  readonly description: string;
  readonly fieldType?: string;
  readonly genderScope?: string;
  readonly includeInContext: boolean;
  readonly key: string;
  readonly promptHint: string;
  readonly settings?: StoryProfilePromptJsonValue;
  readonly valueFormat?: string;
};

export type CharacterGenderValue = 'Мужчина' | 'Женщина' | 'Оно';

export type CharacterAttributesDraft = {
  readonly age: string;
  readonly appearance: string;
  readonly clothing: string;
  readonly extras: string;
  readonly fears: string;
  readonly gender: string;
  readonly goals: string;
  readonly importance: string;
  readonly manners: string;
  readonly personality: string;
  readonly relations_summary: string;
  readonly role: string;
} & Record<string, string>;

export type CharacterProfileFieldDefinition = {
  readonly defaultVisibility?: ProfileFieldSchema['defaultVisibility'];
  readonly description: string;
  readonly fieldType?: ProfileFieldSchema['fieldType'];
  readonly genderScope?: ProfileFieldSchema['genderScope'];
  readonly includeInContext?: boolean;
  readonly isRequired?: boolean;
  readonly key: CharacterProfileFieldKey;
  readonly label: string;
  readonly promptHint?: string;
  readonly rows?: number;
  readonly settings?: ProfileFieldSchema['settings'];
  readonly valueFormat?: ProfileFieldSchema['valueFormat'];
};

export type CharacterAgentDraft = {
  readonly boundariesText: string;
  readonly displayName: string;
  readonly enabled: boolean;
  readonly goalsText: string;
  readonly initiative: StoryInitiativeScale;
  readonly voice: StoryVoiceScale;
};

export type CharacterForm = {
  readonly attributes: CharacterAttributesDraft;
  readonly attributeVisibility: StoryAttributeVisibilityMap;
  readonly agent: CharacterAgentDraft;
  readonly label: string;
  readonly name: string;
  readonly summary: string;
  readonly visibility: StoryEntityVisibility;
};

export const characterGenderOptions = [
  { label: 'Мужчина', value: 'Мужчина' },
  { label: 'Женщина', value: 'Женщина' },
  { label: 'Оно', value: 'Оно' },
] satisfies readonly {
  readonly label: CharacterGenderValue;
  readonly value: CharacterGenderValue;
}[];

export const profileFieldDefinitions = [
  {
    description:
      'SD-friendly visual prompt: рост, фигура, волосы, глаза, кожа, лицо, шрамы, татуировки, осанка. Только видимое; возраст хранится отдельно.',
    key: 'appearance',
    label: 'appearance',
    // Ф7a флипнул глобальный дефолт видимости на private; наблюдаемые поля (совпадают с серверными
    // сидами `story-profile-field-seeds-character.ts`) должны оставаться public явно, иначе фолбэк-
    // резолвер `?? 'private'` молча прячет их. См. gripe-фикс модель-тестов.
    defaultVisibility: 'public',
  },
  {
    description:
      'SD-friendly clothing prompt: конкретные предметы одежды, обувь, аксессуары, цвет, материал, износ. Без общих оценок стиля.',
    key: 'clothing',
    label: 'clothing',
    defaultVisibility: 'public',
  },
  {
    description:
      'Характер и темперамент: устойчивые внутренние черты, без эмоций конкретной сцены.',
    key: 'personality',
    label: 'personality',
  },
  {
    description: 'Манера речи, мимика, жесты, привычки. Что выдает характер со стороны.',
    key: 'manners',
    label: 'manners',
    defaultVisibility: 'public',
  },
  {
    description: 'Возраст числом или компактной формулировкой: «около», «средние лета» и т. п.',
    key: 'age',
    label: 'age',
    defaultVisibility: 'public',
  },
  {
    description: 'Пол / гендер.',
    key: 'gender',
    label: 'gender',
    defaultVisibility: 'public',
  },
  {
    description: 'Роль в сюжете и профессия: кем для истории является.',
    key: 'role',
    label: 'role',
    defaultVisibility: 'public',
  },
  {
    defaultVisibility: 'private',
    description: 'Главные цели и желания. Что персонаж хочет добиться.',
    key: 'goals',
    label: 'goals',
  },
  {
    defaultVisibility: 'private',
    description: 'Страхи и уязвимости. Что персонаж пытается избежать.',
    key: 'fears',
    label: 'fears',
  },
  {
    description:
      'Краткая сводка по ключевым связям: не подмена canon relations, а быстрый снимок «с кем близок, с кем враждует».',
    key: 'relations_summary',
    label: 'relations_summary',
    rows: 3,
    defaultVisibility: 'public',
  },
  {
    description:
      'Свободная проза для нюансов, которые не помещаются в теги. Использовать сдержанно.',
    key: 'extras',
    label: 'extras',
    rows: 4,
  },
] satisfies readonly CharacterProfileFieldDefinition[];

export function createCharacterForm(
  entity: CharacterEntity,
  agent: CharacterAgent | null,
): CharacterForm {
  const attributes = normalizeCharacterAttributes(entity.attributes);
  const label = entity.label;
  const name = getCharacterNarrativeName(entity);
  const summary = entity.summary;

  return {
    attributes,
    attributeVisibility: normalizeStoryAttributeVisibilityMap(entity.attributeVisibility),
    agent: {
      boundariesText: (agent?.boundaries ?? []).join('\n'),
      displayName: agent?.displayName ?? name,
      enabled: agent?.enabled ?? false,
      goalsText: (agent?.goals ?? []).join('\n'),
      initiative: agent?.initiative ?? 'med',
      voice: agent?.voice ?? 'natural',
    },
    label,
    name,
    summary,
    visibility: entity.visibility,
  };
}

export function createActiveProfileFieldDefinitions(
  fields: readonly ProfileFieldSchema[],
): readonly CharacterProfileFieldDefinition[] {
  const definitions = sortProfileFields(fields)
    .filter((field) => field.storagePath === `attributes.${field.key}` && field.key !== 'name')
    .map((field) => {
      const key = field.key;
      const fallbackDefinition = profileFieldDefinitions.find((item) => item.key === key);
      const isGenderField = key === 'gender';

      return {
        defaultVisibility: field.defaultVisibility,
        description: field.description || fallbackDefinition?.description || '',
        fieldType: isGenderField ? 'select' : field.fieldType,
        genderScope: field.genderScope,
        includeInContext: field.includeInContext,
        isRequired: field.isRequired,
        key,
        label: field.label || fallbackDefinition?.label || key,
        promptHint: field.promptHint,
        settings: isGenderField
          ? { options: characterGenderOptions.map((option) => option.value) }
          : field.settings,
        valueFormat: isGenderField ? 'enum_one' : field.valueFormat,
        ...(fallbackDefinition?.rows === undefined ? {} : { rows: fallbackDefinition.rows }),
      };
    });

  return definitions.length > 0 ? definitions : profileFieldDefinitions;
}

export function filterProfileFieldDefinitionsByGender(
  definitions: readonly CharacterProfileFieldDefinition[],
  genderValue: string,
): readonly CharacterProfileFieldDefinition[] {
  return definitions.filter((definition) =>
    isStoryProfileFieldGenderScopeApplicable(definition.genderScope, genderValue),
  );
}

export function createAssistantProfile(
  form: CharacterForm,
  profileId: string,
  refSlug: string,
  profileDefinitions: readonly CharacterProfileFieldDefinition[],
): StoryCharacterAssistantProfile {
  const displayName = formatStoryEntityRef({
    id: profileId,
    kindId: 'character',
    label: form.label,
    name: form.name,
    refSlug,
  });

  return {
    agent: {
      boundariesText: form.agent.boundariesText,
      displayName: form.agent.displayName,
      enabled: form.agent.enabled,
      goalsText: form.agent.goalsText,
    },
    description: form.summary,
    displayName,
    id: profileId,
    importance: form.attributes.importance,
    name: form.name,
    fields: profileDefinitions.map((field) => ({
      description: field.description,
      genderScope: field.genderScope ?? 'all',
      includeInContext: field.includeInContext !== false,
      key: field.key,
      promptHint: field.promptHint ?? '',
      ...(field.fieldType === undefined ? {} : { fieldType: field.fieldType }),
      ...(field.settings === undefined ? {} : { settings: field.settings }),
      ...(field.valueFormat === undefined ? {} : { valueFormat: field.valueFormat }),
    })),
    profile: Object.fromEntries(
      profileDefinitions
        .filter((field) => field.includeInContext !== false)
        .map((field) => [field.key, form.attributes[field.key] ?? '']),
    ),
    refSlug,
    visibility: form.visibility,
  };
}

export function createCharacterAttributes({
  draft,
  existingAttributes,
  name,
  sourceNodeId,
}: {
  readonly draft: CharacterAttributesDraft;
  readonly existingAttributes: JsonValue | undefined;
  readonly name: string;
  readonly sourceNodeId: string;
}): JsonValue {
  const attributes: Record<string, JsonValue> = {
    ...toRecord(existingAttributes),
    age: draft.age.trim(),
    appearance: stripAgeFromAppearance(draft.appearance, draft.age).trim(),
    clothing: draft.clothing.trim(),
    extras: draft.extras.trim(),
    fears: draft.fears.trim(),
    gender: normalizeCharacterGenderInput(draft.gender),
    goals: draft.goals.trim(),
    importance: normalizeImportanceNumber(draft.importance),
    manners: draft.manners.trim(),
    name: name.trim(),
    personality: draft.personality.trim(),
    relations_summary: draft.relations_summary.trim(),
    role: draft.role.trim(),
    sourceNodeId,
    storyCharacterProfileVersion: 2,
  };

  Object.entries(draft).forEach(([key, value]) => {
    if (isReservedCharacterDraftKey(key) || isKnownCharacterProfileFieldKey(key)) {
      return;
    }

    const trimmedValue = value.trim();

    if (trimmedValue.length > 0) {
      attributes[key] = trimmedValue;
    } else {
      delete attributes[key];
    }
  });

  // Статусная модель сущностей снесена из UI: легаси-ключи статуса из БД не тащим в сохранение.
  delete attributes.profileStatus;
  delete attributes.status;

  return attributes;
}

export function createAgentConfig(agentDraft: CharacterAgentDraft) {
  return {
    boundaries: textToList(agentDraft.boundariesText),
    displayName: agentDraft.displayName.trim(),
    enabled: agentDraft.enabled,
    goals: textToList(agentDraft.goalsText),
    initiative: agentDraft.initiative,
    voice: agentDraft.voice,
  };
}

export function sortProfileFields(
  fields: readonly ProfileFieldSchema[],
): readonly ProfileFieldSchema[] {
  return [...fields].sort((left, right) => left.sortOrder - right.sortOrder);
}

/**
 * Опции `<select>` для поля типа 'select': вынесено из story-character-screen-ui.tsx (Ф3c), чтобы
 * инлайн-редактор вики переиспользовал ровно ту же логику чтения `settings.options`, а не
 * дублировал её. Тип параметра ослаблен до структурного совпадения с `key`/`settings: unknown` —
 * подходит и классическому `CharacterProfileFieldDefinition`, и сырому `ProfileFieldSchema` DTO
 * (вики читает поля профиля напрямую из `storyCodex:listProfileFields`, без промежуточного слоя
 * `createActiveProfileFieldDefinitions`). Спецкейс для 'gender' остаётся: легаси-проекты/сырые
 * DTO могут нести старые варианты набора (`['женский', 'мужской', ...]`) в `settings.options` —
 * форма обязана показывать только текущий поддерживаемый набор (characterGenderOptions), а не
 * то, что реально лежит в БД.
 */
export function getProfileFieldSelectOptions(field: {
  readonly key: string;
  readonly settings?: unknown;
}): readonly string[] {
  if (field.key === 'gender') {
    return characterGenderOptions.map((option) => option.value);
  }

  const settings = field.settings;

  if (!isProfileFieldSettingsRecord(settings)) {
    return [];
  }

  const options = settings.options;

  return Array.isArray(options)
    ? options.filter((option): option is string => typeof option === 'string' && option.length > 0)
    : [];
}

function isProfileFieldSettingsRecord(value: unknown): value is { readonly options?: unknown } {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function describeVisibility(visibility: StoryEntityVisibility): string {
  if (visibility === 'private') {
    return 'Приватно';
  }

  if (visibility === 'user-visible') {
    return 'Видно игроку';
  }

  return 'Видно ассистенту';
}

export function getSourceNodeId(attributes: JsonValue | undefined): string | null {
  return getRecordString(toRecord(attributes), 'sourceNodeId') || null;
}

function getCharacterNarrativeName(entity: CharacterEntity): string {
  const attributeName = getRecordString(toRecord(entity.attributes), 'name');

  return attributeName || entity.label;
}

function normalizeCharacterAttributes(attributes: JsonValue | undefined): CharacterAttributesDraft {
  const record = toRecord(attributes);
  const rawAge = getRecordString(record, 'age');
  const rawAppearance =
    getRecordString(record, 'appearance') || getRecordString(record, 'publicDescription');
  const legacyExtras = [
    getRecordString(record, 'notes'),
    getRecordString(record, 'arc'),
    getRecordString(record, 'secrets'),
  ]
    .filter(Boolean)
    .join('\n');

  const normalized: CharacterAttributesDraft = {
    age: rawAge || extractAgeTokenFromAppearance(rawAppearance) || '',
    appearance: stripAgeFromAppearance(rawAppearance, rawAge),
    clothing: getRecordString(record, 'clothing'),
    extras: getRecordString(record, 'extras') || legacyExtras,
    fears: getRecordString(record, 'fears') || getRecordString(record, 'conflict'),
    gender: normalizeCharacterGenderInput(getRecordString(record, 'gender')),
    goals: getRecordString(record, 'goals') || getRecordString(record, 'motivation'),
    importance: normalizeImportanceInput(getRecordString(record, 'importance') || '3'),
    manners: getRecordString(record, 'manners') || getRecordString(record, 'voice'),
    personality: getRecordString(record, 'personality'),
    relations_summary:
      getRecordString(record, 'relations_summary') || getRecordString(record, 'relationshipNotes'),
    role: getRecordString(record, 'role'),
  };

  Object.entries(record).forEach(([key, value]) => {
    if (isReservedCharacterDraftKey(key) || isKnownCharacterProfileFieldKey(key)) {
      return;
    }

    normalized[key] = getJsonValueString(value);
  });

  return normalized;
}

function isReservedCharacterDraftKey(key: string): boolean {
  return [
    'importance',
    'name',
    'profileStatus',
    'sourceNodeId',
    'status',
    'storyCharacterProfileVersion',
  ].includes(key);
}

export function normalizeCharacterGenderInput(value: string): CharacterGenderValue {
  const normalized = value.trim().toLocaleLowerCase('ru-RU');

  if (normalized === 'мужчина' || normalized === 'мужской' || normalized === 'male') {
    return 'Мужчина';
  }

  if (normalized === 'женщина' || normalized === 'женский' || normalized === 'female') {
    return 'Женщина';
  }

  return 'Оно';
}

function textToList(value: string): string[] {
  return [
    ...new Set(
      value
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
    ),
  ];
}

function getRecordString(record: Record<string, JsonValue>, key: string): string {
  return getJsonValueString(record[key]);
}

function getJsonValueString(value: JsonValue | undefined): string {
  if (typeof value === 'string') {
    return value;
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  if (Array.isArray(value)) {
    return value
      .map((item) =>
        typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean'
          ? String(item)
          : '',
      )
      .filter(Boolean)
      .join('; ');
  }

  return '';
}

function toRecord(value: JsonValue | undefined): Record<string, JsonValue> {
  if (!isJsonRecord(value)) {
    return {};
  }

  return { ...value };
}

function isJsonRecord(value: JsonValue | undefined): value is Record<string, JsonValue> {
  return (
    value !== undefined && value !== null && typeof value === 'object' && !Array.isArray(value)
  );
}
