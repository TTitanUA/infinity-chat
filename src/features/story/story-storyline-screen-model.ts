import type { IpcResponse, JsonValue } from '@shared/ipc';
import type { StoryEntityVisibility } from '@shared/story-codex';

export type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
export type StorylineEntity = IpcResponse<'storyCodex:listEntities'>[number];
export type ProfileFieldSchema = IpcResponse<'storyCodex:listProfileFields'>[number];

export type StorylineProfileStatus = 'candidate' | 'confirmed' | 'draft';
export type StorylineProfileFieldKey =
  | 'beats'
  | 'dramatic_question'
  | 'engine'
  | 'entry_point'
  | 'extras'
  | 'related_entities'
  | 'resolution_options'
  | 'stakes'
  | 'state';

export type StorylineAttributesDraft = Record<StorylineProfileFieldKey, string> & {
  readonly status: StorylineProfileStatus;
};

export type StorylineProfileFieldDefinition = {
  readonly aiEditable?: boolean;
  readonly description: string;
  readonly includeInContext?: boolean;
  readonly key: StorylineProfileFieldKey;
  readonly label: string;
  readonly promptHint?: string;
  readonly rows?: number;
};

export type StorylineForm = {
  readonly attributes: StorylineAttributesDraft;
  readonly label: string;
  readonly name: string;
  readonly summary: string;
  readonly visibility: StoryEntityVisibility;
};

export const profileStatusOptions = [
  { id: 'draft', label: 'Черновик' },
  { id: 'candidate', label: 'Кандидат' },
  { id: 'confirmed', label: 'Подтверждено' },
] satisfies readonly { readonly id: StorylineProfileStatus; readonly label: string }[];

export const storylineStateOptions = [
  'черновик',
  'активна',
  'пауза',
  'закрыта',
  'спорная',
] as const;

const storylineProfileFieldKeys = [
  'dramatic_question',
  'engine',
  'stakes',
  'entry_point',
  'beats',
  'resolution_options',
  'related_entities',
  'state',
  'extras',
] satisfies readonly StorylineProfileFieldKey[];

const legacyStorylineFieldKeys = [
  'conflict',
  'progression',
  'resolution_hint',
  'role',
  'status',
] as const;

export const profileFieldDefinitions = [
  {
    description:
      'Главная неопределенность линии: вопрос, который сцены постепенно проверяют, а не готовый ответ.',
    key: 'dramatic_question',
    label: 'Драматический вопрос',
    rows: 2,
  },
  {
    description:
      'Что двигает линию вперед: конфликт, желание, тайна, давление, обещание или нерешенная проблема.',
    key: 'engine',
    label: 'Движок',
    rows: 2,
  },
  {
    description: 'Что герои могут потерять или получить, если линия пойдет в разные стороны.',
    key: 'stakes',
    label: 'Ставки',
    rows: 2,
  },
  {
    description: 'Первый триггер линии: сцена, событие или решение, с которого она входит в игру.',
    key: 'entry_point',
    label: 'Вход',
    rows: 2,
  },
  {
    description: 'Опорные биты через «; »: старт, проверка, осложнение, перелом, возможный выход.',
    key: 'beats',
    label: 'Биты',
    rows: 3,
  },
  {
    description:
      'Варианты закрытия линии. Не фиксируй один финал жестко, если исход зависит от игрока.',
    key: 'resolution_options',
    label: 'Варианты развязки',
    rows: 3,
  },
  {
    description: 'Персонажи, группы, локации и факты канона, на которых держится линия.',
    key: 'related_entities',
    label: 'Связанные сущности',
    rows: 2,
  },
  {
    description: 'Рабочее состояние линии для планирования сцен.',
    key: 'state',
    label: 'Состояние линии',
  },
  {
    description: 'Свободные нюансы, которые не помещаются в компактные поля.',
    key: 'extras',
    label: 'Заметки',
    rows: 4,
  },
] satisfies readonly StorylineProfileFieldDefinition[];

