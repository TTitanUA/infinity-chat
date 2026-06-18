import type { IpcRequest, IpcResponse } from '@shared/ipc';
import {
  createStoryEntityReferenceIndex,
  resolveStoryEntityReference,
  type StoryEntityRefLike,
} from '@shared/story-entity-refs';

type Session = NonNullable<IpcResponse<'sessions:get'>>;
type PreparationPayload = IpcRequest<'storyScenes:updatePreparation'>['preparation'];

export type StoryScenePreparationDraft = {
  readonly location: string;
  readonly participantsText: string;
  readonly npcAgentsText: string;
  readonly openingSituation: string;
  readonly possibleDevelopmentsText: string;
  readonly playerRoleEntityId: string | null;
  readonly playerRoleInstructions: string;
  readonly playerRoleLabel: string;
  readonly playerRoleMode: 'character' | 'custom' | 'director' | 'observer';
  readonly softLengthValue: string;
  readonly softLengthNote: string;
  readonly referenceFileIds: readonly string[];
  // Начальные цели на сцену на персонажа (Ф4.3): entityId → текст целей построчно. Посеваются в
  // scene.goals на старте сцены; дальше эволюционируют 9a. Отдельно от авторских persona.goals.
  readonly sceneGoalsByEntityId: Readonly<Record<string, string>>;
};

export type StoryScenePreparationValidationCode =
  | 'locationRequired'
  | 'participantsRequired'
  | 'openingSituationRequired'
  | 'participantsUnknownReference'
  | 'npcAgentsUnknownReference'
  | 'storyEntityReferencesUnavailable';

export type StoryScenePreparationValidationErrors = Partial<
  Record<
    'location' | 'participantsText' | 'npcAgentsText' | 'openingSituation',
    StoryScenePreparationValidationCode
  >
>;

export type StoryScenePreparationValidationOptions = {
  readonly requireCoreFields?: boolean;
  readonly storyEntityReferencesLoaded?: boolean;
};

export type StoryScenePreparationPayloadOptions = {
  readonly storyEntityReferencesLoaded?: boolean;
};

export const emptyStoryScenePreparationDraft: StoryScenePreparationDraft = {
  location: '',
  participantsText: '',
  npcAgentsText: '',
  openingSituation: '',
  possibleDevelopmentsText: '',
  playerRoleEntityId: null,
  playerRoleInstructions:
    'Игрок направляет решения и внимание сцены, но не получает автоматический контроль над телом конкретного персонажа.',
  playerRoleLabel: 'Наблюдатель сцены',
  playerRoleMode: 'observer',
  softLengthValue: '',
  softLengthNote: '',
  referenceFileIds: [],
  sceneGoalsByEntityId: {},
};

const unknownStoryEntityReferenceLabel = 'Неизвестная сущность';

export function deriveStoryScenePreparationDraft(
  session: Session | null,
  entityReferences: readonly StoryEntityRefLike[] = [],
): StoryScenePreparationDraft {
  const setup = getSceneSetup(session);

  if (!setup) {
    return emptyStoryScenePreparationDraft;
  }

  const referenceById = createStoryEntityReferenceIdMap(entityReferences);
  const participants = getStringArray(setup.participants);
  const actorIds = getActorIds(setup.actors);
  const npcAgentIds = getNpcAgentIds(setup.npcAgents);
  const aiPersonalActorIds = getAiPersonalActorIds(setup.actors);

  return {
    location: getString(setup.location),
    participantsText: (participants.length > 0 ? participants : actorIds)
      .map((entityId) => formatStoryEntityReferenceForDraft(entityId, referenceById))
      .join('\n'),
    npcAgentsText: (npcAgentIds.length > 0 ? npcAgentIds : aiPersonalActorIds)
      .map((entityId) => formatStoryEntityReferenceForDraft(entityId, referenceById))
      .join('\n'),
    openingSituation: getString(setup.openingSituation),
    possibleDevelopmentsText: getStringArray(setup.possibleDevelopments).join('\n'),
    playerRoleEntityId: getNullableString(setup.playerRoleEntityId),
    playerRoleInstructions:
      getString(setup.playerRoleInstructions) ||
      emptyStoryScenePreparationDraft.playerRoleInstructions,
    playerRoleLabel:
      getString(setup.playerRoleLabel) || emptyStoryScenePreparationDraft.playerRoleLabel,
    playerRoleMode: getPlayerRoleMode(setup.playerRoleMode),
    softLengthValue: getSoftLengthValue(setup.softLengthTarget),
    softLengthNote: getSoftLengthNote(setup.softLengthTarget),
    referenceFileIds: getReferenceFileIds(setup.references),
    sceneGoalsByEntityId: getActorGoalsText(setup.actors),
  };
}

