import type { IpcResponse, JsonValue } from '@shared/ipc';
import type { StoryEntityVisibility } from '@shared/story-codex';
import type { StoryCharacterAssistantProfile } from './story-character-assistant-drawer-model';
import type { LocationProfilePatchToolCall } from './story-location-assistant-tools';

export type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
export type LocationEntity = IpcResponse<'storyCodex:listEntities'>[number];
export type ProfileFieldSchema = IpcResponse<'storyCodex:listProfileFields'>[number];

export type LocationProfileStatus = 'candidate' | 'confirmed' | 'draft';
export type LocationProfileFieldKey = string;

export type LocationAttributesDraft = {
  readonly access: string;
  readonly atmosphere: string;
  readonly extras: string;
  readonly function: string;
  readonly geography: string;
  readonly inhabitants: string;
  readonly landmarks: string;
  readonly relations_summary: string;
  readonly rules: string;
  readonly secrets: string;
  readonly status: LocationProfileStatus;
  readonly type: string;
  readonly visual: string;
} & Record<string, string>;

export type LocationProfileFieldDefinition = {
  readonly aiEditable?: boolean;
  readonly description: string;
  readonly fieldType?: ProfileFieldSchema['fieldType'];
  readonly includeInContext?: boolean;
  readonly key: LocationProfileFieldKey;
  readonly label: string;
  readonly promptHint?: string;
  readonly rows?: number;
  readonly settings?: ProfileFieldSchema['settings'];
  readonly valueFormat?: ProfileFieldSchema['valueFormat'];
};

export type LocationForm = {
  readonly attributes: LocationAttributesDraft;
  readonly label: string;
  readonly name: string;
  readonly summary: string;
  readonly visibility: StoryEntityVisibility;
};

export type LocationProfileProposal = {
  readonly changes: readonly LocationProfileProposalChange[];
  readonly summary: string;
};

export type LocationProfileProposalChange = {
  readonly field: LocationProposalField;
  readonly id: string;
  readonly label: string;
  readonly nextValue: string;
  readonly previousValue: string;
};

export type LocationProposalField =
  | 'name'
  | 'status'
  | 'summary'
  | 'visibility'
  | LocationProfileFieldKey;

export const profileStatusOptions = [
  { id: 'draft', label: 'Черновик' },
  { id: 'candidate', label: 'Кандидат' },
  { id: 'confirmed', label: 'Подтверждено' },
] satisfies readonly { readonly id: LocationProfileStatus; readonly label: string }[];

const locationProfileFieldKeys = [
  'access',
  'atmosphere',
  'extras',
  'function',
  'geography',
  'inhabitants',
  'landmarks',
  'relations_summary',
  'rules',
  'secrets',
  'type',
  'visual',
] satisfies readonly LocationProfileFieldKey[];

export const profileFieldDefinitions = [
  {
    description:
      'Тип места компактными тегами: дом, деревня, река, лес, маршрут, убежище, социальная точка.',
    key: 'type',
    label: 'type',
  },
  {
    description:
      'SD-friendly location visual prompt: материалы, архитектура, природное окружение, освещение, состояние, заметные объекты.',
    key: 'visual',
    label: 'visual',
    rows: 3,
  },
  {
    description: 'Атмосфера и эмоциональный оттенок места, отдельно от видимых деталей.',
    key: 'atmosphere',
    label: 'atmosphere',
  },
  {
    description: 'Функция места в истории: база, точка встреч, опасная зона, сцена выбора.',
    key: 'function',
    label: 'function',
  },
  {
    description: 'Положение относительно других мест, маршруты, границы и окружение.',
    key: 'geography',
    label: 'geography',
  },
  {
    description: 'Узнаваемые ориентиры: колодец, мост, подпол, вывеска, тропа, дерево.',
    key: 'landmarks',
    label: 'landmarks',
  },
  {
    description: 'Как туда попасть и какие ограничения доступа есть у персонажей.',
    key: 'access',
    label: 'access',
  },
  {
    description: 'Кто обычно присутствует в месте: жители, хозяева, группы, случайные люди.',
    key: 'inhabitants',
    label: 'inhabitants',
  },
  {
    description: 'Секреты, скрытые факты и то, что пользователь пока держит как канон локации.',
    key: 'secrets',
    label: 'secrets',
  },
  {
    description: 'Правила места, запреты, традиции, бытовые или мистические ограничения.',
    key: 'rules',
    label: 'rules',
  },
  {
    description: 'Краткая сводка связей с персонажами, локациями и сценами.',
    key: 'relations_summary',
    label: 'relations_summary',
    rows: 3,
  },
  {
    description: 'Свободные заметки для нюансов, которые не помещаются в теги.',
    key: 'extras',
    label: 'extras',
    rows: 4,
  },
] satisfies readonly LocationProfileFieldDefinition[];

