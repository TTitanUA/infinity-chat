import type { IpcResponse, JsonValue } from '@shared/ipc';
import type { StoryEntityVisibility } from '@shared/story-codex';
import {
  buildStoryEntityAttributes,
  storyCanonAttributeBuildConfig,
  storyCanonAttributeFieldKeys,
} from '@shared/story-codex-attributes';

export type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
export type CanonEntity = IpcResponse<'storyCodex:listEntities'>[number];
export type ProfileFieldSchema = IpcResponse<'storyCodex:listProfileFields'>[number];

export type CanonProfileStatus = 'candidate' | 'confirmed' | 'draft';
export type CanonProfileFieldKey = string;

export type CanonAttributesDraft = {
  readonly contradictions: string;
  readonly evidence: string;
  readonly extras: string;
  readonly fact: string;
  readonly implications: string;
  readonly profileStatus: CanonProfileStatus;
  readonly scope: string;
  readonly source: string;
  readonly status: string;
} & Record<string, string>;

export type CanonProfileFieldDefinition = {
  readonly aiEditable?: boolean;
  readonly description: string;
  readonly fieldType?: ProfileFieldSchema['fieldType'];
  readonly includeInContext?: boolean;
  readonly key: CanonProfileFieldKey;
  readonly label: string;
  readonly promptHint?: string;
  readonly rows?: number;
  readonly settings?: ProfileFieldSchema['settings'];
  readonly valueFormat?: ProfileFieldSchema['valueFormat'];
};

export type CanonForm = {
  readonly attributes: CanonAttributesDraft;
  readonly label: string;
  readonly name: string;
  readonly summary: string;
  readonly visibility: StoryEntityVisibility;
};

export const profileStatusOptions = [
  { id: 'draft', label: 'Черновик' },
  { id: 'candidate', label: 'Кандидат' },
  { id: 'confirmed', label: 'Подтверждено' },
] satisfies readonly { readonly id: CanonProfileStatus; readonly label: string }[];

export const canonStatusOptions = ['принято', 'секрет', 'гипотеза', 'отклонено'] as const;

const canonProfileFieldKeys: readonly CanonProfileFieldKey[] = storyCanonAttributeFieldKeys;

export const profileFieldDefinitions = [
  {
    description: 'Точная формулировка принятого факта истории.',
    key: 'fact',
    label: 'Факт',
    rows: 3,
  },
  {
    description: 'Насколько факт закреплен в истории.',
    key: 'status',
    label: 'Статус',
  },
  {
    description: 'К чему относится факт: семья, мир, локация, конфликт, сцены.',
    key: 'scope',
    label: 'Область',
    rows: 2,
  },
  {
    description: 'Откуда взят факт: черновик, решение пользователя, сцена, заметка.',
    key: 'source',
    label: 'Источник',
    rows: 2,
  },
  {
    description: 'Подтверждающие детали или обоснование факта.',
    key: 'evidence',
    label: 'Основание',
    rows: 2,
  },
  {
    description: 'Что этот факт ограничивает, разрешает или меняет в будущих сценах.',
    key: 'implications',
    label: 'Последствия',
    rows: 3,
  },
  {
    description: 'С чем факт может конфликтовать или что нужно проверить.',
    key: 'contradictions',
    label: 'Конфликты',
    rows: 2,
  },
  {
    description: 'Свободные нюансы, которые не помещаются в компактные поля.',
    key: 'extras',
    label: 'Заметки',
    rows: 4,
  },
] satisfies readonly CanonProfileFieldDefinition[];

export function createCanonForm(entity: CanonEntity): CanonForm {
  const attributes = normalizeCanonAttributes(entity.attributes);
  const label = entity.label;
  const name = getCanonNarrativeName(entity);
  const summary = entity.summary;

  return {
    attributes,
    label,
    name,
    summary,
    visibility: entity.visibility,
  };
}

