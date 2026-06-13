// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { claimAndRunFileIngestionJob } from '@main/files/file-ingestion-worker';
import type { BackgroundJobRow, FileRow } from '@main/db/schema';
import type { EmbeddingRuntime } from '@main/rag/embedding-runtime';
import type { SemanticIndex } from '@main/rag/semantic-index';

function createMalformedJob(): BackgroundJobRow {
  return {
    id: 'job-1',
    type: 'file.ingest',
    status: 'running',
    scope_type: 'file',
    project_id: 'project-1',
    session_id: 'session-1',
    file_id: null,
    progress: 0,
    user_status: 'Running',
    details_json: {},
    error_json: null,
    priority: 0,
    run_after: '2026-05-19T00:00:00.000Z',
    attempts: 1,
    max_attempts: 3,
    locked_by: 'worker-1',
    locked_at: '2026-05-19T00:00:00.000Z',
    result_json: null,
    created_at: '2026-05-19T00:00:00.000Z',
    updated_at: '2026-05-19T00:00:00.000Z',
    started_at: '2026-05-19T00:00:00.000Z',
    finished_at: null,
  };
}

function createClaimedJob(): BackgroundJobRow {
  return {
    ...createMalformedJob(),
    file_id: 'file-1',
  };
}

function createFileRow(): FileRow {
  return {
    id: 'file-1',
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
  };
}

function createEmbeddingRuntime(): EmbeddingRuntime {
  return {
    name: 'local-hash-v1',
    version: '1',
    dimensions: 2,
    metadata: {
      kind: 'hash-fallback',
      model: 'local-hash',
      name: 'local-hash-v1',
      version: '1',
      dimensions: 2,
      localOnly: true,
    },
    isFallback: true,
    embed: async (texts: readonly string[]) => texts.map(() => [0.1, 0.9]),
  };
}

describe('file ingestion worker', () => {
  it('fails malformed claimed file jobs that are missing file_id', async () => {
    const jobQueue = {
      claimNext: vi.fn(async () => createMalformedJob()),
      fail: vi.fn(),
    };

    const result = await claimAndRunFileIngestionJob({
      repositories: {} as never,
      jobQueue: jobQueue as never,
      fileVault: {} as never,
      semanticIndex: {} as never,
      embeddingRuntime: {} as never,
    });

    expect(result).toBeNull();
    expect(jobQueue.fail).toHaveBeenCalledWith(
      'job-1',
      expect.objectContaining({ message: expect.stringContaining('file_id') }),
    );
  });

  it('passes full repositories so claimed ingestion jobs create file memory candidates', async () => {
    const memory = {
      createMemoryCandidatesFromExtraction: vi.fn(async (inputs: readonly unknown[]) => ({
        candidates: [],
        matchedCount: inputs.length,
        createdCount: inputs.length,
        reusedCount: 0,
      })),
    };
    const repositories = {
      files: {
        getFile: vi.fn(async () => createFileRow()),
        updateFileStatus: vi.fn(async (_fileId: string, status: FileRow['status']) => ({
          ...createFileRow(),
          status,
        })),
        replaceFileChunks: vi.fn(
          async (input: { readonly chunks: readonly unknown[] }) => input.chunks,
        ),
      },
      memory,
    };
    const jobQueue = {
      claimNext: vi.fn(async () => createClaimedJob()),
      updateProgress: vi.fn(),
      complete: vi.fn(),
      fail: vi.fn(),
    };
    const semanticIndex: SemanticIndex = {
      upsert: vi.fn(async () => undefined),
      search: vi.fn(async () => []),
      deleteByIds: vi.fn(async () => undefined),
    };

    const result = await claimAndRunFileIngestionJob({
      repositories: repositories as never,
      jobQueue: jobQueue as never,
      fileVault: {
        get: vi.fn(async () => new Blob(['# Worker\n\nFull repositories are available.'])),
      },
      semanticIndex,
      embeddingRuntime: createEmbeddingRuntime(),
      collectionName: 'knowledge_chunks',
    });

    expect(result).toEqual(
      expect.objectContaining({
        fileId: 'file-1',
        chunkCount: 1,
      }),
    );
    expect(memory.createMemoryCandidatesFromExtraction).toHaveBeenCalledWith([
      expect.objectContaining({
        scopeType: 'file',
        projectId: 'project-1',
        sessionId: 'session-1',
        type: 'fact',
        content: '# Worker\n\nFull repositories are available.',
        confidence: 0.64,
        sourceType: 'file',
        sourceFileId: 'file-1',
      }),
    ]);
    expect(jobQueue.complete).toHaveBeenCalledWith(
      'job-1',
      expect.objectContaining({ fileId: 'file-1', chunkCount: 1 }),
    );
  });
});
