import type { IpcResponse, JsonValue } from '@shared/ipc';
import type { StoryEntityVisibility } from '@shared/story-codex';
import type { CharacterProfilePatchToolCall } from './story-character-assistant-tools';
import type { StoryCharacterAssistantProfile } from './story-character-assistant-drawer-model';

export type CharacterEntity = IpcResponse<'storyCodex:listEntities'>[number];
export type CharacterAgent = IpcResponse<'storyCharacterAgents:list'>[number];
export type ProfileFieldSchema = IpcResponse<'storyCodex:listProfileFields'>[number];
export type StoryRelation = IpcResponse<'storyCodex:listRelations'>[number];

export type CharacterProfileStatus = 'candidate' | 'confirmed' | 'draft';
export type CharacterProfileFieldKey =
  | 'age'
  | 'appearance'
  | 'clothing'
  | 'extras'
  | 'fears'
  | 'gender'
  | 'goals'
  | 'manners'
  | 'personality'
  | 'relations_summary'
  | 'role';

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

export type CharacterProfileProposal = {
  readonly changes: readonly CharacterProfileProposalChange[];
  readonly summary: string;
};

export type CharacterProfileProposalChange = {
  readonly field: CharacterProposalField;
  readonly id: string;
  readonly label: string;
  readonly nextValue: string;
  readonly previousValue: string;
};

export type CharacterProposalField =
  | 'importance'
  | 'name'
  | 'status'
  | 'summary'
  | 'visibility'
  | CharacterProfileFieldKey;

export type RelationRow = {
  readonly id: string;
  readonly label: string;
  readonly meta: string;
};

const unknownStoryEntityLabel = 'Неизвестная сущность';

export const profileStatusOptions = [
  { id: 'draft', label: 'Черновик' },
  { id: 'candidate', label: 'Кандидат' },
  { id: 'confirmed', label: 'Подтверждено' },
] satisfies readonly { readonly id: CharacterProfileStatus; readonly label: string }[];

const characterProfileFieldKeys = [
  'age',
  'appearance',
  'clothing',
  'extras',
  'fears',
  'gender',
  'goals',
  'manners',
  'personality',
  'relations_summary',
  'role',
] satisfies readonly CharacterProfileFieldKey[];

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

