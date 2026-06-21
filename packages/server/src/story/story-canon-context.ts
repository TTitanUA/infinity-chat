import type { Repositories } from '@main/db/repositories';
import { decodeJson } from '@main/db/json';
import type { ProjectRow, SessionRow, StoryEntityRow, StoryRelationRow } from '@main/db/schema';
import type { StoryCodexEventWithLinks } from '@main/db/repositories/story-codex';
import type { ProviderChatMessage } from '@main/providers/types';
import { formatStoryEntityRef, readStoryEntityNameAttribute } from '@shared/story-entity-refs';
import type { StoryCanonSemanticRetriever } from './story-canon-semantic-retriever';
import { isStoryThemeEntityKindId } from './story-runtime-context';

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
  readonly entities?: readonly StoryEntityRow[];
  readonly semanticQuery?: string;
  readonly semanticRetriever?: StoryCanonSemanticRetriever;
}): Promise<StoryCanonContext> {
  const [entities, projectEvents, sessionEvents, relations] = await Promise.all([
    input.entities === undefined
      ? input.repositories.storyCodex.listEntities({ projectId: input.project.id })
      : Promise.resolve(input.entities),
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
  const semantic = await retrieveSemanticCanon(input);
  const visibleEntities = orderBySemanticIds(
    entities.filter(isProviderVisibleEntity),
    semantic?.entityIds,
  ).slice(0, MAX_CANON_ENTITIES);
  const entityMap = new Map(visibleEntities.map((entity) => [entity.id, entity]));
  const visibleEvents = orderBySemanticIds(
    [...sessionEvents, ...projectEvents].filter(isCanonEvent),
    semantic?.eventIds,
  ).slice(0, MAX_CANON_EVENTS);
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

async function retrieveSemanticCanon(input: {
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly semanticQuery?: string;
  readonly semanticRetriever?: StoryCanonSemanticRetriever;
}) {
  const query = input.semanticQuery?.trim();

  if (input.semanticRetriever === undefined || query === undefined || query.length === 0) {
    return null;
  }

  try {
    return await input.semanticRetriever.retrieve({
      projectId: input.project.id,
      sessionId: input.session.id,
      query,
    });
  } catch {
    return null;
  }
}

function orderBySemanticIds<T extends { readonly id: string }>(
  rows: readonly T[],
  ids: readonly string[] | undefined,
): T[] {
  if (ids === undefined || ids.length === 0) {
    return [...rows];
  }

  const rowById = new Map(rows.map((row) => [row.id, row]));
  const usedIds = new Set<string>();
  const ordered: T[] = [];

  for (const id of ids) {
    const row = rowById.get(id);

    if (row === undefined || usedIds.has(id)) {
      continue;
    }

    ordered.push(row);
    usedIds.add(id);
  }

  for (const row of rows) {
    if (!usedIds.has(row.id)) {
      ordered.push(row);
    }
  }

  return ordered;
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
  const source = entityMap.get(relation.source_entity_id);
  const target = entityMap.get(relation.target_entity_id);

  // Лик Rule/Quest: связь с тематической стороной (правило/квест) — «бред», не отдаём её писателю в
  // канон-контекст «Связи:» (см. [[story-codex-rule-quest-leak]]).
  return (
    relation.status === 'active' &&
    relation.visibility !== 'private' &&
    source !== undefined &&
    target !== undefined &&
    !isStoryThemeEntityKindId(source.kind_id) &&
    !isStoryThemeEntityKindId(target.kind_id)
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
    'Контекст канона истории:',
    'Используй эти утвержденные записи как устойчивые факты истории, пока пользователь явно их не изменит.',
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
    'Сущности:',
    ...entities.map(
      (entity) =>
        `- [${entity.kind_id}] ${formatCanonEntityRef(entity)}${formatOptionalSummary(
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
    'События канона:',
    ...events.map((event) => {
      const scope = event.session_id === sessionId ? 'current-scene' : 'project';
      const linkedEntities = formatEventLinks(event, entityMap);

      return `- [${scope}] ${normalizeInlineText(event.summary)}${linkedEntities}`;
    }),
    '',
  ];
}

function formatCanonEntityRef(entity: StoryEntityRow): string {
  const name = readStoryEntityNameAttribute(decodeJson<unknown>(entity.attributes_json));

  return formatStoryEntityRef({
    id: entity.id,
    kindId: entity.kind_id,
    label: normalizeInlineText(entity.label),
    ...(name === undefined ? {} : { name }),
    refSlug: requireStoryEntityRefSlug(entity),
  });
}

function requireStoryEntityRefSlug(entity: StoryEntityRow): string {
  const refSlug = entity.ref_slug.trim();

  if (refSlug.length === 0) {
    throw new RangeError(`Story entity is missing ref_slug: ${entity.id}.`);
  }

  return refSlug;
}

function formatRelations(
  relations: readonly StoryRelationRow[],
  entityMap: ReadonlyMap<string, StoryEntityRow>,
): string[] {
  if (relations.length === 0) {
    return [];
  }

  const relationLines = relations
    .map((relation) => {
      const source = entityMap.get(relation.source_entity_id);
      const target = entityMap.get(relation.target_entity_id);

      if (source === undefined || target === undefined) {
        return null;
      }

      return `- ${formatCanonEntityRef(source)} -> ${formatCanonEntityRef(
        target,
      )}: ${normalizeInlineText(relation.relation_type)} (strength ${relation.strength})`;
    })
    .filter((line): line is string => line !== null);

  if (relationLines.length === 0) {
    return [];
  }

  return ['Связи:', ...relationLines, ''];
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
        : `${normalizeInlineText(link.role)}=${formatCanonEntityRef(entity)}`;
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