export function createStorylineForm(entity: StorylineEntity): StorylineForm {
  const attributes = normalizeStorylineAttributes(entity.attributes);
  const label = entity.label;
  const name = getStorylineNarrativeName(entity);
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
): readonly StorylineProfileFieldDefinition[] {
  const definitions = sortProfileFields(fields)
    .filter((field) => field.storagePath === `attributes.${field.key}`)
    .flatMap((field) => {
      const key = toStorylineProfileFieldKey(field.key);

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
          label: field.label || fallbackDefinition?.label || key,
          promptHint: field.promptHint,
          ...(fallbackDefinition?.rows === undefined ? {} : { rows: fallbackDefinition.rows }),
        },
      ];
    });

  return definitions.length > 0 ? definitions : profileFieldDefinitions;
}

export function createStorylineAttributes({
  draft,
  existingAttributes,
  name,
  sourceNodeId,
}: {
  readonly draft: StorylineAttributesDraft;
  readonly existingAttributes: JsonValue | undefined;
  readonly name: string;
  readonly sourceNodeId: string;
}): Record<string, JsonValue> {
  const existing = toRecord(existingAttributes);
  const attributes: Record<string, JsonValue> = {
    ...existing,
    name,
    profileStatus: draft.status,
    sourceNodeId,
    storyLineProfileVersion: 2,
  };

  legacyStorylineFieldKeys.forEach((key) => {
    delete attributes[key];
  });
  storylineProfileFieldKeys.forEach((key) => {
    const value = draft[key].trim();

    if (value.length > 0) {
      attributes[key] = value;
    } else {
      delete attributes[key];
    }
  });

  return attributes;
}

export function findStorylineEntity(
  storylines: readonly StorylineEntity[],
  storylineId: string,
): StorylineEntity | null {
  return (
    storylines.find((storyline) => storyline.id === storylineId) ??
    storylines.find((storyline) => getSourceNodeId(storyline.attributes) === storylineId) ??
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

export function describeProfileStatus(status: StorylineProfileStatus): string {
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

function getStorylineNarrativeName(entity: StorylineEntity): string {
  const attributeName = getRecordString(toRecord(entity.attributes), 'name');

  return attributeName || entity.label;
}

function normalizeStorylineAttributes(value: JsonValue | undefined): StorylineAttributesDraft {
  const record = toRecord(value);

  return {
    beats: getRecordString(record, 'beats') || getRecordString(record, 'progression'),
    dramatic_question:
      getRecordString(record, 'dramatic_question') || getRecordString(record, 'question'),
    engine:
      getRecordString(record, 'engine') ||
      getRecordString(record, 'conflict') ||
      getRecordString(record, 'role'),
    entry_point: getRecordString(record, 'entry_point') || getRecordString(record, 'entryPoint'),
    extras: getRecordString(record, 'extras'),
    related_entities:
      getRecordString(record, 'related_entities') || getRecordString(record, 'relatedEntities'),
    resolution_options:
      getRecordString(record, 'resolution_options') ||
      getRecordString(record, 'resolution_hint') ||
      getRecordString(record, 'resolutionHint'),
    stakes: getRecordString(record, 'stakes'),
    state: getRecordString(record, 'state') || getRecordString(record, 'status') || 'черновик',
    status: normalizeProfileStatus(getRecordString(record, 'profileStatus')),
  };
}

function normalizeProfileStatus(value: string): StorylineProfileStatus {
  if (value === 'confirmed' || value === 'Подтверждено') {
    return 'confirmed';
  }

  if (value === 'draft' || value === 'Черновик') {
    return 'draft';
  }

  return 'candidate';
}

function isStorylineProfileFieldKey(value: string): value is StorylineProfileFieldKey {
  return storylineProfileFieldKeys.some((fieldKey) => fieldKey === value);
}

function toStorylineProfileFieldKey(value: string): StorylineProfileFieldKey | null {
  return isStorylineProfileFieldKey(value) ? value : null;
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