export function createCharacterProfileProposal(
  toolCall: CharacterProfilePatchToolCall,
  form: CharacterForm,
  profileDefinitions: readonly CharacterProfileFieldDefinition[],
): CharacterProfileProposal | null {
  const changes: CharacterProfileProposalChange[] = [];
  const patch = toolCall.patch;
  const activeFieldKeys = profileDefinitions
    .filter((field) => field.aiEditable !== false)
    .map((field) => field.key);

  addProposalChange(changes, {
    field: 'name',
    label: 'Имя',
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
  addProposalChange(changes, {
    field: 'importance',
    label: 'Важность',
    nextValue: patch.importance ? normalizeImportanceInput(patch.importance) : undefined,
    previousValue: form.attributes.importance,
  });

  const profilePatch = patch.profile ?? {};
  const explicitAge = getPatchProfileValue(profilePatch, 'age');
  const appearancePatch = getPatchProfileValue(profilePatch, 'appearance');
  const extractedAge =
    explicitAge === undefined && activeFieldKeys.includes('age')
      ? extractAgeTokenFromAppearance(appearancePatch)
      : null;

  if (extractedAge !== null) {
    addProposalChange(changes, {
      field: 'age',
      label: 'age',
      nextValue: extractedAge,
      previousValue: form.attributes.age,
    });
  }

  activeFieldKeys.forEach((fieldKey) => {
    const patchValue = getPatchProfileValue(profilePatch, fieldKey);

    if (patchValue === undefined) {
      return;
    }

    addProposalChange(changes, {
      field: fieldKey,
      label: fieldKey,
      nextValue:
        fieldKey === 'appearance'
          ? stripAgeFromAppearance(patchValue, explicitAge ?? extractedAge ?? form.attributes.age)
          : patchValue,
      previousValue: form.attributes[fieldKey],
    });
  });

  if (changes.length === 0) {
    return null;
  }

  return {
    changes,
    summary: toolCall.summary,
  };
}

export function applyCharacterProposalChange(
  form: CharacterForm,
  change: CharacterProfileProposalChange,
): CharacterForm {
  if (change.field === 'name') {
    return { ...form, name: change.nextValue };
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

  if (change.field === 'importance') {
    return {
      ...form,
      attributes: {
        ...form.attributes,
        importance: normalizeImportanceInput(change.nextValue),
      },
    };
  }

  if (isCharacterProfileFieldKey(change.field)) {
    return {
      ...form,
      attributes: {
        ...form.attributes,
        [change.field]:
          change.field === 'appearance'
            ? stripAgeFromAppearance(change.nextValue, form.attributes.age)
            : change.nextValue,
      },
    };
  }

  return form;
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

export function createRelationRows({
  characterId,
  characters,
  relations,
}: {
  readonly characterId: string;
  readonly characters: readonly CharacterEntity[];
  readonly relations: readonly StoryRelation[];
}): readonly RelationRow[] {
  const namesById = new Map(
    characters.map((character) => [character.id, formatStoryEntityRef(character)]),
  );
  return relations
    .filter(
      (relation) =>
        relation.sourceEntityId === characterId || relation.targetEntityId === characterId,
    )
    .map((relation) => ({
      id: relation.id,
      label: relation.relationType,
      meta: `${namesById.get(relation.sourceEntityId) ?? unknownStoryEntityLabel} -> ${
        namesById.get(relation.targetEntityId) ?? unknownStoryEntityLabel
      }`,
    }));
}

export function findCharacterEntity(
  characters: readonly CharacterEntity[],
  characterId: string,
): CharacterEntity | null {
  return (
    characters.find((character) => character.id === characterId) ??
    characters.find((character) => getSourceNodeId(character.attributes) === characterId) ??
    null
  );
}

export function upsertCharacter(
  characters: readonly CharacterEntity[],
  savedEntity: CharacterEntity,
): readonly CharacterEntity[] {
  if (characters.some((character) => character.id === savedEntity.id)) {
    return characters.map((character) =>
      character.id === savedEntity.id ? savedEntity : character,
    );
  }

  return [...characters, savedEntity];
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

export function createCharacterAssistantChatKey(sourceNodeId: string): string {
  const normalized = sourceNodeId
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 86);

  return `story-character-${normalized || 'entity'}`;
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }

  return 'Не удалось сохранить персонажа.';
}

export function getDeleteErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }

  return 'Не удалось удалить персонажа.';
}

function getCharacterNarrativeName(entity: CharacterEntity): string {
  const attributeName = getRecordString(toRecord(entity.attributes), 'name');

  return attributeName || entity.label;
}

function addProposalChange(
  changes: CharacterProfileProposalChange[],
  {
    field,
    label,
    nextValue,
    previousValue,
  }: {
    readonly field: CharacterProposalField;
    readonly label: string;
    readonly nextValue: string | undefined;
    readonly previousValue: string;
  },
): void {
  if (nextValue === undefined) {
    return;
  }

  const normalizedNextValue = nextValue.trim();

  if (normalizedNextValue === previousValue.trim()) {
    return;
  }

  changes.push({
    field,
    id: field,
    label,
    nextValue: normalizedNextValue,
    previousValue,
  });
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

function formatStoryEntityRef(entity: CharacterEntity): string {
  return `${entity.label} (${entity.refSlug})`;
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

function normalizeProfileStatusPatch(
  value: string | undefined,
): CharacterProfileStatus | undefined {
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

function normalizeImportanceInput(value: string): string {
  return String(normalizeImportanceNumber(value));
}

function normalizeImportanceNumber(value: string): number {
  const parsed = Number.parseInt(value, 10);

  if (!Number.isFinite(parsed)) {
    return 0;
  }

  return Math.max(0, Math.min(5, parsed));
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

function getPatchProfileValue(
  profilePatch: Readonly<Record<string, string>>,
  key: CharacterProfileFieldKey,
): string | undefined {
  return profilePatch[key] ?? profilePatch[key.replace('_', '-')];
}

function isCharacterProfileFieldKey(value: string): value is CharacterProfileFieldKey {
  return characterProfileFieldKeys.some((fieldKey) => fieldKey === value);
}

function toCharacterProfileFieldKey(value: string): CharacterProfileFieldKey | null {
  return isCharacterProfileFieldKey(value) ? value : null;
}

function stripAgeFromAppearance(value: string | undefined, age: string | undefined): string {
  if (value === undefined) {
    return '';
  }

  return value
    .split(';')
    .map((token) => token.trim())
    .filter((token) => token.length > 0 && !isAgeOnlyToken(token, age))
    .join('; ');
}

function extractAgeTokenFromAppearance(value: string | undefined): string | null {
  if (value === undefined) {
    return null;
  }

  return (
    value
      .split(';')
      .map((token) => token.trim())
      .find((token) => isAgeOnlyToken(token, undefined)) ?? null
  );
}

function isAgeOnlyToken(token: string, age: string | undefined): boolean {
  const normalizedToken = normalizeLooseText(token);
  const normalizedAge = normalizeLooseText(age ?? '');

  if (normalizedAge.length > 0 && normalizedToken === normalizedAge) {
    return true;
  }

  return /^(?:около\s+)?\d{1,3}\s*(?:лет|года|год)$/i.test(normalizedToken);
}

function normalizeLooseText(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function getSourceNodeId(attributes: JsonValue | undefined): string | null {
  return getRecordString(toRecord(attributes), 'sourceNodeId') || null;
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
