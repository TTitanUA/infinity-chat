import { parseStorySceneTextList } from '@features/projects/story-scene-preparation-model';
import {
  createStoryEntityReferenceIndex,
  resolveStoryEntityReference,
} from '@shared/story-entity-refs';
import type { CharacterAgent, CharacterEntity, SceneRoleMode } from './story-scene-screen-model';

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
  readonly agentStatus: StorySceneAgentClarityDescriptor;
};

export type BuildStorySceneAgentClarityRowsInput = {
  readonly characters: readonly CharacterEntity[];
  readonly characterAgents: readonly CharacterAgent[];
  readonly npcAgentsText: string;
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
  const npcAgentIds = resolveCharacterReferenceSet(
    input.npcAgentsText,
    charactersById,
    referenceIndex,
  );
  const playerRoleEntityId = resolveCharacterReference(
    input.playerRoleEntityId,
    charactersById,
    referenceIndex,
  );
  const agentsByEntityId = new Map(input.characterAgents.map((agent) => [agent.entityId, agent]));

  return input.characters.map((character) => {
    const isParticipant = participantIds.has(character.id);
    const isPlayerControlled =
      isParticipant && input.playerRoleMode === 'character' && playerRoleEntityId === character.id;
    const selectedForScene =
      (isParticipant && !isPlayerControlled) || (!isParticipant && npcAgentIds.has(character.id));

    return {
      character,
      isParticipant,
      selectedForScene,
      controller: describeController({
        isParticipant,
        isPlayerControlled,
        selectedForScene,
      }),
      agentStatus: describeAgentStatus({
        agent: agentsByEntityId.get(character.id) ?? null,
        isPlayerControlled,
        selectedForScene,
      }),
    };
  });
}

function describeController(input: {
  readonly isParticipant: boolean;
  readonly isPlayerControlled: boolean;
  readonly selectedForScene: boolean;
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

  if (input.selectedForScene) {
    return {
      label: 'Дополнительный AI-персонаж',
      description: 'Персонаж не участник сцены, но добавлен отдельным AI-персонажем.',
      tone: 'success',
    };
  }

  return {
    label: 'Не выбран',
    description: 'Персонаж доступен, но не участвует в этой сцене.',
    tone: 'muted',
  };
}

function describeAgentStatus(input: {
  readonly agent: CharacterAgent | null;
  readonly isPlayerControlled: boolean;
  readonly selectedForScene: boolean;
}): StorySceneAgentClarityDescriptor {
  if (input.isPlayerControlled) {
    return {
      label: 'AI не выбран',
      description: 'Персонажем управляет игрок, отдельный AI ход не запускается.',
      tone: 'muted',
    };
  }

  if (!input.selectedForScene) {
    return {
      label: 'Доступен',
      description: 'Персонаж не выбран для AI хода в этой сцене.',
      tone: 'muted',
    };
  }

  if (input.agent === null) {
    return {
      label: 'Агент не найден',
      description: 'Для выбранного AI-персонажа нет строки агента.',
      tone: 'warning',
    };
  }

  if (input.agent.enabled) {
    return {
      label: 'Агент включен',
      description: 'Агент уже включен и будет участвовать при старте сцены.',
      tone: 'success',
    };
  }

  if (input.agent.id === null) {
    return {
      label: 'Включится при запуске',
      description: 'Черновой агент выключен сейчас, но старт сцены включит его автоматически.',
      tone: 'warning',
    };
  }

  return {
    label: 'Агент выключен',
    description: 'Сохраненный выключенный агент не включается автоматически при старте сцены.',
    tone: 'warning',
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
