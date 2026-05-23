// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { runFileIngestionPipeline } from '@main/files/file-ingestion-pipeline';
import type { FileRow } from '@main/db/schema';
import type { FileVaultClient } from '@main/files/file-vault-client';
import type { EmbeddingRuntime } from '@main/rag/embedding-runtime';
import type { SemanticIndex, SemanticPoint } from '@main/rag/semantic-index';

const uuidLikePattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function createFileRow(overrides: Partial<FileRow> = {}): FileRow {
  return {
    id: 'fixture-file',
    project_id: 'project-1',
    session_id: 'session-1',
    original_name: 'notes.md',
    mime_type: 'text/markdown',
    file_path: 'vault-file-id',
    storage_key: 'vault-storage-key',
    kind: 'rag-text',
    sha256: 'a'.repeat(64),
    size_bytes: 64,
    status: 'registered',
    metadata_json: {},
    created_at: '2026-05-19T00:00:00.000Z',
    updated_at: '2026-05-19T00:00:00.000Z',
    ...overrides,
  };
}

function createHashEmbeddingRuntimeFixture(
  dimensions: number,
  vector: readonly number[],
): EmbeddingRuntime {
  return {
    name: 'local-hash-v1',
    version: '1',
    dimensions,
    metadata: {
      kind: 'hash-fallback',
      model: 'local-hash',
      name: 'local-hash-v1',
      version: '1',
      dimensions,
      localOnly: true,
    },
    isFallback: true,
    embed: async (texts: readonly string[]) => texts.map(() => [...vector]),
  };
}

function createFixture() {
  const statuses: FileRow['status'][] = [];
  const calls: string[] = [];
  const replacedChunks: unknown[] = [];
  const upserts: Array<{ collection: string; points: readonly SemanticPoint[] }> = [];
  const deleted: Array<{ collection: string; ids: readonly string[] }> = [];
  const fileRow = createFileRow();
  const repositories = {
    files: {
      getFile: vi.fn(async () => fileRow),
      updateFileStatus: vi.fn(async (_fileId: string, status: FileRow['status']) => {
        calls.push(`status:${status}`);
        statuses.push(status);

        return createFileRow({ status });
      }),
      replaceFileChunks: vi.fn(async (input: { readonly chunks: readonly unknown[] }) => {
        calls.push('replace-chunks');
        replacedChunks.push(...input.chunks);

        return input.chunks;
      }),
    },
  };
  const semanticIndex: SemanticIndex = {
    async upsert(collection, points) {
      calls.push('upsert-vectors');
      upserts.push({ collection, points });
    },
    async search() {
      return [];
    },
    async deleteByIds(collection, ids) {
      calls.push('delete-vectors');
      deleted.push({ collection, ids });
    },
  };

  return {
    calls,
    deleted,
    fileRow,
    repositories,
    replacedChunks,
    semanticIndex,
    statuses,
    upserts,
  };
}

