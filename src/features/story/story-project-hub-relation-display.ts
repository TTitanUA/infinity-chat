import { formatStoryEntityRef, readStoryEntityNameAttribute } from '@shared/story-entity-refs';
import type { StoryCodexEntity, StoryCodexRelation } from './story-project-hub-map-model';

export type RelationDeleteTarget = {
  readonly details: string;
  readonly id: string;
  readonly title: string;
};

export function createRelationDeleteTarget({
  entities,
  relation,
}: {
  readonly entities: readonly StoryCodexEntity[];
  readonly relation: StoryCodexRelation | null;
}): RelationDeleteTarget | null {
  if (relation === null) {
    return null;
  }

  const entityLabelById = new Map(
    entities.map((entity) => [entity.id, formatRelationEntityReference(entity)] as const),
  );

  return {
    details: getRelationDisplayDetails(relation, entityLabelById),
    id: relation.id,
    title: getRelationDisplayTitle(relation),
  };
}

export function getRelationDisplayTitle(relation: StoryCodexRelation): string {
  return normalizeInlineText(relation.relationType) || 'связь';
}

export function getRelationDisplayDetails(
  relation: StoryCodexRelation,
  entityLabelById: ReadonlyMap<string, string>,
): string {
  return `${entityLabelById.get(relation.sourceEntityId) ?? 'Неизвестная сущность'} -> ${
    entityLabelById.get(relation.targetEntityId) ?? 'Неизвестная сущность'
  }`;
}

function formatRelationEntityReference(entity: StoryCodexEntity): string {
  const name = readStoryEntityNameAttribute(entity.attributes);

  return formatStoryEntityRef({
    id: entity.id,
    kindId: entity.kindId,
    label: entity.label,
    ...(name === undefined ? {} : { name }),
    refSlug: entity.refSlug,
  });
}

function normalizeInlineText(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}
