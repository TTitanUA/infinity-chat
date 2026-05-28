import type { StoryEntityRow, StoryEventRow } from '@main/db/schema';
import type { EmbeddingRuntime } from '@main/rag/embedding-runtime';
import { assertEmbeddingBatchDimensions } from '@main/rag/embedding-runtime';
import { qdrantCollections } from '@main/rag/qdrant-collections';
import type { SemanticIndex } from '@main/rag/semantic-index';
import { toStoryEntityPoint, toStoryEventPoint } from '@main/memory/semantic-memory-index';

export type StoryCanonSemanticIndexer = {
  readonly upsertEntity: (entity: StoryEntityRow) => Promise<void>;
  readonly upsertEvent: (event: StoryEventRow) => Promise<void>;
  readonly deleteEntity: (entityId: string) => Promise<void>;
  readonly deleteEvent: (eventId: string) => Promise<void>;
};

export type StoryCanonSemanticIndexerDependencies = {
  readonly embeddingRuntime: EmbeddingRuntime;
  readonly semanticIndex: SemanticIndex;
  readonly ensureCollections?: () => Promise<void>;
};

export function createStoryCanonSemanticIndexer(
  dependencies: StoryCanonSemanticIndexerDependencies,
): StoryCanonSemanticIndexer {
  async function deleteEntity(entityId: string): Promise<void> {
    await dependencies.ensureCollections?.();
    await dependencies.semanticIndex.deleteByIds(qdrantCollections.narrativeEntities, [entityId]);
  }

  async function deleteEvent(eventId: string): Promise<void> {
    await dependencies.ensureCollections?.();
    await dependencies.semanticIndex.deleteByIds(qdrantCollections.narrativeEvents, [eventId]);
  }

  return {
    async upsertEntity(entity) {
      if (!isIndexableEntity(entity)) {
        await deleteEntity(entity.id);

        return;
      }

      await dependencies.ensureCollections?.();
      const vectors = await dependencies.embeddingRuntime.embed([storyEntityIndexText(entity)]);
      assertEmbeddingBatchDimensions(vectors, 1, dependencies.embeddingRuntime.dimensions);
      const vector = vectors[0];

      if (vector === undefined) {
        throw new Error('Story canon embedding runtime returned no entity vector.');
      }

      const mapped = toStoryEntityPoint(entity, vector);

      await dependencies.semanticIndex.upsert(qdrantCollections.narrativeEntities, [mapped.point]);
    },

    async upsertEvent(event) {
      if (!isIndexableEvent(event)) {
        await deleteEvent(event.id);

        return;
      }

      await dependencies.ensureCollections?.();
      const vectors = await dependencies.embeddingRuntime.embed([storyEventIndexText(event)]);
      assertEmbeddingBatchDimensions(vectors, 1, dependencies.embeddingRuntime.dimensions);
      const vector = vectors[0];

      if (vector === undefined) {
        throw new Error('Story canon embedding runtime returned no event vector.');
      }

      const mapped = toStoryEventPoint(event, vector);

      await dependencies.semanticIndex.upsert(qdrantCollections.narrativeEvents, [mapped.point]);
    },

    deleteEntity,
    deleteEvent,
  };
}

function isIndexableEntity(entity: StoryEntityRow): boolean {
  return entity.status === 'active' && entity.visibility !== 'private';
}

function isIndexableEvent(event: StoryEventRow): boolean {
  return event.status === 'canon';
}

function storyEntityIndexText(entity: StoryEntityRow): string {
  return [
    `Story entity: ${entity.kind_id}`,
    `Name: ${normalizeText(entity.label)}`,
    `Summary: ${normalizeText(entity.summary)}`,
  ]
    .filter((line) => !line.endsWith(': '))
    .join('\n');
}

function storyEventIndexText(event: StoryEventRow): string {
  return [
    `Story event: ${normalizeText(event.summary)}`,
    event.scene_key === null ? '' : `Scene: ${normalizeText(event.scene_key)}`,
    event.story_time === null ? '' : `Story time: ${normalizeText(event.story_time)}`,
  ]
    .filter((line) => line.length > 0)
    .join('\n');
}

function normalizeText(value: string): string {
  return value.replace(/\s+/gu, ' ').trim();
}