export function createLocationForm(entity: LocationEntity): LocationForm {
  const attributes = normalizeLocationAttributes(entity.attributes);
  const label = entity.label;
  const name = getLocationNarrativeName(entity);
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
): readonly LocationProfileFieldDefinition[] {
  const definitions = sortProfileFields(fields)
    .filter((field) => field.storagePath === `attributes.${field.key}`)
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

export function createAssistantProfile(
  form: LocationForm,
  profileId: string,
  refSlug: string,
  profileDefinitions: readonly LocationProfileFieldDefinition[],
): StoryCharacterAssistantProfile {
  const displayName = `${form.label} (${refSlug})`;

  return {
    description: form.summary,
    displayName,
    fields: profileDefinitions.map((field) => ({
      aiEditable: field.aiEditable !== false,
      description: field.description,
      includeInContext: field.includeInContext !== false,
      key: field.key,
      promptHint: field.promptHint ?? '',
      ...(field.fieldType === undefined ? {} : { fieldType: field.fieldType }),
      ...(field.settings === undefined ? {} : { settings: field.settings }),
      ...(field.valueFormat === undefined ? {} : { valueFormat: field.valueFormat }),
    })),
    id: profileId,
    importance: '',
    name: form.name,
    profile: Object.fromEntries(
      profileDefinitions
        .filter((field) => field.includeInContext !== false)
        .map((field) => [field.key, form.attributes[field.key] ?? '']),
    ),
    refSlug,
    status: form.attributes.status,
    visibility: form.visibility,
  };
}

export function createLocationProfileProposal(
  toolCall: LocationProfilePatchToolCall,
  form: LocationForm,
  profileDefinitions: readonly LocationProfileFieldDefinition[],
): LocationProfileProposal | null {
  const changes: LocationProfileProposalChange[] = [];
  const patch = toolCall.patch;
  const activeFieldKeys = profileDefinitions
    .filter((field) => field.aiEditable !== false)
    .map((field) => field.key);

  addProposalChange(changes, {
    field: 'name',
    label: 'Название',
    nextValue: patch.name,
    previousValue: form.name,
  });
  addProposalChange(changes, {
    field: 'summary',
    label: 'Описание',
    nextValue: patch.description,
    previousValue: form.summary,
  });
  addProposalChange(changes, {
    field: 'visibility',
    label: 'Видимость',
    nextValue: normalizeVisibilityPatch(patch.visibility),
    previousValue: form.visibility,
  });
  addProposalChange(changes, {
    field: 'status',
    label: 'Статус',
    nextValue: normalizeProfileStatusPatch(patch.status),
    previousValue: form.attributes.status,
  });

  if (patch.profile !== undefined) {
    activeFieldKeys.forEach((fieldKey) => {
      addProposalChange(changes, {
        field: fieldKey,
        label: fieldKey,
        nextValue: getPatchProfileValue(patch.profile ?? {}, fieldKey),
        previousValue: form.attributes[fieldKey] ?? '',
      });
    });
  }

  if (changes.length === 0) {
    return null;
  }

  return {
    changes,
    summary: toolCall.summary,
  };
}

export function applyLocationProposalChange(
  form: LocationForm,
  change: LocationProfileProposalChange,
): LocationForm {
  if (change.field === 'name') {
    return { ...form, label: change.nextValue, name: change.nextValue };
  }

  if (change.field === 'summary') {
    return { ...form, summary: change.nextValue };
  }

  if (change.field === 'visibility') {
    const visibility = normalizeVisibilityPatch(change.nextValue);

    return visibility === undefined ? form : { ...form, visibility };
  }

  if (change.field === 'status') {
    const status = normalizeProfileStatusPatch(change.nextValue);

    return status === undefined ? form : { ...form, attributes: { ...form.attributes, status } };
  }

  if (isLocationProfileFieldKey(change.field)) {
    return {
      ...form,
      attributes: {
        ...form.attributes,
        [change.field]: change.nextValue,
      },
    };
  }

  return form;
}

export function createLocationAttributes({
  draft,
  existingAttributes,
  name,
  sourceNodeId,
}: {
  readonly draft: LocationAttributesDraft;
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
    storyLocationProfileVersion: 1,
  };

  locationProfileFieldKeys.forEach((key) => {
    const value = (draft[key] ?? '').trim();

    if (value.length > 0) {
      attributes[key] = value;
    } else {
      delete attributes[key];
    }
  });
  Object.entries(draft).forEach(([key, value]) => {
    if (isReservedLocationDraftKey(key) || isKnownLocationProfileFieldKey(key)) {
      return;
    }

    const trimmedValue = value.trim();

    if (trimmedValue.length > 0) {
      attributes[key] = trimmedValue;
    } else {
      delete attributes[key];
    }
  });

  return attributes;
}

export function findLocationEntity(
  locations: readonly LocationEntity[],
  locationId: string,
): LocationEntity | null {
  return (
    locations.find((location) => location.id === locationId) ??
    locations.find((location) => getSourceNodeId(location.attributes) === locationId) ??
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

export function createLocationAssistantChatKey(locationId: string): string {
  const normalized = locationId
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');

  return `story-location-${normalized || 'entity'}`;
}

export function describeProfileStatus(status: LocationProfileStatus): string {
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

export function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Неизвестная ошибка.';
}

export function getSourceNodeId(attributes: JsonValue | undefined): string | null {
  return getRecordString(toRecord(attributes), 'sourceNodeId') || null;
}

function getLocationNarrativeName(entity: LocationEntity): string {
  const attributeName = getRecordString(toRecord(entity.attributes), 'name');

  return attributeName || entity.label;
}

function normalizeLocationAttributes(value: JsonValue): LocationAttributesDraft {
  const record = toRecord(value);

  const normalized: LocationAttributesDraft = {
    access: getRecordString(record, 'access'),
    atmosphere: getRecordString(record, 'atmosphere'),
    extras: getRecordString(record, 'extras'),
    function: getRecordString(record, 'function'),
    geography: getRecordString(record, 'geography'),
    inhabitants: getRecordString(record, 'inhabitants'),
    landmarks: getRecordString(record, 'landmarks'),
    relations_summary: getRecordString(record, 'relations_summary'),
    rules: getRecordString(record, 'rules'),
    secrets: getRecordString(record, 'secrets'),
    status: normalizeProfileStatus(getRecordString(record, 'profileStatus')),
    type: getRecordString(record, 'type'),
    visual: getRecordString(record, 'visual'),
  };

  Object.entries(record).forEach(([key, value]) => {
    if (isReservedLocationDraftKey(key) || isKnownLocationProfileFieldKey(key)) {
      return;
    }

    normalized[key] = getJsonValueString(value);
  });

  return normalized;
}

function addProposalChange(
  changes: LocationProfileProposalChange[],
  {
    field,
    label,
    nextValue,
    previousValue,
  }: {
    readonly field: LocationProposalField;
    readonly label: string;
    readonly nextValue: string | undefined;
    readonly previousValue: string;
  },
): void {
  const normalizedNext = (nextValue ?? '').trim();

  if (normalizedNext.length === 0 || normalizedNext === previousValue.trim()) {
    return;
  }

  changes.push({
    field,
    id: `${field}-${changes.length}`,
    label,
    nextValue: normalizedNext,
    previousValue,
  });
}

function normalizeProfileStatus(value: string): LocationProfileStatus {
  if (value === 'confirmed') {
    return 'confirmed';
  }

  if (value === 'draft') {
    return 'draft';
  }

  return 'candidate';
}

function normalizeProfileStatusPatch(value: string | undefined): LocationProfileStatus | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (value === 'confirmed' || value === 'Подтверждено') {
    return 'confirmed';
  }

  if (value === 'candidate' || value === 'Кандидат') {
    return 'candidate';
  }

  if (value === 'draft' || value === 'Черновик') {
    return 'draft';
  }

  return undefined;
}

function normalizeVisibilityPatch(value: string | undefined): StoryEntityVisibility | undefined {
  if (value === 'assistant-visible' || value === 'user-visible' || value === 'private') {
    return value;
  }

  return undefined;
}

function getPatchProfileValue(
  profilePatch: Readonly<Record<string, string>>,
  key: LocationProfileFieldKey,
): string | undefined {
  return profilePatch[key] ?? profilePatch[key.replace('_', '-')];
}

function isLocationProfileFieldKey(value: string): value is LocationProfileFieldKey {
  return value.trim().length > 0;
}

function isKnownLocationProfileFieldKey(value: string): boolean {
  return locationProfileFieldKeys.some((fieldKey) => fieldKey === value);
}

function isReservedLocationDraftKey(key: string): boolean {
  return [
    'name',
    'profileStatus',
    'sourceNodeId',
    'status',
    'storyLocationProfileVersion',
  ].includes(key);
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
