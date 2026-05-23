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

  it('preserves broad project file search when referenced file ids are empty', async () => {
    const embeddingRuntime = createEmbeddingRuntime();
    const semanticIndex = createSemanticIndex([{ id: 'vector-1', score: 0.91 }]);
    const filesRepository = {
      listChunksByVectorIds: vi.fn(async () => [createChunk({ vector_id: 'vector-1' })]),
    };
    const retriever = createFileContextRetriever({
      collectionName: 'knowledge_chunks',
      embeddingRuntime,
      filesRepository,
      semanticIndex,
    });

    await retriever.retrieve({
      projectId: 'project-1',
      sessionId: 'session-1',
      query: 'Какие файлы релевантны?',
      referencedFileIds: [],
    });

    expect(semanticIndex.search).toHaveBeenCalledWith('knowledge_chunks', {
      vector: [0.25, 0.75],
      limit: 8,
      filter: { projectId: 'project-1', sourceType: 'file' },
    });
  });

  it('searches referenced files individually, merges duplicate vectors by best score, then loads limited chunks', async () => {
    const embeddingRuntime = createEmbeddingRuntime();
    const semanticIndex: SemanticIndex = {
      upsert: vi.fn(),
      deleteByIds: vi.fn(),
      search: vi.fn(
        async (_collection, input: Parameters<SemanticIndex['search']>[1]) => {
          if (input.filter?.fileId === 'file-1') {
            return [
              { id: 'vector-shared', score: 0.6 },
              { id: 'vector-file-1', score: 0.4 },
            ];
          }

          if (input.filter?.fileId === 'file-2') {
            return [
              { id: 'vector-file-2', score: 0.95 },
              { id: 'vector-shared', score: 0.8 },
            ];
          }

          return [];
        },
      ),
    };
    const filesRepository = {
      listChunksByVectorIds: vi.fn(async (vectorIds: readonly string[]) =>
        vectorIds.map((vectorId, index) =>
          createChunk({
            id: `chunk-${vectorId}`,
            file_id: vectorId === 'vector-file-2' ? 'file-2' : 'file-1',
            vector_id: vectorId,
            chunk_index: index,
            content: `Контекст ${vectorId}.`,
            session_id: vectorId === 'vector-file-1' ? 'session-2' : 'session-1',
          }),
        ),
      ),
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
      query: 'Что сказано в выбранных файлах?',
      limit: 2,
      referencedFileIds: ['file-1', 'file-2'],
    });

    expect(semanticIndex.search).toHaveBeenCalledWith('knowledge_chunks', {
      vector: [0.25, 0.75],
      limit: 2,
      filter: { projectId: 'project-1', sourceType: 'file', fileId: 'file-1' },
    });
    expect(semanticIndex.search).toHaveBeenCalledWith('knowledge_chunks', {
      vector: [0.25, 0.75],
      limit: 2,
      filter: { projectId: 'project-1', sourceType: 'file', fileId: 'file-2' },
    });
    expect(filesRepository.listChunksByVectorIds).toHaveBeenCalledWith([
      'vector-file-2',
      'vector-shared',
    ]);
    expect(result.chunks.map((chunk) => ({ fileId: chunk.fileId, score: chunk.score }))).toEqual([
      { fileId: 'file-2', score: 0.95 },
      { fileId: 'file-1', score: 0.8 },
    ]);
    expect(result.message?.content).toContain('Контекст vector-file-2.');
    expect(result.message?.content).toContain('Контекст vector-shared.');
    expect(result.message?.content).not.toContain('vector-file-1');
  });

  it('filters hydrated chunks by project and referenced file ids after semantic search', async () => {
    const embeddingRuntime = createEmbeddingRuntime();
    const semanticIndex = createSemanticIndex([
      { id: 'vector-allowed', score: 0.91 },
      { id: 'vector-unreferenced', score: 0.87 },
      { id: 'vector-other-project', score: 0.82 },
    ]);
    const filesRepository = {
      listChunksByVectorIds: vi.fn(async () => [
        createChunk({
          id: 'chunk-allowed',
          file_id: 'file-1',
          project_id: 'project-1',
          vector_id: 'vector-allowed',
          content: 'Разрешенный файл проекта.',
        }),
        createChunk({
          id: 'chunk-unreferenced',
          file_id: 'file-2',
          project_id: 'project-1',
          vector_id: 'vector-unreferenced',
          content: 'Невыбранный файл проекта.',
        }),
        createChunk({
          id: 'chunk-other-project',
          file_id: 'file-1',
          project_id: 'project-2',
          vector_id: 'vector-other-project',
          content: 'Файл другого проекта.',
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
      query: 'Что в выбранном файле?',
      referencedFileIds: ['file-1'],
    });

    expect(result.chunks.map((chunk) => chunk.content)).toEqual(['Разрешенный файл проекта.']);
    expect(result.message?.content).toContain('Разрешенный файл проекта.');
    expect(result.message?.content).not.toContain('Невыбранный файл проекта.');
    expect(result.message?.content).not.toContain('Файл другого проекта.');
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
