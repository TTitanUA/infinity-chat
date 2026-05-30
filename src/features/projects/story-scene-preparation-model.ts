import type { IpcRequest, IpcResponse } from '@shared/ipc';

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
  | 'openingSituationRequired';

export type StoryScenePreparationValidationErrors = Partial<
  Record<'location' | 'participantsText' | 'openingSituation', StoryScenePreparationValidationCode>
>;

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

export function deriveStoryScenePreparationDraft(
  session: Session | null,
): StoryScenePreparationDraft {
  const setup = getSceneSetup(session);

  if (!setup) {
    return emptyStoryScenePreparationDraft;
  }

  return {
    location: getString(setup.location),
    participantsText: getStringArray(setup.participants).join('\n'),
    npcAgentsText: getNpcAgentIds(setup.npcAgents).join('\n'),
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
): StoryScenePreparationValidationErrors {
  const errors: StoryScenePreparationValidationErrors = {};

  if (!draft.location.trim()) {
    errors.location = 'locationRequired';
  }

  if (parseStorySceneTextList(draft.participantsText).length === 0) {
    errors.participantsText = 'participantsRequired';
  }

  if (!draft.openingSituation.trim()) {
    errors.openingSituation = 'openingSituationRequired';
  }

  return errors;
}

export function buildStoryScenePreparationPayload(
  draft: StoryScenePreparationDraft,
): PreparationPayload {
  const playerRoleInstructions =
    draft.playerRoleInstructions ?? emptyStoryScenePreparationDraft.playerRoleInstructions;
  const playerRoleLabel = draft.playerRoleLabel ?? emptyStoryScenePreparationDraft.playerRoleLabel;
  const playerRoleMode = draft.playerRoleMode ?? emptyStoryScenePreparationDraft.playerRoleMode;

  return {
    location: draft.location.trim(),
    participants: parseStorySceneTextList(draft.participantsText),
    npcAgents: parseStorySceneTextList(draft.npcAgentsText).map((entityId) => ({
      agentMode: 'manual',
      enabled: true,
      entityId,
    })),
    openingSituation: draft.openingSituation.trim(),
    possibleDevelopments: parseStorySceneTextList(draft.possibleDevelopmentsText),
    playerRoleEntityId: draft.playerRoleEntityId ?? null,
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
