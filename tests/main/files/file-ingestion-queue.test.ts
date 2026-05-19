// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createFileIngestionQueue } from '@main/files/file-ingestion-queue';
import type { DatabasePaths } from '@main/db/paths';
import type { Repositories } from '@main/db/repositories';
import type { FileIngestionTaskResult } from '../../../src/workers/file-ingestion-task';

describe('file ingestion queue', () => {
  it('runs production ingestion tasks through a worker boundary', async () => {
    const messages: unknown[] = [];
    const taskResult: FileIngestionTaskResult = {
      fileId: 'file-1',
      projectId: 'project-1',
      sessionId: null,
      lineCount: 1,
      chunks: [
        {
          chunkIndex: 0,
          content: 'Worker chunk',
          charStart: 0,
          charEnd: 12,
          tokenEstimate: 2,
        },
      ],
      vectorRows: [
        {
          id: 'vector-1',
          fileId: 'file-1',
          projectId: 'project-1',
          sessionId: null,
          chunkIndex: 0,
          content: 'Worker chunk',
          sourceName: 'notes.md',
          sha256: 'hash',
          charStart: 0,
          charEnd: 12,
          vector: Array.from({ length: 64 }, (_, index) => (index === 0 ? 1 : 0)),
          embeddingRuntime: 'local-hash-v1',
          embeddingVersion: 1,
        },
      ],
    };
    const repositories = createQueueRepositories();
    const addedVectors: unknown[] = [];
    const queue = createFileIngestionQueue(repositories, createPaths(), {
      createVectorStore: async () => ({
        addFileChunks: async (rows) => {
          addedVectors.push(...rows);
        },
        deleteFileChunks: async () => undefined,
        searchFileChunks: async () => [],
      }),
      createWorker: () => createFakeWorker(messages, taskResult),
      resolveWorkerUrl: () => new URL('file:///file-ingestion-worker.js'),
    });

    await queue.enqueue({
      fileId: 'file-1',
      jobId: 'job-1',
      projectId: 'project-1',
      sessionId: null,
      originalName: 'notes.md',
      sha256: 'hash',
      filePath: 'unused-by-fake-worker.md',
    });
    await queue.drainForTests();

    expect(messages).toEqual([
      {
        fileId: 'file-1',
        projectId: 'project-1',
        sessionId: null,
        originalName: 'notes.md',
        sha256: 'hash',
        filePath: 'unused-by-fake-worker.md',
      },
    ]);
    expect(addedVectors).toEqual([expect.objectContaining({ id: 'vector-1' })]);
  });
});

type FakeWorkerListener = (payload: unknown) => void;

type FakeWorker = {
  readonly postMessage: (message: unknown) => void;
  readonly once: (event: string, listener: FakeWorkerListener) => FakeWorker;
  readonly terminate: () => Promise<number>;
};

function createFakeWorker(
  messages: unknown[],
  taskResult: FileIngestionTaskResult,
): FakeWorker {
  const listeners = new Map<string, FakeWorkerListener>();
  const worker: FakeWorker = {
    postMessage(message) {
      messages.push(message);
      queueMicrotask(() => listeners.get('message')?.({ ok: true, result: taskResult }));
    },
    once(event, listener) {
      listeners.set(event, listener);

      return worker;
    },
    async terminate() {
      return 0;
    },
  };

  return worker;
}

function createQueueRepositories(): Repositories {
  return {
    jobs: {
      updateJob: async (id, input) => ({
        id,
        type: 'file.ingestion',
        status: input.status ?? 'running',
        scope_type: 'file',
        project_id: 'project-1',
        session_id: null,
        file_id: 'file-1',
        progress: input.progress ?? 0,
        user_status: input.userStatus ?? 'running',
        details_json: '{}',
        error_json: null,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
        started_at: null,
        finished_at: null,
      }),
    },
    files: {
      updateFileStatus: async (id, status) => createFileRow(id, status),
      updateFileIngestionState: async (id, input) =>
        createFileRow(id, input.status ?? 'registered'),
      replaceFileChunks: async () => [],
    },
  } as unknown as Repositories;
}

function createFileRow(
  id: string,
  status: 'registered' | 'parsing' | 'chunking' | 'embedding' | 'indexed' | 'error',
) {
  return {
    id,
    project_id: 'project-1',
    session_id: null,
    original_name: 'notes.md',
    mime_type: 'text/markdown',
    file_path: 'unused-by-fake-worker.md',
    sha256: 'hash',
    size_bytes: 12,
    status,
    metadata_json: '{}',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };
}

function createPaths(): DatabasePaths {
  return {
    dataDir: 'data',
    dbPath: 'data/infinity.sqlite',
    filesDir: 'data/files',
    vectorDir: 'data/lancedb',
  };
}
