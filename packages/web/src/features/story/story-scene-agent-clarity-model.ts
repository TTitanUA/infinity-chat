import { parseStorySceneTextList } from '@features/projects/story-scene-preparation-model';
import {
  createStoryEntityReferenceIndex,
  resolveStoryEntityReference,
} from '@shared/story-entity-refs';
import type { CharacterEntity, SceneRoleMode } from './story-scene-screen-model';

export type StorySceneAgentClarityTone = 'success' | 'warning' | 'muted';
export type StorySceneAgentClarityDescriptor = {
  label: string;
  description: string;
  tone: StorySceneAgentClarityTone;
};
export type StorySceneAgentClarityRow = {
  readonly character: CharacterEntity;
  readonly isParticipant: boolean;
  readonly selectedForScene: boolean;
  readonly controller: StorySceneAgentClarityDescriptor;
};

export type BuildStorySceneAgentClarityRowsInput = {
  readonly characters: readonly CharacterEntity[];
  readonly participantsText: string;
  readonly playerRoleEntityId: string | null;
  readonly playerRoleMode: SceneRoleMode;
};

export function buildStorySceneAgentClarityRows(
  input: BuildStorySceneAgentClarityRowsInput,
): StorySceneAgentClarityRow[] {
  const referenceIndex = createStoryEntityReferenceIndex(input.characters);
  const charactersById = new Map(input.characters.map((character) => [character.id, character]));
  const participantIds = resolveCharacterReferenceSet(
    input.participantsText,
    charactersById,
    referenceIndex,
  );
  const playerRoleEntityId = resolveCharacterReference(
    input.playerRoleEntityId,
    charactersById,
    referenceIndex,
  );

  return input.characters.map((character) => {
    const isParticipant = participantIds.has(character.id);
    const isPlayerControlled =
      isParticipant && input.playerRoleMode === 'character' && playerRoleEntityId === character.id;
    const selectedForScene = isParticipant && !isPlayerControlled;

    return {
      character,
      isParticipant,
      selectedForScene,
      controller: describeController({
        isParticipant,
        isPlayerControlled,
      }),
    };
  });
}

function describeController(input: {
  readonly isParticipant: boolean;
  readonly isPlayerControlled: boolean;
}): StorySceneAgentClarityDescriptor {
  if (input.isPlayerControlled) {
    return {
      label: 'Игрок управляет',
      description: 'Игрок управляет персонажем в сцене.',
      tone: 'success',
    };
  }

  if (input.isParticipant) {
    return {
      label: 'AI-персонаж сцены',
      description: 'Персонаж участвует в сцене и выбран для личного AI хода.',
      tone: 'success',
    };
  }

  return {
    label: 'Не выбран',
    description: 'Персонаж доступен, но не участвует в этой сцене.',
    tone: 'muted',
  };
}

function resolveCharacterReferenceSet(
  value: string,
  charactersById: ReadonlyMap<string, CharacterEntity>,
  referenceIndex: ReturnType<typeof createStoryEntityReferenceIndex<CharacterEntity>>,
): ReadonlySet<string> {
  const entityIds = new Set<string>();

  for (const reference of parseStorySceneTextList(value)) {
    const entityId = resolveCharacterReference(reference, charactersById, referenceIndex);

    if (entityId !== null) {
      entityIds.add(entityId);
    }
  }

  return entityIds;
}

function resolveCharacterReference(
  value: string | null,
  charactersById: ReadonlyMap<string, CharacterEntity>,
  referenceIndex: ReturnType<typeof createStoryEntityReferenceIndex<CharacterEntity>>,
): string | null {
  const reference = value?.trim() ?? '';

  if (!reference) {
    return null;
  }

  return (
    charactersById.get(reference)?.id ??
    resolveStoryEntityReference(reference, referenceIndex)?.id ??
    null
  );
}