export function createActiveProfileFieldDefinitions(
  fields: readonly ProfileFieldSchema[],
): readonly CanonProfileFieldDefinition[] {
  const definitions = sortProfileFields(fields)
    .filter((field) => field.storagePath === `attributes.${field.key}` && field.key !== 'name')
    .map((field) => {
      const key = field.key;
      const fallbackDefinition = profileFieldDefinitions.find((item) => item.key === key);

      return {
        aiEditable: field.aiEditable,
        description: field.description || fallbackDefinition?.description || '',
        fieldType: field.fieldType,
        includeInContext: field.includeInContext,
        key,
        label: field.label || fallbackDefinition?.label || key,
        promptHint: field.promptHint,
        settings: field.settings,
        valueFormat: field.valueFormat,
        ...(fallbackDefinition?.rows === undefined ? {} : { rows: fallbackDefinition.rows }),
      };
    });

  return definitions.length > 0 ? definitions : profileFieldDefinitions;
}

export function createCanonAttributes({
  draft,
  existingAttributes,
  name,
  sourceNodeId,
}: {
  readonly draft: CanonAttributesDraft;
  readonly existingAttributes: JsonValue | undefined;
  readonly name: string;
  readonly sourceNodeId: string;
}): Record<string, JsonValue> {
  return buildStoryEntityAttributes({
    draft,
    existingAttributes,
    name,
    profileStatus: draft.profileStatus,
    sourceNodeId,
    config: storyCanonAttributeBuildConfig,
  });
}

export function findCanonEntity(facts: readonly CanonEntity[], canonId: string): CanonEntity | null {
  return (
    facts.find((fact) => fact.id === canonId) ??
    facts.find((fact) => getSourceNodeId(fact.attributes) === canonId) ??
    null
  );
}

export function sortProfileFields(
  fields: readonly ProfileFieldSchema[],
): readonly ProfileFieldSchema[] {
  return [...fields]
    .filter((field) => field.isEnabled)
    .sort(
      (left, right) => left.sortOrder - right.sortOrder || left.label.localeCompare(right.label),
    );
}

export function describeProfileStatus(status: CanonProfileStatus): string {
  return profileStatusOptions.find((option) => option.id === status)?.label ?? status;
}

export function describeVisibility(visibility: StoryEntityVisibility): string {
  switch (visibility) {
    case 'assistant-visible':
      return 'Видно AI';
    case 'private':
      return 'Приватно';
    case 'user-visible':
      return 'Видно пользователю';
  }
}

export function getSourceNodeId(attributes: JsonValue | undefined): string | null {
  return getRecordString(toRecord(attributes), 'sourceNodeId') || null;
}

export function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Неизвестная ошибка.';
}

function getCanonNarrativeName(entity: CanonEntity): string {
  const attributeName = getRecordString(toRecord(entity.attributes), 'name');

  return attributeName || entity.label;
}

function normalizeCanonAttributes(value: JsonValue | undefined): CanonAttributesDraft {
  const record = toRecord(value);

  const normalized: CanonAttributesDraft = {
    contradictions: getRecordString(record, 'contradictions'),
    evidence: getRecordString(record, 'evidence'),
    extras: getRecordString(record, 'extras'),
    fact: getRecordString(record, 'fact'),
    implications: getRecordString(record, 'implications'),
    profileStatus: normalizeProfileStatus(getRecordString(record, 'profileStatus')),
    scope: getRecordString(record, 'scope'),
    source: getRecordString(record, 'source'),
    status: getRecordString(record, 'status') || 'принято',
  };

  Object.entries(record).forEach(([key, value]) => {
    if (isReservedCanonDraftKey(key) || isKnownCanonProfileFieldKey(key)) {
      return;
    }

    normalized[key] = getJsonValueString(value);
  });

  return normalized;
}

function normalizeProfileStatus(value: string): CanonProfileStatus {
  if (value === 'confirmed' || value === 'Подтверждено') {
    return 'confirmed';
  }

  if (value === 'draft' || value === 'Черновик') {
    return 'draft';
  }

  return 'candidate';
}

function isKnownCanonProfileFieldKey(value: string): boolean {
  return canonProfileFieldKeys.some((fieldKey) => fieldKey === value);
}

function isReservedCanonDraftKey(key: string): boolean {
  return storyCanonAttributeBuildConfig.reservedKeys.includes(key);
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
