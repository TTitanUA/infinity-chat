import {
  deriveStoryScenePreparationDraft,
  parseStorySceneTextList,
  type StoryScenePreparationDraft,
  type StoryScenePreparationValidationErrors,
} from '@features/projects/story-scene-preparation-model';
import type { IpcResponse } from '@shared/ipc';
import {
  formatStoryEntityRef,
  formatStoryEntityReferenceDirectory,
} from '@shared/story-entity-refs';
import type { StorySceneAssistantProfile } from './story-scene-assistant-prompt';
import type { StorySceneForm } from './story-scene-proposals';

export type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
export type StorySceneSession = NonNullable<IpcResponse<'sessions:get'>>;
export type CharacterEntity = IpcResponse<'storyCodex:listEntities'>[number];
export type LocationEntity = IpcResponse<'storyCodex:listEntities'>[number];
export type CharacterAgent = IpcResponse<'storyCharacterAgents:list'>[number];
export type SceneRoleMode = StoryScenePreparationDraft['playerRoleMode'];

export const roleModeOptions = [
  {
    id: 'observer',
    label: 'Наблюдатель',
    summary: 'Игрок направляет внимание и решения без тела конкретного персонажа.',
  },
  {
    id: 'character',
    label: 'За персонажа',
    summary: 'Игрок действует через выбранного персонажа сцены.',
  },
  {
    id: 'director',
    label: 'Режиссер',
    summary: 'Игрок может управлять постановкой, фокусом и последствиями шире персонажа.',
  },
  {
    id: 'custom',
    label: 'Своя роль',
    summary: 'Особое правило роли описано вручную для этой сцены.',
  },
] satisfies readonly {
  readonly id: SceneRoleMode;
  readonly label: string;
  readonly summary: string;
}[];

export const playerCharacterRoleInstructions = 'Игрок действует через выбранного персонажа сцены.';

const unknownStoryEntityReferenceLabel = 'Неизвестная сущность';

export function createSceneForm(
  session: StorySceneSession | null,
  characters: readonly CharacterEntity[] = [],
): StorySceneForm {
  return {
    ...deriveStoryScenePreparationDraft(session, characters),
    title: session?.title ?? '',
  };
}

export function createAssistantProfile({
  characters,
  form,
  locations,
  project,
  sceneId,
}: {
  readonly characters: readonly CharacterEntity[];
  readonly form: StorySceneForm;
  readonly locations: readonly LocationEntity[];
  readonly project: StoryProject;
  readonly sceneId: string;
}): StorySceneAssistantProfile {
  const playerRoleCharacter =
    form.playerRoleEntityId === null
      ? null
      : (characters.find((character) => character.id === form.playerRoleEntityId) ?? null);

  return {
    entityReferenceDirectory: formatStoryEntityReferenceDirectory([...characters, ...locations]),
    location: form.location,
    npcAgentsText: form.npcAgentsText,
    openingSituation: form.openingSituation,
    participantsText: form.participantsText,
    playerRoleRefSlug: playerRoleCharacter?.refSlug ?? null,
    playerRoleInstructions: form.playerRoleInstructions,
    playerRoleLabel: form.playerRoleLabel,
    playerRoleMode: form.playerRoleMode,
    possibleDevelopmentsText: form.possibleDevelopmentsText,
    projectTitle: project.title,
    sceneId,
    softLengthNote: form.softLengthNote,
    softLengthValue: form.softLengthValue,
    title: form.title,
    availableCharacters: characters.map((character) => ({
      label: character.label,
      refSlug: character.refSlug,
      summary: character.summary,
    })),
    availableLocations: locations.map((location) => ({
      label: location.label,
      refSlug: location.refSlug,
      summary: location.summary,
    })),
  };
}

export function updateSceneReferenceText(
  value: string,
  refSlug: string,
  selected: boolean,
): string {
  const references = parseStorySceneTextList(value).filter((item) => item !== refSlug);

  if (!selected) {
    return references.join('\n');
  }

  return [...references, refSlug].join('\n');
}

export function isSceneReferenceSelected(value: string, entity: CharacterEntity): boolean {
  const references = parseStorySceneTextList(value);

  return (
    references.includes(entity.refSlug) ||
    references.includes(entity.id) ||
    references.includes(entity.label)
  );
}

export function getSelectedParticipantCharacters(
  participantsText: string,
  characters: readonly CharacterEntity[],
): CharacterEntity[] {
  const charactersById = new Map(characters.map((character) => [character.id, character]));
  const charactersByRefSlug = new Map(
    characters.map((character) => [character.refSlug, character]),
  );
  const charactersByLabel = new Map(characters.map((character) => [character.label, character]));
  const selectedCharacters: CharacterEntity[] = [];
  const selectedIds = new Set<string>();

  for (const reference of parseStorySceneTextList(participantsText)) {
    const character =
      charactersByRefSlug.get(reference) ??
      charactersById.get(reference) ??
      charactersByLabel.get(reference);

    if (character === undefined || selectedIds.has(character.id)) {
      continue;
    }

    selectedIds.add(character.id);
    selectedCharacters.push(character);
  }

  return selectedCharacters;
}

export function describeParticipantText(
  participantsText: string,
  characters: readonly CharacterEntity[],
): string {
  const namesById = new Map(
    characters.map((character) => [character.id, formatStoryEntityRef(character)]),
  );
  const namesByRefSlug = new Map(
    characters.map((character) => [character.refSlug, formatStoryEntityRef(character)]),
  );
  const participants = parseStorySceneTextList(participantsText).map(
    (item) => namesByRefSlug.get(item) ?? namesById.get(item) ?? unknownStoryEntityReferenceLabel,
  );

  return participants.length > 0 ? participants.join(', ') : 'Участники пока не заданы.';
}

export function describeScenePhase(phase: string): string {
  switch (phase) {
    case 'completed':
      return 'Завершена';
    case 'playing':
      return 'Идет';
    case 'ready':
      return 'Готова';
    default:
      return 'Черновик';
  }
}

export function getStoryScenePhase(session: StorySceneSession | null): string {
  const story = getStorySettings(session);

  return typeof story?.phase === 'string' ? story.phase : 'draft';
}

export function isStorySceneSession(session: StorySceneSession): boolean {
  const story = getStorySettings(session);

  return story?.sessionKind === 'scene';
}

export function createSceneAssistantChatKey(sceneId: string): string {
  const normalized = sceneId
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');

  return `story-scene-${normalized || 'scene'}`;
}

export function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }

  return fallback;
}

export function clearStorySceneValidationError(
  errors: StoryScenePreparationValidationErrors,
  field: keyof StoryScenePreparationValidationErrors,
): StoryScenePreparationValidationErrors {
  if (!errors[field]) {
    return errors;
  }

  const nextErrors = { ...errors };
  delete nextErrors[field];

  return nextErrors;
}

function getStorySettings(session: StorySceneSession | null): Record<string, unknown> | null {
  const settings = session?.settings;

  if (!isRecord(settings) || !isRecord(settings.story)) {
    return null;
  }

  return settings.story;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
