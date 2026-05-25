import type { Repositories } from '@main/db/repositories';
import type { StoryEntityRow } from '@main/db/schema';
import type { StoryCodexEventWithLinks } from '@main/db/repositories/story-codex';
import type { EmbeddingRuntime } from '@main/rag/embedding-runtime';
import { qdrantCollections } from '@main/rag/qdrant-collections';
import type { SemanticIndex } from '@main/rag/semantic-index';
import type {
  StoryCanonSemanticReindexer,
  StoryCanonSemanticReindexResult,
} from './story-canon-semantic-reindexer';

export type StoryCanonSemanticRetrievalResult = {
  readonly entityIds: readonly string[];
  readonly eventIds: readonly string[];
  readonly scores: Readonly<Record<string, number>>;
};

export type StoryCanonSemanticRetrieveInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly query: string;
};

export type StoryCanonSemanticRetriever = {
  readonly retrieve: (
    input: StoryCanonSemanticRetrieveInput,
  ) => Promise<StoryCanonSemanticRetrievalResult>;
};

export type StoryCanonSemanticRetrieverDependencies = {
  readonly repositories: Pick<Repositories, 'storyCodex'>;
  readonly embeddingRuntime: EmbeddingRuntime;
  readonly semanticIndex: SemanticIndex;
  readonly ensureCollections?: () => Promise<void>;
  readonly storyCanonSemanticReindexer?: StoryCanonSemanticReindexer;
};

type SemanticHit = {
  readonly id: string;
  readonly score: number;
};

const SEARCH_LIMIT = 48;

export function createStoryCanonSemanticRetriever(
  dependencies: StoryCanonSemanticRetrieverDependencies,
): StoryCanonSemanticRetriever {
  const reindexedProjectIds = new Set<string>();
  const activeReindexes = new Map<string, Promise<StoryCanonSemanticReindexResult | null>>();

  return {
    async retrieve(input) {
      const [vector] = await dependencies.embeddingRuntime.embed([input.query]);

      if (vector === undefined) {
        return emptyResult();
      }

      await dependencies.ensureCollections?.();
      const result = await searchAndHydrate(dependencies, input, vector);

      if (
        dependencies.storyCanonSemanticReindexer === undefined ||
        reindexedProjectIds.has(input.projectId)
      ) {
        return result;
      }

      const reindexResult = await reindexProjectOnce(
        dependencies.storyCanonSemanticReindexer,
        input.projectId,
        reindexedProjectIds,
        activeReindexes,
      );

      if (reindexResult === null || reindexResult.skipped) {
        return result;
      }

      return searchAndHydrate(dependencies, input, vector);
    },
  };
}

async function reindexProjectOnce(
  reindexer: StoryCanonSemanticReindexer,
  projectId: string,
  reindexedProjectIds: Set<string>,
  activeReindexes: Map<string, Promise<StoryCanonSemanticReindexResult | null>>,
): Promise<StoryCanonSemanticReindexResult | null> {
  if (reindexedProjectIds.has(projectId)) {
    return null;
  }

  const existing = activeReindexes.get(projectId);

  if (existing !== undefined) {
    return existing;
  }

  const active = reindexer
    .reindexProject(projectId)
    .then((result) => {
      reindexedProjectIds.add(projectId);

      return result;
    })
    .catch((error: unknown) => {
      console.warn('Story canon semantic reindex failed.', error);

      return null;
    })
    .finally(() => {
      activeReindexes.delete(projectId);
    });

  activeReindexes.set(projectId, active);

  return active;
}

async function searchAndHydrate(
  dependencies: StoryCanonSemanticRetrieverDependencies,
  input: StoryCanonSemanticRetrieveInput,
  vector: readonly number[],
): Promise<StoryCanonSemanticRetrievalResult> {
  const [entityHits, eventHits, entities, events] = await Promise.all([
    dependencies.semanticIndex.search(qdrantCollections.narrativeEntities, {
      vector,
      limit: SEARCH_LIMIT,
      filter: { projectId: input.projectId },
    }),
    dependencies.semanticIndex.search(qdrantCollections.narrativeEvents, {
      vector,
      limit: SEARCH_LIMIT,
      filter: { projectId: input.projectId },
    }),
    dependencies.repositories.storyCodex.listEntities({
      projectId: input.projectId,
      includeArchived: true,
    }),
    dependencies.repositories.storyCodex.listEvents({
      projectId: input.projectId,
      includeArchived: true,
    }),
  ]);
  const scores: Record<string, number> = {};
  const entityIds = orderVisibleEntityHits(input.projectId, entities, entityHits, scores);
  const eventIds = orderVisibleEventHits(input, events, eventHits, scores);

  return { entityIds, eventIds, scores };
}

function orderVisibleEntityHits(
  projectId: string,
  entities: readonly StoryEntityRow[],
  hits: readonly SemanticHit[],
  scores: Record<string, number>,
): string[] {
  const entityById = new Map(entities.map((entity) => [entity.id, entity]));
  const ids: string[] = [];

  for (const hit of mergeHits(hits)) {
    const entity = entityById.get(hit.id);

    if (
      entity === undefined ||
      entity.project_id !== projectId ||
      entity.status !== 'active' ||
      entity.visibility === 'private'
    ) {
      continue;
    }

    ids.push(entity.id);
    scores[entity.id] = hit.score;
  }

  return ids;
}

function orderVisibleEventHits(
  input: StoryCanonSemanticRetrieveInput,
  events: readonly StoryCodexEventWithLinks[],
  hits: readonly SemanticHit[],
  scores: Record<string, number>,
): string[] {
  const eventById = new Map(events.map((event) => [event.id, event]));
  const ids: string[] = [];

  for (const hit of mergeHits(hits)) {
    const event = eventById.get(hit.id);

    if (
      event === undefined ||
      event.project_id !== input.projectId ||
      event.status !== 'canon' ||
      (event.session_id !== null && event.session_id !== input.sessionId)
    ) {
      continue;
    }

    ids.push(event.id);
    scores[event.id] = hit.score;
  }

  return ids;
}

function mergeHits(hits: readonly SemanticHit[]): SemanticHit[] {
  const byId = new Map<string, SemanticHit>();

  for (const hit of hits) {
    const existing = byId.get(hit.id);

    if (existing === undefined || hit.score > existing.score) {
      byId.set(hit.id, hit);
    }
  }

  return [...byId.values()].sort((left, right) => right.score - left.score);
}

function emptyResult(): StoryCanonSemanticRetrievalResult {
  return {
    entityIds: [],
    eventIds: [],
    scores: {},
  };
}
