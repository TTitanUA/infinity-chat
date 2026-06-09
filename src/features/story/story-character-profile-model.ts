import type { IpcResponse, JsonValue } from '@shared/ipc';
import type { StoryEntityVisibility } from '@shared/story-codex';
import type { StoryCharacterAssistantProfile } from './story-character-assistant-drawer-model';
import {
  extractAgeTokenFromAppearance,
  normalizeImportanceInput,
  normalizeImportanceNumber,
  stripAgeFromAppearance,
  toCharacterProfileFieldKey,
} from './story-character-profile-primitives';
import type { CharacterProfileFieldKey } from './story-character-profile-primitives';

export type CharacterEntity = IpcResponse<'storyCodex:listEntities'>[number];
export type CharacterAgent = IpcResponse<'storyCharacterAgents:list'>[number];
export type ProfileFieldSchema = IpcResponse<'storyCodex:listProfileFields'>[number];
export type { CharacterProfileFieldKey } from './story-character-profile-primitives';

export type CharacterProfileStatus = 'candidate' | 'confirmed' | 'draft';

export type CharacterAttributesDraft = Record<CharacterProfileFieldKey, string> & {
  readonly importance: string;
  readonly status: CharacterProfileStatus;
};

export type CharacterProfileFieldDefinition = {
  readonly aiEditable?: boolean;
  readonly description: string;
  readonly includeInContext?: boolean;
  readonly key: CharacterProfileFieldKey;
  readonly label: string;
  readonly promptHint?: string;
  readonly rows?: number;
};

export type CharacterAgentDraft = {
  readonly boundariesText: string;
  readonly displayName: string;
  readonly enabled: boolean;
  readonly goalsText: string;
  readonly privateNotes: string;
  readonly publicPersona: string;
};

export type CharacterForm = {
  readonly attributes: CharacterAttributesDraft;
  readonly agent: CharacterAgentDraft;
  readonly label: string;
  readonly name: string;
  readonly summary: string;
  readonly visibility: StoryEntityVisibility;
};

export const profileStatusOptions = [
  { id: 'draft', label: 'Черновик' },
  { id: 'candidate', label: 'Кандидат' },
  { id: 'confirmed', label: 'Подтверждено' },
] satisfies readonly { readonly id: CharacterProfileStatus; readonly label: string }[];