export function parseStorySceneTextList(value: string): string[] {
  const seen = new Set<string>();
  const items: string[] = [];

  for (const item of value.split(/[\n,]+/)) {
    const trimmed = item.trim();

    if (!trimmed || seen.has(trimmed)) {
      continue;
    }

    seen.add(trimmed);
    items.push(trimmed);
  }

  return items;
}

export function validateStoryScenePreparationDraft(
  draft: StoryScenePreparationDraft,
  entityReferences: readonly StoryEntityRefLike[] = [],
  options: StoryScenePreparationValidationOptions = {},
): StoryScenePreparationValidationErrors {
  const errors: StoryScenePreparationValidationErrors = {};
  const requireCoreFields = options.requireCoreFields ?? true;

  if (requireCoreFields && !draft.location.trim()) {
    errors.location = 'locationRequired';
  }

  if (requireCoreFields && parseStorySceneTextList(draft.participantsText).length === 0) {
    errors.participantsText = 'participantsRequired';
  }

  if (requireCoreFields && !draft.openingSituation.trim()) {
    errors.openingSituation = 'openingSituationRequired';
  }

  const referenceIndex = createStoryEntityReferenceIndexOrNull(
    entityReferences,
    options.storyEntityReferencesLoaded,
  );

  if (referenceIndex === null) {
    if (hasStoryEntityRefSlug(draft.participantsText)) {
      errors.participantsText = 'storyEntityReferencesUnavailable';
    }

    if (hasStoryEntityRefSlug(draft.npcAgentsText)) {
      errors.npcAgentsText = 'storyEntityReferencesUnavailable';
    }
  } else {
    if (hasUnknownStoryEntityReference(draft.participantsText, referenceIndex)) {
      errors.participantsText = 'participantsUnknownReference';
    }

    if (hasUnknownStoryEntityReference(draft.npcAgentsText, referenceIndex)) {
      errors.npcAgentsText = 'npcAgentsUnknownReference';
    }
  }

  return errors;
}

export function buildStoryScenePreparationPayload(
  draft: StoryScenePreparationDraft,
  entityReferences: readonly StoryEntityRefLike[] = [],
  options: StoryScenePreparationPayloadOptions = {},
): PreparationPayload {
  const referenceIndex = createStoryEntityReferenceIndexOrNull(
    entityReferences,
    options.storyEntityReferencesLoaded,
  );
  const playerRoleInstructions = (
    draft.playerRoleInstructions ?? emptyStoryScenePreparationDraft.playerRoleInstructions
  ).trim();
  const playerRoleLabel =
    (draft.playerRoleLabel ?? emptyStoryScenePreparationDraft.playerRoleLabel).trim() ||
    emptyStoryScenePreparationDraft.playerRoleLabel;
  const playerRoleMode = draft.playerRoleMode ?? emptyStoryScenePreparationDraft.playerRoleMode;
  const participants = resolveStorySceneReferenceList(draft.participantsText, referenceIndex);
  const npcAgentIds = resolveStorySceneReferenceList(draft.npcAgentsText, referenceIndex);
  const playerRoleEntityId = resolveStoryScenePlayerRoleValue(
    draft.playerRoleEntityId,
    entityReferences,
    referenceIndex,
  );

  return {
    location: draft.location.trim(),
    participants,
    actors: buildStorySceneActors({
      goalsByEntityId: parseStorySceneGoalsByEntityId(draft.sceneGoalsByEntityId),
      npcAgentIds,
      participants,
      playerRoleEntityId,
      playerRoleInstructions,
      playerRoleLabel,
      playerRoleMode,
    }),
    npcAgents: npcAgentIds.map((entityId) => ({
      agentMode: 'manual',
      enabled: true,
      entityId,
    })),
    openingSituation: draft.openingSituation.trim(),
    possibleDevelopments: parseStorySceneTextList(draft.possibleDevelopmentsText),
    playerRoleEntityId,
    playerRoleInstructions,
    playerRoleLabel,
    playerRoleMode,
    softLengthTarget: {
      unit: 'turns',
      value: parseSoftLengthValue(draft.softLengthValue),
      note: draft.softLengthNote.trim(),
    },
    references: {
      fileIds: [...draft.referenceFileIds],
      memoryItemIds: [],
      storyEntityIds: [],
      storyEventIds: [],
    },
  };
}

