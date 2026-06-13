import type { IpcResponse, JsonValue } from '@shared/ipc';
import type { StoryEntityVisibility } from '@shared/story-codex';
import type { StoryCharacterAssistantProfile } from './story-character-assistant-drawer-model';
import type { GroupProfilePatchToolCall } from './story-group-assistant-tools';

export type GroupEntity = IpcResponse<'storyCodex:listEntities'>[number];
export type ProfileFieldSchema = IpcResponse<'storyCodex:listProfileFields'>[number];

export type GroupProfileStatus = 'candidate' | 'confirmed' | 'draft';
export type GroupProfileFieldKey = string;

export type GroupAttributesDraft = {
  readonly conflicts: string;
  readonly dynamics: string;
  readonly extras: string;
  readonly members_summary: string;
  readonly relations_summary: string;
  readonly role: string;
  readonly rules: string;
  readonly status: GroupProfileStatus;
  readonly type: string;
} & Record<string, string>;

export type GroupProfileFieldDefinition = {
  readonly aiEditable?: boolean;
  readonly description: string;
  readonly fieldType?: ProfileFieldSchema['fieldType'];
  readonly includeInContext?: boolean;
  readonly key: GroupProfileFieldKey;
  readonly label: string;
  readonly promptHint?: string;
  readonly rows?: number;
  readonly settings?: ProfileFieldSchema['settings'];
  readonly valueFormat?: ProfileFieldSchema['valueFormat'];
};

export type GroupForm = {
  readonly attributes: GroupAttributesDraft;
  readonly label: string;
  readonly name: string;
  readonly summary: string;
  readonly visibility: StoryEntityVisibility;
};

export type GroupProfileProposal = {
  readonly changes: readonly GroupProfileProposalChange[];
  readonly summary: string;
};

export type GroupProfileProposalChange = {
  readonly field: GroupProposalField;
  readonly id: string;
  readonly label: string;
  readonly nextValue: string;
  readonly previousValue: string;
};

export type GroupProposalField =
  | 'name'
  | 'status'
  | 'summary'
  | 'visibility'
  | GroupProfileFieldKey;

export const profileStatusOptions = [
  { id: 'draft', label: 'Черновик' },
  { id: 'candidate', label: 'Кандидат' },
  { id: 'confirmed', label: 'Подтверждено' },
] satisfies readonly { readonly id: GroupProfileStatus; readonly label: string }[];

const groupProfileFieldKeys = [
  'type',
  'members_summary',
  'role',
  'dynamics',
  'rules',
  'conflicts',
  'relations_summary',
  'extras',
] satisfies readonly GroupProfileFieldKey[];

export const profileFieldDefinitions = [
  {
    description: 'Тип группы: семья, друзья, жители деревни, клуб, институция, сообщество.',
    key: 'type',
    label: 'type',
  },
  {
    description: 'Кто входит в группу: имена, роли участников, примерный состав.',
    key: 'members_summary',
    label: 'members_summary',
    rows: 3,
  },
  {
    description: 'Зачем группа важна в истории: давление, опора, конфликт, источник событий.',
    key: 'role',
    label: 'role',
  },
  {
    description: 'Внутренняя динамика: настроение, иерархия, союзы, привычные роли, давление.',
    key: 'dynamics',
    label: 'dynamics',
    rows: 3,
  },
  {
    description: 'Явные и негласные правила группы, традиции, запреты и ожидания.',
    key: 'rules',
    label: 'rules',
  },
  {
    description: 'Напряжения и нерешенные проблемы внутри группы или вокруг нее.',
    key: 'conflicts',
    label: 'conflicts',
    rows: 3,
  },
  {
    description: 'Краткая сводка связей с персонажами, локациями, сценами и другими группами.',
    key: 'relations_summary',
    label: 'relations_summary',
    rows: 3,
  },
  {
    description: 'Свободные заметки для нюансов, которые не помещаются в компактные поля.',
    key: 'extras',
    label: 'extras',
    rows: 4,
  },
] satisfies readonly GroupProfileFieldDefinition[];

