import type { IpcResponse } from '@shared/ipc';
import { formatStoryEntityRef as formatSharedStoryEntityRef } from '@shared/story-entity-refs';
import { getSourceNodeId, type CharacterEntity } from './story-character-profile-model';

export type {
  CharacterAgent,
  CharacterAgentDraft,
  CharacterAttributesDraft,
  CharacterEntity,
  CharacterForm,
  CharacterProfileFieldDefinition,
  CharacterProfileFieldKey,
  CharacterProfileStatus,
  ProfileFieldSchema,
} from './story-character-profile-model';
export {
  characterGenderOptions,
  createActiveProfileFieldDefinitions,
  createAgentConfig,
  createAssistantProfile,
  createCharacterAttributes,
  createCharacterForm,
  describeProfileStatus,
  describeVisibility,
  filterProfileFieldDefinitionsByGender,
  getSourceNodeId,
  profileFieldDefinitions,
  profileStatusOptions,
  sortProfileFields,
} from './story-character-profile-model';
export type {
  CharacterAgentProposal,
  CharacterAgentProposalChange,
  CharacterAgentProposalField,
  CharacterProfileProposal,
  CharacterProfileProposalChange,
  CharacterProposalField,
} from './story-character-profile-proposal-model';
export {
  applyCharacterAgentProposalChange,
  applyCharacterProposalChange,
  createCharacterAgentProposal,
  createCharacterProfileProposal,
} from './story-character-profile-proposal-model';

export type StoryRelation = IpcResponse<'storyCodex:listRelations'>[number];

export type RelationRow = {
  readonly id: string;
  readonly label: string;
  readonly meta: string;
};

const unknownStoryEntityLabel = 'Неизвестная сущность';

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

function formatStoryEntityRef(entity: CharacterEntity): string {
  const name = entity.name?.trim() ?? '';

  return formatSharedStoryEntityRef({
    id: entity.id,
    kindId: entity.kindId,
    label: entity.label,
    ...(name.length === 0 ? {} : { name }),
    refSlug: entity.refSlug,
  });
}