function buildStorySceneActors(input: {
  readonly goalsByEntityId: Readonly<Record<string, readonly string[]>>;
  readonly npcAgentIds: readonly string[];
  readonly participants: readonly string[];
  readonly playerRoleEntityId: string | null;
  readonly playerRoleInstructions: string;
  readonly playerRoleLabel: string;
  readonly playerRoleMode: StoryScenePreparationDraft['playerRoleMode'];
}): NonNullable<PreparationPayload['actors']> {
  const remainingNpcAgentIds = new Set(input.npcAgentIds);
  const actors: NonNullable<PreparationPayload['actors']> = [];
  const goalsOf = (entityId: string): string[] => [...(input.goalsByEntityId[entityId] ?? [])];

  for (const entityId of input.participants) {
    const isPlayer = input.playerRoleMode === 'character' && input.playerRoleEntityId === entityId;

    actors.push({
      controller: isPlayer ? 'player' : 'ai-personal',
      entityId,
      goals: goalsOf(entityId),
      instructions: isPlayer ? input.playerRoleInstructions : '',
      roleLabel: isPlayer ? input.playerRoleLabel : '',
    });
    remainingNpcAgentIds.delete(entityId);
  }

  for (const entityId of remainingNpcAgentIds) {
    actors.push({
      controller: 'ai-personal',
      entityId,
      goals: goalsOf(entityId),
      instructions: '',
      roleLabel: '',
    });
  }

  return actors;
}

function createStoryEntityReferenceIdMap(
  entityReferences: readonly StoryEntityRefLike[],
): ReadonlyMap<string, StoryEntityRefLike> {
  return new Map(entityReferences.map((entity) => [entity.id, entity]));
}

function formatStoryEntityReferenceForDraft(
  entityId: string,
  referenceById: ReadonlyMap<string, StoryEntityRefLike>,
): string {
  return referenceById.get(entityId)?.refSlug ?? unknownStoryEntityReferenceLabel;
}

function createStoryEntityReferenceIndexOrNull(
  entityReferences: readonly StoryEntityRefLike[],
  storyEntityReferencesLoaded: boolean | undefined,
): ReturnType<typeof createStoryEntityReferenceIndex> | null {
  const isLoaded = storyEntityReferencesLoaded ?? entityReferences.length > 0;

  return isLoaded ? createStoryEntityReferenceIndex(entityReferences) : null;
}

function resolveStorySceneReferenceValue(
  value: string | null,
  referenceIndex: ReturnType<typeof createStoryEntityReferenceIndex> | null,
): string | null {
  const reference = value?.trim() ?? '';

  if (!reference) {
    return null;
  }

  if (referenceIndex === null) {
    if (isStoryEntityRefSlug(reference)) {
      throw new Error(`Story entity references are required to resolve refSlug: ${reference}`);
    }

    return reference;
  }

  const entity = resolveStoryEntityReference(reference, referenceIndex);

  if (entity === null) {
    throw new Error(`Unknown story entity reference: ${reference}`);
  }

  return entity.id;
}

function resolveStoryScenePlayerRoleValue(
  value: string | null,
  entityReferences: readonly StoryEntityRefLike[],
  referenceIndex: ReturnType<typeof createStoryEntityReferenceIndex> | null,
): string | null {
  const reference = value?.trim() ?? '';

  if (!reference) {
    return null;
  }

  if (referenceIndex === null) {
    if (isStoryEntityRefSlug(reference)) {
      throw new Error(`Story entity references are required to resolve refSlug: ${reference}`);
    }

    return reference;
  }

  if (entityReferences.some((entity) => entity.id === reference)) {
    return reference;
  }

  const entity = resolveStoryEntityReference(reference, referenceIndex);

  if (entity === null) {
    throw new Error(`Unknown story entity reference: ${reference}`);
  }

  return entity.id;
}

function resolveStorySceneReferenceList(
  value: string,
  referenceIndex: ReturnType<typeof createStoryEntityReferenceIndex> | null,
): string[] {
  return parseStorySceneTextList(value)
    .map((reference) => resolveStorySceneReferenceValue(reference, referenceIndex))
    .filter((entityId): entityId is string => entityId !== null);
}

export type StoryScenePresentEntity = {
  readonly entityId: string;
  readonly label: string;
};