describe('file ingestion pipeline', () => {
  it('indexes worker text payloads into Postgres chunks and Qdrant vectors', async () => {
    const fixture = createFixture();

    const result = await runFileIngestionPipeline({
      fileId: 'fixture-file',
      projectId: 'project-1',
      sessionId: 'session-1',
      originalName: 'notes.md',
      text: '# Notes\n\nPostgres and Qdrant are the new memory substrate.',
      embeddingRuntime: createHashEmbeddingRuntimeFixture(
        64,
        Array.from({ length: 64 }, (_, index) => index / 64),
      ),
      repositories: fixture.repositories,
      semanticIndex: fixture.semanticIndex,
      collectionName: 'knowledge_chunks',
    });

    expect(result.chunkCount).toBeGreaterThan(0);
    expect(result.vectorIds).toEqual([expect.stringMatching(uuidLikePattern)]);
    expect(fixture.statuses).toEqual(['parsing', 'chunking', 'embedding', 'indexed']);
    expect(fixture.calls).toEqual([
      'status:parsing',
      'status:chunking',
      'status:embedding',
      'upsert-vectors',
      'replace-chunks',
      'status:indexed',
    ]);
    expect(fixture.replacedChunks).toEqual([
      expect.objectContaining({
        id: expect.stringMatching(uuidLikePattern),
        fileId: 'fixture-file',
        projectId: 'project-1',
        sessionId: 'session-1',
        chunkIndex: 0,
        content: '# Notes\n\nPostgres and Qdrant are the new memory substrate.',
        vectorId: result.vectorIds[0],
      }),
    ]);
    expect(fixture.upserts).toEqual([
      {
        collection: 'knowledge_chunks',
        points: [
          expect.objectContaining({
            id: result.vectorIds[0],
            vector: expect.arrayContaining([0, 1 / 64, 2 / 64]),
            payload: expect.objectContaining({
              fileId: 'fixture-file',
              projectId: 'project-1',
              sessionId: 'session-1',
              chunkIndex: 0,
              sourceType: 'file',
              originalName: 'notes.md',
              embeddingRuntimeName: 'local-hash-v1',
              embeddingRuntimeKind: 'hash-fallback',
              embeddingRuntimeDimensions: 64,
            }),
          }),
        ],
      },
    ]);
    expect(fixture.upserts[0]?.points[0]?.payload).not.toHaveProperty('storageKey');
    expect(fixture.upserts[0]?.points[0]?.payload).not.toHaveProperty('filePath');
  });

  it('creates file-scoped memory candidates from parsed chunks without unsafe internals', async () => {
    const fixture = createFixture();
    const memory = {
      createMemoryCandidatesFromExtraction: vi.fn(async (inputs: readonly unknown[]) => {
        fixture.calls.push('memory-candidates');

        return {
          candidates: [],
          matchedCount: inputs.length,
          createdCount: inputs.length,
          reusedCount: 0,
        };
      }),
    };

    await runFileIngestionPipeline({
      fileId: 'fixture-file',
      projectId: 'project-1',
      sessionId: 'session-1',
      originalName: 'notes.md',
      text: '# Notes\n\nFile memory should become review candidates.',
      embeddingRuntime: createHashEmbeddingRuntimeFixture(2, [0.1, 0.9]),
      repositories: {
        ...fixture.repositories,
        memory,
      },
      semanticIndex: fixture.semanticIndex,
      collectionName: 'knowledge_chunks',
    });

    expect(fixture.calls).toEqual([
      'status:parsing',
      'status:chunking',
      'status:embedding',
      'upsert-vectors',
      'replace-chunks',
      'memory-candidates',
      'status:indexed',
    ]);
    expect(memory.createMemoryCandidatesFromExtraction).toHaveBeenCalledWith([
      expect.objectContaining({
        scopeType: 'file',
        projectId: 'project-1',
        sessionId: 'session-1',
        type: 'fact',
        content: '# Notes\n\nFile memory should become review candidates.',
        confidence: 0.64,
        sourceType: 'file',
        sourceFileId: 'fixture-file',
        metadata: {
          extractor: 'file-ingestion-chunk-v0',
          chunkIndex: 0,
          charStart: 0,
          charEnd: '# Notes\n\nFile memory should become review candidates.'.length,
          tokenEstimate: expect.any(Number),
        },
      }),
    ]);

    const [candidateInputs] = memory.createMemoryCandidatesFromExtraction.mock.calls[0] ?? [];
    const candidate = candidateInputs?.[0];

    expect(JSON.stringify(candidate?.metadata)).not.toContain('vault-storage-key');
    expect(JSON.stringify(candidate?.metadata)).not.toContain('vault-file-id');
    expect(JSON.stringify(candidate?.metadata)).not.toContain('filePath');
    expect(JSON.stringify(candidate?.metadata)).not.toContain('storageKey');
    expect(JSON.stringify(candidate?.metadata)).not.toContain('sha256');
    expect(JSON.stringify(candidate?.metadata)).not.toContain('vectorId');
    expect(JSON.stringify(candidate?.metadata)).not.toContain('qdrant');
  });

  it('locks the project while writing vectors, chunks, and file memory candidates', async () => {
    const fixture = createFixture();
    const projects = {
      withProjectIndexingLock: vi.fn(
        async (_projectId: string, operation: () => Promise<void>) => {
          fixture.calls.push('project-lock');

          return operation();
        },
      ),
    };
    const memory = {
      createMemoryCandidatesFromExtraction: vi.fn(async (inputs: readonly unknown[]) => {
        fixture.calls.push('memory-candidates');

        return {
          candidates: [],
          matchedCount: inputs.length,
          createdCount: inputs.length,
          reusedCount: 0,
        };
      }),
    };

    await runFileIngestionPipeline({
      fileId: 'fixture-file',
      projectId: 'project-1',
      sessionId: 'session-1',
      originalName: 'notes.md',
      text: '# Notes\n\nProject delete should wait for file indexing writes.',
      embeddingRuntime: createHashEmbeddingRuntimeFixture(2, [0.1, 0.9]),
      repositories: {
        ...fixture.repositories,
        memory,
        projects,
      },
      semanticIndex: fixture.semanticIndex,
      collectionName: 'knowledge_chunks',
    });

    expect(projects.withProjectIndexingLock).toHaveBeenCalledWith(
      'project-1',
      expect.any(Function),
    );
    expect(fixture.calls).toEqual([
      'status:parsing',
      'status:chunking',
      'status:embedding',
      'project-lock',
      'upsert-vectors',
      'replace-chunks',
      'memory-candidates',
      'status:indexed',
    ]);
  });

  it('reads bytes from file-vault when text is not provided', async () => {
    const fixture = createFixture();
    const fileVault = {
      get: vi.fn(async () => new Blob(['# Vault\n\nRead through file-vault.'])),
    } as unknown as FileVaultClient;

    await runFileIngestionPipeline({
      fileId: 'fixture-file',
      embeddingRuntime: createHashEmbeddingRuntimeFixture(2, [0.25, 0.75]),
      repositories: fixture.repositories,
      semanticIndex: fixture.semanticIndex,
      fileVault,
      collectionName: 'knowledge_chunks',
    });

    expect(fileVault.get).toHaveBeenCalledWith('vault-storage-key');
    expect(fixture.replacedChunks).toEqual([
      expect.objectContaining({
        content: '# Vault\n\nRead through file-vault.',
      }),
    ]);
  });

  it('updates job progress through parsing, chunking and embedding phases', async () => {
    const fixture = createFixture();
    const jobQueue = {
      updateProgress: vi.fn(),
      complete: vi.fn(),
      fail: vi.fn(),
    };

    await runFileIngestionPipeline({
      fileId: 'fixture-file',
      text: 'Progress updates are visible.',
      embeddingRuntime: createHashEmbeddingRuntimeFixture(2, [0.2, 0.8]),
      repositories: fixture.repositories,
      semanticIndex: fixture.semanticIndex,
      collectionName: 'knowledge_chunks',
      jobQueue,
      jobId: 'job-1',
    });

    expect(jobQueue.updateProgress).toHaveBeenCalledWith('job-1', {
      progress: 0.2,
      userStatus: 'Читаем файл',
      detailsPatch: { phase: 'parsing' },
    });
    expect(jobQueue.updateProgress).toHaveBeenCalledWith('job-1', {
      progress: 0.45,
      userStatus: 'Разбиваем файл на фрагменты',
      detailsPatch: expect.objectContaining({ phase: 'chunking' }),
    });
    expect(jobQueue.updateProgress).toHaveBeenCalledWith('job-1', {
      progress: 0.7,
      userStatus: 'Строим локальные embeddings',
      detailsPatch: expect.objectContaining({ phase: 'embedding' }),
    });
  });

  it('rolls back Qdrant vectors when replacing Postgres chunks fails', async () => {
    const fixture = createFixture();
    fixture.repositories.files.replaceFileChunks.mockRejectedValueOnce(new Error('db down'));

    const oldVectorId = 'fixture-file:chunk:0';

    await expect(
      runFileIngestionPipeline({
        fileId: 'fixture-file',
        projectId: 'project-1',
        sessionId: 'session-1',
        originalName: 'notes.md',
        text: 'Rollback after vector upsert.',
        embeddingRuntime: createHashEmbeddingRuntimeFixture(3, [0.1, 0.2, 0.3]),
        repositories: fixture.repositories,
        semanticIndex: fixture.semanticIndex,
        collectionName: 'knowledge_chunks',
      }),
    ).rejects.toThrow('db down');

    const newVectorIds = fixture.upserts[0]?.points.map((point) => point.id) ?? [];

    expect(newVectorIds).toEqual([expect.stringMatching(uuidLikePattern)]);
    expect(newVectorIds).not.toContain(oldVectorId);
    expect(fixture.deleted).toEqual([
      {
        collection: 'knowledge_chunks',
        ids: newVectorIds,
      },
    ]);
    expect(fixture.statuses).toEqual(['parsing', 'chunking', 'embedding', 'error']);
  });

  it('does not delete vectors when Qdrant upsert fails', async () => {
    const fixture = createFixture();
    fixture.semanticIndex.upsert = vi.fn(async () => {
      throw new Error('qdrant down');
    });

    await expect(
      runFileIngestionPipeline({
        fileId: 'fixture-file',
        projectId: 'project-1',
        sessionId: 'session-1',
        originalName: 'notes.md',
        text: 'No rollback before upsert succeeds.',
        embeddingRuntime: createHashEmbeddingRuntimeFixture(3, [0.1, 0.2, 0.3]),
        repositories: fixture.repositories,
        semanticIndex: fixture.semanticIndex,
        collectionName: 'knowledge_chunks',
      }),
    ).rejects.toThrow('qdrant down');

    expect(fixture.deleted).toEqual([]);
    expect(fixture.statuses).toEqual(['parsing', 'chunking', 'embedding', 'error']);
  });

  it('marks file and job failed even when vector rollback cleanup fails', async () => {
    const fixture = createFixture();
    fixture.repositories.files.replaceFileChunks.mockRejectedValueOnce(new Error('db down'));
    fixture.semanticIndex.deleteByIds = vi.fn(async () => {
      throw new Error('cleanup down');
    });
    const jobQueue = {
      updateProgress: vi.fn(),
      complete: vi.fn(),
      fail: vi.fn(),
    };

    await expect(
      runFileIngestionPipeline({
        fileId: 'fixture-file',
        projectId: 'project-1',
        sessionId: 'session-1',
        originalName: 'notes.md',
        text: 'Cleanup failure still marks file error.',
        embeddingRuntime: createHashEmbeddingRuntimeFixture(3, [0.1, 0.2, 0.3]),
        repositories: fixture.repositories,
        semanticIndex: fixture.semanticIndex,
        collectionName: 'knowledge_chunks',
        jobQueue,
        jobId: 'job-1',
      }),
    ).rejects.toThrow('db down');

    expect(fixture.statuses).toEqual(['parsing', 'chunking', 'embedding', 'error']);
    expect(jobQueue.fail).toHaveBeenCalledWith(
      'job-1',
      expect.objectContaining({
        message: 'db down',
        cleanupError: expect.objectContaining({ message: 'cleanup down' }),
      }),
    );
  });
});