export function createGroupForm(entity: GroupEntity): GroupForm {
  const attributes = normalizeGroupAttributes(entity.attributes);
  const label = entity.label;
  const name = getGroupNarrativeName(entity);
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
): readonly GroupProfileFieldDefinition[] {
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
  form: GroupForm,
  profileId: string,
  refSlug: string,
  profileDefinitions: readonly GroupProfileFieldDefinition[],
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

export function createGroupProfileProposal(
  toolCall: GroupProfilePatchToolCall,
  form: GroupForm,
  profileDefinitions: readonly GroupProfileFieldDefinition[],
): GroupProfileProposal | null {
  const changes: GroupProfileProposalChange[] = [];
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

export function applyGroupProposalChange(
  form: GroupForm,
  change: GroupProfileProposalChange,
): GroupForm {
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

  if (isGroupProfileFieldKey(change.field)) {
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

export function createGroupAttributes({
  draft,
  existingAttributes,
  name,
  sourceNodeId,
}: {
  readonly draft: GroupAttributesDraft;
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
    storyGroupProfileVersion: 1,
  };

  groupProfileFieldKeys.forEach((key) => {
    const value = (draft[key] ?? '').trim();

    if (value.length > 0) {
      attributes[key] = value;
    } else {
      delete attributes[key];
    }
  });
  Object.entries(draft).forEach(([key, value]) => {
    if (isReservedGroupDraftKey(key) || isKnownGroupProfileFieldKey(key)) {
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

export function findGroupEntity(
  groups: readonly GroupEntity[],
  groupId: string,
): GroupEntity | null {
  return (
    groups.find((group) => group.id === groupId) ??
    groups.find((group) => getSourceNodeId(group.attributes) === groupId) ??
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

export function createGroupAssistantChatKey(groupId: string): string {
  const normalized = groupId
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');

  return `story-group-${normalized || 'entity'}`;
}

export function describeProfileStatus(status: GroupProfileStatus): string {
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

function getGroupNarrativeName(entity: GroupEntity): string {
  const attributeName = getRecordString(toRecord(entity.attributes), 'name');

  return attributeName || entity.label;
}

function normalizeGroupAttributes(value: JsonValue): GroupAttributesDraft {
  const record = toRecord(value);

  const normalized: GroupAttributesDraft = {
    conflicts: getRecordString(record, 'conflicts'),
    dynamics: getRecordString(record, 'dynamics'),
    extras: getRecordString(record, 'extras'),
    members_summary: getRecordString(record, 'members_summary'),
    relations_summary: getRecordString(record, 'relations_summary'),
    role: getRecordString(record, 'role'),
    rules: getRecordString(record, 'rules'),
    status: normalizeProfileStatus(getRecordString(record, 'profileStatus')),
    type: getRecordString(record, 'type'),
  };

  Object.entries(record).forEach(([key, value]) => {
    if (isReservedGroupDraftKey(key) || isKnownGroupProfileFieldKey(key)) {
      return;
    }

    normalized[key] = getJsonValueString(value);
  });

  return normalized;
}

function addProposalChange(
  changes: GroupProfileProposalChange[],
  {
    field,
    label,
    nextValue,
    previousValue,
  }: {
    readonly field: GroupProposalField;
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

function normalizeProfileStatus(value: string): GroupProfileStatus {
  if (value === 'confirmed') {
    return 'confirmed';
  }

  if (value === 'draft') {
    return 'draft';
  }

  return 'candidate';
}

function normalizeProfileStatusPatch(value: string | undefined): GroupProfileStatus | undefined {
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
  key: GroupProfileFieldKey,
): string | undefined {
  return profilePatch[key] ?? profilePatch[key.replace('_', '-')];
}

function isGroupProfileFieldKey(value: string): value is GroupProfileFieldKey {
  return value.trim().length > 0;
}

function isKnownGroupProfileFieldKey(value: string): boolean {
  return groupProfileFieldKeys.some((fieldKey) => fieldKey === value);
}

function isReservedGroupDraftKey(key: string): boolean {
  return ['name', 'profileStatus', 'sourceNodeId', 'status', 'storyGroupProfileVersion'].includes(
    key,
  );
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
