// @vitest-environment node

import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { StoryEntityRow, StoryEventRow } from '@main/db/schema';
import { createStoryCanonSemanticIndexer } from '@main/story/story-canon-semantic-indexer';
import type { EmbeddingRuntime } from '@main/rag/embedding-runtime';
import { qdrantCollections } from '@main/rag/qdrant-collections';

const timestamp = '2026-05-25T10:00:00.000Z';

function embeddingRuntimeFixture(): EmbeddingRuntime {
  return {
    dimensions: 3,
    metadata: {
      kind: 'hash-fallback',
      model: 'local-hash',
      name: 'local-hash-v1',
      version: '1',
      dimensions: 3,
      localOnly: true,
    },
    name: 'local-hash-v1',
    version: '1',
    isFallback: true,
    embed: vi.fn(async () => [[0.1, 0.2, 0.3]]),
  };
}

function entityRow(overrides: Partial<StoryEntityRow> = {}): StoryEntityRow {
  return {
    id: randomUUID(),
    project_id: 'project-1',
    kind_id: 'character',
    label: 'Анна',
    ref_slug: 'CH_ANNA_1',
    summary: 'Соседка, которая помнит фонтан.',
    // Легаси-поле БД (снос entity-visibility): StoryEntityRow ещё требует колонку.
    visibility: 'assistant-visible',
    status: 'active',
    attributes_json: { privateNote: 'hidden' },
    created_at: timestamp,
    updated_at: timestamp,
    ...overrides,
  };
}

function eventRow(overrides: Partial<StoryEventRow> = {}): StoryEventRow {
  return {
    id: randomUUID(),
    project_id: 'project-1',
    session_id: null,
    scene_key: 'Двор',
    story_time: 'утро',
    status: 'canon',
    summary: 'Анна нашла воду у старого фонтана.',
    source_message_id: null,
    attributes_json: { privateNote: 'hidden' },
    created_at: timestamp,
    ...overrides,
  };
}

describe('story canon semantic indexer', () => {
  it('embeds visible active story entities into narrative entity points', async () => {
    const entity = entityRow();
    const embeddingRuntime = embeddingRuntimeFixture();
    const semanticIndex = {
      upsert: vi.fn(async () => undefined),
      search: vi.fn(),
      deleteByIds: vi.fn(async () => undefined),
    };
    const ensureCollections = vi.fn(async () => undefined);
    const indexer = createStoryCanonSemanticIndexer({
      embeddingRuntime,
      semanticIndex,
      ensureCollections,
    });

    await indexer.upsertEntity(entity);

    expect(ensureCollections.mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY).toBeLessThan(
      semanticIndex.upsert.mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY,
    );
    expect(embeddingRuntime.embed).toHaveBeenCalledWith([
      'Story entity: character\nName: Анна\nSummary: Соседка, которая помнит фонтан.',
    ]);
    expect(semanticIndex.upsert).toHaveBeenCalledWith(qdrantCollections.narrativeEntities, [
      expect.objectContaining({
        id: entity.id,
        vector: [0.1, 0.2, 0.3],
        payload: expect.objectContaining({
          sourceType: 'story-entity',
          entityId: entity.id,
          projectId: 'project-1',
          status: 'active',
        }),
      }),
    ]);
    expect(semanticIndex.upsert.mock.calls[0]?.[1][0]?.payload).not.toHaveProperty('summary');
    expect(semanticIndex.upsert.mock.calls[0]?.[1][0]?.payload).not.toHaveProperty(
      'attributes_json',
    );
  });

  // Сущности больше не несут отдельный уровень приватности (снос entity-visibility) —
  // единственная причина неиндексируемости теперь статус (active — единственный индексируемый).
  it.each([entityRow({ status: 'archived' }), entityRow({ status: 'deleted' })])(
    'deletes non-active entity vectors',
    async (entity) => {
      const semanticIndex = {
        upsert: vi.fn(async () => undefined),
        search: vi.fn(),
        deleteByIds: vi.fn(async () => undefined),
      };
      const indexer = createStoryCanonSemanticIndexer({
        embeddingRuntime: embeddingRuntimeFixture(),
        semanticIndex,
      });

      await indexer.upsertEntity(entity);

      expect(semanticIndex.upsert).not.toHaveBeenCalled();
      expect(semanticIndex.deleteByIds).toHaveBeenCalledWith(qdrantCollections.narrativeEntities, [
        entity.id,
      ]);
    },
  );

  it('embeds canon story events and deletes non-canon event vectors', async () => {
    const canonEvent = eventRow();
    const draftEvent = eventRow({ status: 'draft' });
    const embeddingRuntime = embeddingRuntimeFixture();
    const semanticIndex = {
      upsert: vi.fn(async () => undefined),
      search: vi.fn(),
      deleteByIds: vi.fn(async () => undefined),
    };
    const indexer = createStoryCanonSemanticIndexer({ embeddingRuntime, semanticIndex });

    await indexer.upsertEvent(canonEvent);
    await indexer.upsertEvent(draftEvent);

    expect(embeddingRuntime.embed).toHaveBeenCalledWith([
      'Story event: Анна нашла воду у старого фонтана.\nScene: Двор\nStory time: утро',
    ]);
    expect(semanticIndex.upsert).toHaveBeenCalledWith(qdrantCollections.narrativeEvents, [
      expect.objectContaining({
        id: canonEvent.id,
        payload: expect.objectContaining({
          sourceType: 'story-event',
          eventId: canonEvent.id,
          projectId: 'project-1',
          status: 'canon',
        }),
      }),
    ]);
    expect(semanticIndex.deleteByIds).toHaveBeenCalledWith(qdrantCollections.narrativeEvents, [
      draftEvent.id,
    ]);
  });
});