/**
 * Список присутствующих персонажей (участники + подключённые агенты), для которых редактируется
 * блок начальных целей. Резолвит refSlug'и черновика в entityId+label через references; если
 * references ещё не загружены — пусто (редактор целей просто не показывается).
 */
export function resolveStoryScenePresentEntities(
  draft: StoryScenePreparationDraft,
  entityReferences: readonly StoryEntityRefLike[] = [],
): StoryScenePresentEntity[] {
  const referenceIndex = createStoryEntityReferenceIndexOrNull(entityReferences, undefined);

  if (referenceIndex === null) {
    return [];
  }

  const seen = new Set<string>();
  const present: StoryScenePresentEntity[] = [];

  for (const reference of [
    ...parseStorySceneTextList(draft.participantsText),
    ...parseStorySceneTextList(draft.npcAgentsText),
  ]) {
    const entity = resolveStoryEntityReference(reference, referenceIndex);

    if (entity === null || seen.has(entity.id)) {
      continue;
    }

    seen.add(entity.id);
    present.push({ entityId: entity.id, label: entity.label || entity.refSlug });
  }

  return present;
}

function getActorGoalsText(value: unknown): Record<string, string> {
  if (!Array.isArray(value)) {
    return {};
  }

  const result: Record<string, string> = {};

  for (const item of value) {
    if (!isRecord(item) || typeof item.entityId !== 'string' || item.entityId.trim().length === 0) {
      continue;
    }

    const goals = Array.isArray(item.goals)
      ? item.goals.filter((goal): goal is string => typeof goal === 'string')
      : [];

    if (goals.length > 0) {
      result[item.entityId] = goals.join('\n');
    }
  }

  return result;
}

function parseStorySceneGoalsByEntityId(
  sceneGoalsByEntityId: Readonly<Record<string, string>> | undefined,
): Record<string, string[]> {
  const result: Record<string, string[]> = {};

  for (const [entityId, text] of Object.entries(sceneGoalsByEntityId ?? {})) {
    const goals = parseStorySceneTextList(text);

    if (goals.length > 0) {
      result[entityId] = goals;
    }
  }

  return result;
}

function hasUnknownStoryEntityReference(
  value: string,
  referenceIndex: ReturnType<typeof createStoryEntityReferenceIndex>,
): boolean {
  return parseStorySceneTextList(value).some(
    (reference) => resolveStoryEntityReference(reference, referenceIndex) === null,
  );
}

function hasStoryEntityRefSlug(value: string): boolean {
  return parseStorySceneTextList(value).some(isStoryEntityRefSlug);
}

function isStoryEntityRefSlug(value: string): boolean {
  return /^[A-Z]{2,}_[A-Z0-9_]+_\d+$/.test(value.trim());
}

function parseSoftLengthValue(value: string): number | null {
  const trimmed = value.trim();

  if (!/^\d+$/.test(trimmed)) {
    return null;
  }

  const parsed = Number(trimmed);

  return Number.isSafeInteger(parsed) ? parsed : null;
}

function getSceneSetup(session: Session | null): Record<string, unknown> | null {
  const settings = session?.settings;

  if (!isRecord(settings) || !isRecord(settings.story) || !isRecord(settings.story.sceneSetup)) {
    return null;
  }

  return settings.story.sceneSetup;
}

function getString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function getNullableString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

function getPlayerRoleMode(value: unknown): StoryScenePreparationDraft['playerRoleMode'] {
  if (value === 'character' || value === 'custom' || value === 'director' || value === 'observer') {
    return value;
  }

  return emptyStoryScenePreparationDraft.playerRoleMode;
}

function getStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter((item): item is string => typeof item === 'string');
}

function getNpcAgentIds(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((item) => (isRecord(item) ? item.entityId : null))
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

function getActorIds(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((item) => (isRecord(item) ? item.entityId : null))
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

function getAiPersonalActorIds(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter((item) => isRecord(item) && item.controller === 'ai-personal')
    .map((item) => item.entityId)
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

function getSoftLengthValue(value: unknown): string {
  if (!isRecord(value) || typeof value.value !== 'number') {
    return '';
  }

  return String(value.value);
}

function getSoftLengthNote(value: unknown): string {
  return isRecord(value) && typeof value.note === 'string' ? value.note : '';
}

function getReferenceFileIds(value: unknown): string[] {
  if (!isRecord(value) || !Array.isArray(value.fileIds)) {
    return [];
  }

  return value.fileIds.filter((item): item is string => typeof item === 'string');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
