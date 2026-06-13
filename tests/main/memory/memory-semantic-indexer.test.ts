// @vitest-environment node

import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { MemoryItemRow } from '@main/db/schema';
import { createMemorySemanticIndexer } from '@main/memory/memory-semantic-indexer';
import type { EmbeddingRuntime } from '@main/rag/embedding-runtime';
import { qdrantCollections } from '@main/rag/qdrant-collections';

const timestamp = '2026-05-20T10:00:00.000Z';

function memoryRow(overrides: Partial<MemoryItemRow> = {}): MemoryItemRow {
  return {
    id: randomUUID(),
    scope_type: 'project',
    project_id: 'project-1',
    session_id: null,
    type: 'fact',
    status: 'active',
    priority: 2,
    content: 'Пользователь предпочитает краткие ответы.',
    source_type: 'manual',
    source_message_id: null,
    source_file_id: null,
    pinned: false,
    confidence: null,
    metadata_json: { raw: 'hidden' },
    created_at: timestamp,
    updated_at: timestamp,
    ...overrides,
  };
}

function embeddingRuntimeFixture(dimensions: number, vector: readonly number[]): EmbeddingRuntime {
  return {
    dimensions,
    metadata: {
      kind: 'transformers-local',
      model: 'local/test-embedder',
      name: 'local-transformers-v1',
      version: '1',
      dimensions,
      localOnly: true,
    },
    name: 'local-transformers-v1',
    version: '1',
    isFallback: false,
    embed: vi.fn(async () => [[...vector]]),
  };
}

describe('createMemorySemanticIndexer', () => {
  it('embeds active memory content and upserts a memories point without raw content payload', async () => {
    const item = memoryRow();
    const embeddingRuntime = embeddingRuntimeFixture(3, [0.1, 0.2, 0.3]);
    const semanticIndex = {
      upsert: vi.fn(async () => undefined),
      search: vi.fn(),
      deleteByIds: vi.fn(async () => undefined),
    };
    const indexer = createMemorySemanticIndexer({ embeddingRuntime, semanticIndex });

    await indexer.upsertItem(item);

    expect(embeddingRuntime.embed).toHaveBeenCalledWith([item.content]);
    expect(semanticIndex.upsert).toHaveBeenCalledWith(qdrantCollections.memories, [
      expect.objectContaining({
        id: item.id,
        vector: [0.1, 0.2, 0.3],
        payload: expect.objectContaining({
          sourceType: 'memory-item',
          memoryItemId: item.id,
          projectId: 'project-1',
          status: 'active',
          embeddingRuntimeName: 'local-transformers-v1',
          embeddingRuntimeVersion: '1',
          embeddingRuntimeKind: 'transformers-local',
          embeddingRuntimeModel: 'local/test-embedder',
          embeddingRuntimeDimensions: 3,
        }),
      }),
    ]);
    const point = semanticIndex.upsert.mock.calls[0]?.[1][0];
    expect(point?.payload).not.toHaveProperty('content');
    expect(point?.payload).not.toHaveProperty('metadata_json');
    expect(point?.payload).not.toHaveProperty('metadata');
  });

  it.each(['archived', 'deleted'] as const)(
    'deletes %s memory items from Qdrant',
    async (status) => {
      const item = memoryRow({ status });
      const semanticIndex = {
        upsert: vi.fn(async () => undefined),
        search: vi.fn(),
        deleteByIds: vi.fn(async () => undefined),
      };
      const indexer = createMemorySemanticIndexer({
        embeddingRuntime: {
          ...embeddingRuntimeFixture(2, [0.1, 0.2]),
        },
        semanticIndex,
      });

      await indexer.upsertItem(item);

      expect(semanticIndex.upsert).not.toHaveBeenCalled();
      expect(semanticIndex.deleteByIds).toHaveBeenCalledWith(qdrantCollections.memories, [item.id]);
    },
  );

  it('deletes memory points by id', async () => {
    const semanticIndex = {
      upsert: vi.fn(async () => undefined),
      search: vi.fn(),
      deleteByIds: vi.fn(async () => undefined),
    };
    const indexer = createMemorySemanticIndexer({
      embeddingRuntime: {
        ...embeddingRuntimeFixture(2, [0.1, 0.2]),
      },
      semanticIndex,
    });

    await indexer.deleteItem('memory-1');

    expect(semanticIndex.deleteByIds).toHaveBeenCalledWith(qdrantCollections.memories, [
      'memory-1',
    ]);
  });

  it('throws for non-UUID item ids through the existing memory point mapper', async () => {
    const indexer = createMemorySemanticIndexer({
      embeddingRuntime: {
        ...embeddingRuntimeFixture(2, [0.1, 0.2]),
      },
      semanticIndex: {
        upsert: vi.fn(async () => undefined),
        search: vi.fn(),
        deleteByIds: vi.fn(async () => undefined),
      },
    });

    await expect(indexer.upsertItem(memoryRow({ id: 'memory-1' }))).rejects.toThrow(
      /semantic point id must be a uuid/i,
    );
  });
});
