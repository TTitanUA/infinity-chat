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

  return {
    location: getString(setup.location),
    participantsText: getStringArray(setup.participants)
      .map((entityId) => formatStoryEntityReferenceForDraft(entityId, referenceById))
      .join('\n'),
    npcAgentsText: getNpcAgentIds(setup.npcAgents)
      .map((entityId) => formatStoryEntityReferenceForDraft(entityId, referenceById))
      .join('\n'),
    openingSituation: getString(setup.openingSituation),
    possibleDevelopmentsText: getStringArray(setup.possibleDevelopments).join('\n'),
    playerRoleEntityId: getNullableString(setup.playerRoleEntityId),
    playerRoleInstructions:
      getString(setup.playerRoleInstructions) ||
      emptyStoryScenePreparationDraft.playerRoleInstructions,
    playerRoleLabel: getString(setup.playerRoleLabel) || emptyStoryScenePreparationDraft.playerRoleLabel,
    playerRoleMode: getPlayerRoleMode(setup.playerRoleMode),
    softLengthValue: getSoftLengthValue(setup.softLengthTarget),
    softLengthNote: getSoftLengthNote(setup.softLengthTarget),
    referenceFileIds: getReferenceFileIds(setup.references),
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
  const playerRoleInstructions =
    draft.playerRoleInstructions ?? emptyStoryScenePreparationDraft.playerRoleInstructions;
  const playerRoleLabel = draft.playerRoleLabel ?? emptyStoryScenePreparationDraft.playerRoleLabel;
  const playerRoleMode = draft.playerRoleMode ?? emptyStoryScenePreparationDraft.playerRoleMode;

  return {
    location: draft.location.trim(),
    participants: resolveStorySceneReferenceList(draft.participantsText, referenceIndex),
    npcAgents: resolveStorySceneReferenceList(draft.npcAgentsText, referenceIndex).map((entityId) => ({
      agentMode: 'manual',
      enabled: true,
      entityId,
    })),
    openingSituation: draft.openingSituation.trim(),
    possibleDevelopments: parseStorySceneTextList(draft.possibleDevelopmentsText),
    playerRoleEntityId: resolveStoryScenePlayerRoleValue(
      draft.playerRoleEntityId,
      entityReferences,
      referenceIndex,
    ),
    playerRoleInstructions: playerRoleInstructions.trim(),
    playerRoleLabel: playerRoleLabel.trim() || emptyStoryScenePreparationDraft.playerRoleLabel,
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
  return parseStorySceneTextList(value).map((reference) =>
    resolveStorySceneReferenceValue(reference, referenceIndex),
  ).filter((entityId): entityId is string => entityId !== null);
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