export const profileFieldDefinitions = [
  {
    description:
      'SD-friendly visual prompt: рост, фигура, волосы, глаза, кожа, лицо, шрамы, татуировки, осанка. Только видимое; возраст хранится отдельно.',
    key: 'appearance',
    label: 'appearance',
  },
  {
    description:
      'SD-friendly clothing prompt: конкретные предметы одежды, обувь, аксессуары, цвет, материал, износ. Без общих оценок стиля.',
    key: 'clothing',
    label: 'clothing',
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
  },
  {
    description: 'Возраст числом или компактной формулировкой: «около», «средние лета» и т. п.',
    key: 'age',
    label: 'age',
  },
  {
    description: 'Пол / гендер.',
    key: 'gender',
    label: 'gender',
  },
  {
    description: 'Роль в сюжете и профессия: кем для истории является.',
    key: 'role',
    label: 'role',
  },
  {
    description: 'Главные цели и желания. Что персонаж хочет добиться.',
    key: 'goals',
    label: 'goals',
  },
  {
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
    agent: {
      boundariesText: (agent?.boundaries ?? []).join('\n'),
      displayName: agent?.displayName ?? name,
      enabled: agent?.enabled ?? false,
      goalsText: (agent?.goals ?? []).join('\n'),
      privateNotes: '',
      publicPersona: agent?.publicPersona ?? summary,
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
    .filter((field) => field.storagePath === `attributes.${field.key}`)
    .flatMap((field) => {
      const key = toCharacterProfileFieldKey(field.key);

      if (key === null) {
        return [];
      }

      const fallbackDefinition = profileFieldDefinitions.find((item) => item.key === key);

      return [
        {
          aiEditable: field.aiEditable,
          description: field.description || fallbackDefinition?.description || '',
          includeInContext: field.includeInContext,
          key,
          label: key,
          promptHint: field.promptHint,
          ...(fallbackDefinition?.rows === undefined ? {} : { rows: fallbackDefinition.rows }),
        },
      ];
    });

  return definitions.length > 0 ? definitions : profileFieldDefinitions;
}

export function createAssistantProfile(
  form: CharacterForm,
  profileId: string,
  refSlug: string,
  profileDefinitions: readonly CharacterProfileFieldDefinition[],
): StoryCharacterAssistantProfile {
  const displayName = `${form.label} (${refSlug})`;

  return {
    description: form.summary,
    displayName,
    id: profileId,
    importance: form.attributes.importance,
    name: form.name,
    fields: profileDefinitions.map((field) => ({
      aiEditable: field.aiEditable !== false,
      description: field.description,
      includeInContext: field.includeInContext !== false,
      key: field.key,
      promptHint: field.promptHint ?? '',
    })),
    profile: Object.fromEntries(
      profileDefinitions
        .filter((field) => field.includeInContext !== false)
        .map((field) => [field.key, form.attributes[field.key]]),
    ),
    refSlug,
    status: form.attributes.status,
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
  return {
    ...toRecord(existingAttributes),
    age: draft.age.trim(),
    appearance: stripAgeFromAppearance(draft.appearance, draft.age).trim(),
    clothing: draft.clothing.trim(),
    extras: draft.extras.trim(),
    fears: draft.fears.trim(),
    gender: draft.gender.trim(),
    goals: draft.goals.trim(),
    importance: normalizeImportanceNumber(draft.importance),
    manners: draft.manners.trim(),
    name: name.trim(),
    personality: draft.personality.trim(),
    profileStatus: draft.status,
    relations_summary: draft.relations_summary.trim(),
    role: draft.role.trim(),
    sourceNodeId,
    storyCharacterProfileVersion: 2,
  };
}

export function createAgentConfig(agentDraft: CharacterAgentDraft) {
  return {
    boundaries: textToList(agentDraft.boundariesText),
    displayName: agentDraft.displayName.trim(),
    enabled: agentDraft.enabled,
    goals: textToList(agentDraft.goalsText),
    privateNotes: agentDraft.privateNotes.trim(),
    publicPersona: agentDraft.publicPersona.trim(),
  };
}

export function sortProfileFields(
  fields: readonly ProfileFieldSchema[],
): readonly ProfileFieldSchema[] {
  return [...fields].sort((left, right) => left.sortOrder - right.sortOrder);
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

export function describeProfileStatus(status: CharacterProfileStatus): string {
  return profileStatusOptions.find((option) => option.id === status)?.label ?? 'Черновик';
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

  return {
    age: rawAge || extractAgeTokenFromAppearance(rawAppearance) || '',
    appearance: stripAgeFromAppearance(rawAppearance, rawAge),
    clothing: getRecordString(record, 'clothing'),
    extras: getRecordString(record, 'extras') || legacyExtras,
    fears: getRecordString(record, 'fears') || getRecordString(record, 'conflict'),
    gender: getRecordString(record, 'gender'),
    goals: getRecordString(record, 'goals') || getRecordString(record, 'motivation'),
    importance: normalizeImportanceInput(getRecordString(record, 'importance') || '3'),
    manners: getRecordString(record, 'manners') || getRecordString(record, 'voice'),
    personality: getRecordString(record, 'personality'),
    relations_summary:
      getRecordString(record, 'relations_summary') || getRecordString(record, 'relationshipNotes'),
    role: getRecordString(record, 'role'),
    status: normalizeProfileStatus(
      getRecordString(record, 'profileStatus') || getRecordString(record, 'status'),
    ),
  };
}

function normalizeProfileStatus(
  value: string,
  fallback: CharacterProfileStatus = 'draft',
): CharacterProfileStatus {
  if (value === 'confirmed' || value === 'Подтверждено') {
    return 'confirmed';
  }

  if (value === 'candidate' || value === 'Кандидат') {
    return 'candidate';
  }

  if (value === 'draft' || value === 'Черновик') {
    return 'draft';
  }

  return fallback;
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
  const value = record[key];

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
