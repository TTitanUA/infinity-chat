import type { Repositories } from '@main/db/repositories';
import type { ProjectRow, SessionRow, StoryEntityRow, StoryRelationRow } from '@main/db/schema';
import type { StoryCodexEventWithLinks } from '@main/db/repositories/story-codex';
import type { ProviderChatMessage } from '@main/providers/types';

export type StoryCanonContext = {
  readonly message: ProviderChatMessage | null;
  readonly entityCount: number;
  readonly eventCount: number;
  readonly relationCount: number;
};

const MAX_CANON_ENTITIES = 80;
const MAX_CANON_EVENTS = 60;
const MAX_CANON_RELATIONS = 80;

export async function buildStoryCanonContext(input: {
  readonly repositories: Repositories;
  readonly project: ProjectRow;
  readonly session: SessionRow;
}): Promise<StoryCanonContext> {
  const [entities, projectEvents, sessionEvents, relations] = await Promise.all([
    input.repositories.storyCodex.listEntities({ projectId: input.project.id }),
    input.repositories.storyCodex.listEvents({
      projectId: input.project.id,
      sessionId: null,
    }),
    input.repositories.storyCodex.listEvents({
      projectId: input.project.id,
      sessionId: input.session.id,
    }),
    input.repositories.storyCodex.listRelations({ projectId: input.project.id }),
  ]);
  const visibleEntities = entities.filter(isProviderVisibleEntity).slice(0, MAX_CANON_ENTITIES);
  const entityMap = new Map(visibleEntities.map((entity) => [entity.id, entity]));
  const visibleEvents = [...sessionEvents, ...projectEvents]
    .filter(isCanonEvent)
    .slice(0, MAX_CANON_EVENTS);
  const visibleRelations = relations
    .filter((relation) => isProviderVisibleRelation(relation, entityMap))
    .slice(0, MAX_CANON_RELATIONS);
  const content = formatStoryCanonContext({
    entities: visibleEntities,
    events: visibleEvents,
    relations: visibleRelations,
    entityMap,
    sessionId: input.session.id,
  });

  return {
    message: content === null ? null : { role: 'system', content },
    entityCount: visibleEntities.length,
    eventCount: visibleEvents.length,
    relationCount: visibleRelations.length,
  };
}

function isProviderVisibleEntity(entity: StoryEntityRow): boolean {
  return entity.status === 'active' && entity.visibility !== 'private';
}

function isCanonEvent(event: StoryCodexEventWithLinks): boolean {
  return event.status === 'canon';
}

function isProviderVisibleRelation(
  relation: StoryRelationRow,
  entityMap: ReadonlyMap<string, StoryEntityRow>,
): boolean {
  return (
    relation.status === 'active' &&
    relation.visibility !== 'private' &&
    entityMap.has(relation.source_entity_id) &&
    entityMap.has(relation.target_entity_id)
  );
}

function formatStoryCanonContext(input: {
  readonly entities: readonly StoryEntityRow[];
  readonly events: readonly StoryCodexEventWithLinks[];
  readonly relations: readonly StoryRelationRow[];
  readonly entityMap: ReadonlyMap<string, StoryEntityRow>;
  readonly sessionId: string;
}): string | null {
  if (input.entities.length === 0 && input.events.length === 0 && input.relations.length === 0) {
    return null;
  }

  return [
    'Story canon context:',
    'Use these approved continuity records as durable story facts unless the user explicitly changes them.',
    '',
    ...formatEntities(input.entities),
    ...formatEvents(input.events, input.entityMap, input.sessionId),
    ...formatRelations(input.relations, input.entityMap),
  ].join('\n');
}

function formatEntities(entities: readonly StoryEntityRow[]): string[] {
  if (entities.length === 0) {
    return [];
  }

  return [
    'Entities:',
    ...entities.map(
      (entity) =>
        `- [${entity.kind_id}] ${normalizeInlineText(entity.name)}${formatOptionalSummary(
          entity.summary,
        )}`,
    ),
    '',
  ];
}

function formatEvents(
  events: readonly StoryCodexEventWithLinks[],
  entityMap: ReadonlyMap<string, StoryEntityRow>,
  sessionId: string,
): string[] {
  if (events.length === 0) {
    return [];
  }

  return [
    'Canon events:',
    ...events.map((event) => {
      const scope = event.session_id === sessionId ? 'current-scene' : 'project';
      const linkedEntities = formatEventLinks(event, entityMap);

      return `- [${scope}] ${normalizeInlineText(event.summary)}${linkedEntities}`;
    }),
    '',
  ];
}

function formatRelations(
  relations: readonly StoryRelationRow[],
  entityMap: ReadonlyMap<string, StoryEntityRow>,
): string[] {
  if (relations.length === 0) {
    return [];
  }

  return [
    'Relations:',
    ...relations.map((relation) => {
      const source = entityMap.get(relation.source_entity_id);
      const target = entityMap.get(relation.target_entity_id);

      return `- ${normalizeInlineText(source?.name ?? relation.source_entity_id)} -> ${normalizeInlineText(
        target?.name ?? relation.target_entity_id,
      )}: ${normalizeInlineText(relation.relation_type)} (strength ${relation.strength})`;
    }),
    '',
  ];
}

function formatEventLinks(
  event: StoryCodexEventWithLinks,
  entityMap: ReadonlyMap<string, StoryEntityRow>,
): string {
  const links = event.entity_links
    .map((link) => {
      const entity = entityMap.get(link.entity_id);

      return entity === undefined
        ? null
        : `${normalizeInlineText(link.role)}=${normalizeInlineText(entity.name)}`;
    })
    .filter((link): link is string => link !== null);

  return links.length === 0 ? '' : `; links: ${links.join(', ')}`;
}

function formatOptionalSummary(summary: string): string {
  const normalized = normalizeInlineText(summary);

  return normalized.length === 0 ? '' : `: ${normalized}`;
}

function normalizeInlineText(value: string): string {
  return value.replace(/\s+/gu, ' ').trim();
}
