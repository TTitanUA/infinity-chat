// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { createFileContextRetriever } from '@main/chat/file-context-retriever';
import type { RetrievedFileChunkRow } from '@main/db/repositories';
import type { EmbeddingRuntime } from '@main/files/file-ingestion-pipeline';
import type { SemanticIndex } from '@main/rag/semantic-index';

function createChunk(overrides: Partial<RetrievedFileChunkRow> = {}): RetrievedFileChunkRow {
  return {
    id: 'chunk-1',
    file_id: 'file-1',
    project_id: 'project-1',
    session_id: 'session-1',
    chunk_index: 0,
    content: 'В файле сказано, что deep research briefs уже доступны.',
    token_estimate: 8,
    char_start: 0,
    char_end: 58,
    embedding_status: 'embedded',
    vector_id: 'vector-1',
    metadata_json: {},
    created_at: '2026-05-20T10:00:00.000Z',
    updated_at: '2026-05-20T10:00:00.000Z',
    original_name: 'deep-research-briefs.md',
    file_kind: 'rag-text',
    file_status: 'indexed',
    ...overrides,
  };
}

function createEmbeddingRuntime(vector: readonly number[] = [0.25, 0.75]): EmbeddingRuntime {
  return {
    name: 'local-hash-v1',
    version: '1',
    dimensions: vector.length,
    embed: vi.fn(async () => [vector]),
  };
}

function createSemanticIndex(
  hits: readonly { readonly id: string; readonly score: number }[] = [
    { id: 'vector-1', score: 0.91 },
  ],
): SemanticIndex {
  return {
    upsert: vi.fn(),
    search: vi.fn(async () => hits),
    deleteByIds: vi.fn(),
  };
}

describe('file context retriever', () => {
  it('retrieves matching indexed file chunks and builds a provider system message', async () => {
    const embeddingRuntime = createEmbeddingRuntime();
    const semanticIndex = createSemanticIndex([
      { id: 'vector-1', score: 0.91 },
      { id: 'vector-global', score: 0.82 },
      { id: 'vector-other-session', score: 0.7 },
    ]);
    const filesRepository = {
      listChunksByVectorIds: vi.fn(async () => [
        createChunk({ vector_id: 'vector-1', session_id: 'session-1' }),
        createChunk({
          id: 'chunk-global',
          vector_id: 'vector-global',
          session_id: null,
          content: 'Глобальная выдержка проекта.',
          chunk_index: 1,
        }),
        createChunk({
          id: 'chunk-other-session',
          vector_id: 'vector-other-session',
          session_id: 'session-2',
          content: 'Чужая сессия не должна попасть в контекст.',
          chunk_index: 2,
        }),
      ]),
    };
    const retriever = createFileContextRetriever({
      collectionName: 'knowledge_chunks',
      embeddingRuntime,
      filesRepository,
      semanticIndex,
    });

    const result = await retriever.retrieve({
      projectId: 'project-1',
      sessionId: 'session-1',
      query: 'Какие deep research briefs доступны?',
    });

    expect(embeddingRuntime.embed).toHaveBeenCalledWith([
      'Какие deep research briefs доступны?',
    ]);
    expect(semanticIndex.search).toHaveBeenCalledWith('knowledge_chunks', {
      vector: [0.25, 0.75],
      limit: 8,
      filter: { projectId: 'project-1', sourceType: 'file' },
    });
    expect(filesRepository.listChunksByVectorIds).toHaveBeenCalledWith([
      'vector-1',
      'vector-global',
      'vector-other-session',
    ]);
    expect(result.chunks).toEqual([
      expect.objectContaining({
        fileId: 'file-1',
        originalName: 'deep-research-briefs.md',
        chunkIndex: 0,
        score: 0.91,
      }),
      expect.objectContaining({
        fileId: 'file-1',
        originalName: 'deep-research-briefs.md',
        chunkIndex: 1,
        score: 0.82,
      }),
    ]);
    expect(result.message).toEqual(
      expect.objectContaining({
        role: 'system',
        content: expect.stringContaining('Контекст из индексированных файлов проекта.'),
      }),
    );
    expect(result.message?.content).toContain('Файл: deep-research-briefs.md, фрагмент 1');
    expect(result.message?.content).toContain('Глобальная выдержка проекта.');
    expect(result.message?.content).not.toContain('Чужая сессия');
  });

  it('returns no message when semantic search has no hits', async () => {
    const filesRepository = {
      listChunksByVectorIds: vi.fn(),
    };
    const retriever = createFileContextRetriever({
      collectionName: 'knowledge_chunks',
      embeddingRuntime: createEmbeddingRuntime(),
      filesRepository,
      semanticIndex: createSemanticIndex([]),
    });

    const result = await retriever.retrieve({
      projectId: 'project-1',
      sessionId: 'session-1',
      query: 'Нет совпадений?',
    });

    expect(filesRepository.listChunksByVectorIds).not.toHaveBeenCalled();
    expect(result).toEqual({ chunks: [], message: null });
  });

  it('caps retrieved chunks and file context text size', async () => {
    const longContent = 'x'.repeat(2000);
    const filesRepository = {
      listChunksByVectorIds: vi.fn(async () =>
        Array.from({ length: 8 }, (_, index) =>
          createChunk({
            id: `chunk-${index}`,
            vector_id: `vector-${index}`,
            chunk_index: index,
            content: `chunk-${index} ${longContent}`,
          }),
        ),
      ),
    };
    const retriever = createFileContextRetriever({
      collectionName: 'knowledge_chunks',
      embeddingRuntime: createEmbeddingRuntime(),
      filesRepository,
      semanticIndex: createSemanticIndex(
        Array.from({ length: 8 }, (_, index) => ({
          id: `vector-${index}`,
          score: 1 - index / 10,
        })),
      ),
    });

    const result = await retriever.retrieve({
      projectId: 'project-1',
      sessionId: 'session-1',
      query: 'Проверь лимиты.',
    });

    expect(result.chunks).toHaveLength(5);
    expect(result.message?.content.length).toBeLessThanOrEqual(6500);
    expect(result.message?.content).toContain('chunk-4');
    expect(result.message?.content).not.toContain('фрагмент 6');
  });
});
