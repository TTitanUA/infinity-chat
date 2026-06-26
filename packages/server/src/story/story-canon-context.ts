import type { Repositories } from '@main/db/repositories';
import { decodeJson } from '@main/db/json';
import type { ProjectRow, SessionRow, StoryEntityRow } from '@main/db/schema';
import type { StoryCodexEventWithLinks } from '@main/db/repositories/story-codex';
import type { ProviderChatMessage } from '@main/providers/types';
import { formatStoryEntityRef, readStoryEntityNameAttribute } from '@shared/story-entity-refs';
import { reachFromEntityVisibility } from '@shared/story-knowledge-reach';
import type { StoryCanonSemanticRetriever } from './story-canon-semantic-retriever';

export type StoryCanonContext = {
  readonly message: ProviderChatMessage | null;
  readonly entityCount: number;
  readonly eventCount: number;
};

const MAX_CANON_ENTITIES = 80;
const MAX_CANON_EVENTS = 60;

export async function buildStoryCanonContext(input: {
  readonly repositories: Repositories;
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly entities?: readonly StoryEntityRow[];
  readonly semanticQuery?: string;
  readonly semanticRetriever?: StoryCanonSemanticRetriever;
}): Promise<StoryCanonContext> {
  const [entities, projectEvents, sessionEvents] = await Promise.all([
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
  // Связи в канон НЕ входят (Ф2/П5): канон = плоские мирознаемые факты; связи живут per-holder
  // (story_relations с reach) и инъектятся как кандидаты/факты per-NPC, не в общий канон-блок.
  const content = formatStoryCanonContext({
    entities: visibleEntities,
    events: visibleEvents,
    entityMap,
    sessionId: input.session.id,
  });

  return {
    message: content === null ? null : { role: 'system', content },
    entityCount: visibleEntities.length,
    eventCount: visibleEvents.length,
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

// Канон (Ф3) = срез ПРАВДЫ с reach=все (мирознаемые факты), не отдельный kind/таблица. Членство
// сущности в каноне выражаем через тот же reach-примитив, что и relation-файрвол (Ф1): её видимость
// маппится в reach, и в канон попадает лишь мирознаемая (reach.all). Поведение тождественно прежнему
// `visibility !== 'private'`, но «что считается каноном» теперь живёт в одном примитиве, а не в ad-hoc
// строковой проверке (централизация файрволов, §1.3 плана). status — отдельная ось жизненного цикла.
function isProviderVisibleEntity(entity: StoryEntityRow): boolean {
  return entity.status === 'active' && reachFromEntityVisibility(entity.visibility).all;
}

function isCanonEvent(event: StoryCodexEventWithLinks): boolean {
  return event.status === 'canon';
}

function formatStoryCanonContext(input: {
  readonly entities: readonly StoryEntityRow[];
  readonly events: readonly StoryCodexEventWithLinks[];
  readonly entityMap: ReadonlyMap<string, StoryEntityRow>;
  readonly sessionId: string;
}): string | null {
  if (input.entities.length === 0 && input.events.length === 0) {
    return null;
  }

  return [
    'Контекст канона истории:',
    'Используй эти утвержденные записи как устойчивые факты истории, пока пользователь явно их не изменит.',
    '',
    ...formatEntities(input.entities),
    ...formatEvents(input.events, input.entityMap, input.sessionId),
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
