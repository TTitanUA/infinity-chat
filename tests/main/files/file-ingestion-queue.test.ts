// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createFileIngestionQueue } from '@main/files/file-ingestion-queue';
import { runFileIngestionPipeline } from '@main/files/file-ingestion-pipeline';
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

  it('marks the file and job failed when vector store initialization fails', async () => {
    const statusUpdates: string[] = [];
    const jobUpdates: string[] = [];
    const ingestionErrors: unknown[] = [];
    const jobErrors: unknown[] = [];
    const repositories = createQueueRepositories({
      onFileIngestionState: (status) => {
        statusUpdates.push(status);
      },
      onJobUpdate: (status) => {
        jobUpdates.push(status);
      },
      onFileMetadataPatch: (metadataPatch) => {
        ingestionErrors.push(metadataPatch.ingestionError);
      },
      onJobError: (error) => {
        jobErrors.push(error);
      },
    });
    const queue = createFileIngestionQueue(repositories, createPaths(), {
      createVectorStore: async () => {
        throw new Error('Vector store unavailable');
      },
      createWorker: () => createFakeWorker([], createTaskResult()),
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
    await expect(queue.drainForTests()).rejects.toThrow('Vector store unavailable');

    expect(statusUpdates).toContain('error');
    expect(jobUpdates).toContain('failed');
    expect(ingestionErrors).toContain('Vector store unavailable');
    expect(jobErrors).toContainEqual({ message: 'Vector store unavailable' });
  });

  it('surfaces queued ingestion failures from drainForTests', async () => {
    const repositories = createQueueRepositories();
    const queue = createFileIngestionQueue(repositories, createPaths(), {
      createVectorStore: async () => {
        throw new Error('Vector store unavailable');
      },
      createWorker: () => createFakeWorker([], createTaskResult()),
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

    await expect(queue.drainForTests()).rejects.toThrow('Vector store unavailable');
  });

  it('dispose waits for queued work and rejects later enqueue attempts', async () => {
    let finishPipeline: (() => void) | null = null;
    const completed: string[] = [];
    const queue = createFileIngestionQueue(createQueueRepositories(), createPaths(), {
      runPipeline: async () => {
        await new Promise<void>((resolvePromise) => {
          finishPipeline = resolvePromise;
        });
        completed.push('done');
      },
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
    const disposed = queue.dispose();

    await Promise.resolve();
    expect(completed).toEqual([]);
    finishPipeline?.();
    await disposed;
    expect(completed).toEqual(['done']);
    await expect(
      queue.enqueue({
        fileId: 'file-2',
        jobId: 'job-2',
        projectId: 'project-1',
        sessionId: null,
        originalName: 'notes.md',
        sha256: 'hash-2',
        filePath: 'unused-by-fake-worker.md',
      }),
    ).rejects.toThrow('File ingestion queue is disposed.');
  });

  it('keeps existing chunks when LanceDB write fails', async () => {
    const existingChunks = ['existing chunk'];
    const statusUpdates: string[] = [];
    const jobUpdates: string[] = [];
    const repositories = createQueueRepositories({
      onFileIngestionState: (status) => {
        statusUpdates.push(status);
      },
      onJobUpdate: (status) => {
        jobUpdates.push(status);
      },
      onReplaceChunks: (chunks) => {
        existingChunks.splice(0, existingChunks.length, ...chunks.map((chunk) => chunk.content));
      },
    });

    await expect(
      runFileIngestionPipeline({
        fileId: 'file-1',
        jobId: 'job-1',
        projectId: 'project-1',
        sessionId: null,
        originalName: 'notes.md',
        sha256: 'hash',
        filePath: 'unused-by-fake-worker.md',
        repositories,
        vectorStore: {
          deleteFileChunks: async () => undefined,
          addFileChunks: async () => {
            throw new Error('LanceDB add failed');
          },
        },
        runTask: async () => createTaskResult('new failed-attempt chunk'),
      }),
    ).rejects.toThrow('LanceDB add failed');

    expect(statusUpdates).toContain('error');
    expect(jobUpdates).toContain('failed');
    expect(existingChunks).toEqual(['existing chunk']);
  });

  it('removes newly written vectors when SQLite chunk replacement fails', async () => {
    const statusUpdates: string[] = [];
    const jobUpdates: string[] = [];
    const deletedFileIds: string[] = [];
    const repositories = createQueueRepositories({
      onFileIngestionState: (status) => {
        statusUpdates.push(status);
      },
      onJobUpdate: (status) => {
        jobUpdates.push(status);
      },
      onReplaceChunks: () => {
        throw new Error('SQLite replace failed');
      },
    });

    await expect(
      runFileIngestionPipeline({
        fileId: 'file-1',
        jobId: 'job-1',
        projectId: 'project-1',
        sessionId: null,
        originalName: 'notes.md',
        sha256: 'hash',
        filePath: 'unused-by-fake-worker.md',
        repositories,
        vectorStore: {
          deleteFileChunks: async (fileId) => {
            deletedFileIds.push(fileId);
          },
          addFileChunks: async () => undefined,
        },
        runTask: async () => createTaskResult('new chunk before sqlite failure'),
      }),
    ).rejects.toThrow('SQLite replace failed');

    expect(deletedFileIds).toEqual(['file-1']);
    expect(statusUpdates).toContain('error');
    expect(jobUpdates).toContain('failed');
  });

  it('rejects malformed worker results before mutating vectors or chunks', async () => {
    const statusUpdates: string[] = [];
    const jobUpdates: string[] = [];
    const vectorMutations: string[] = [];
    const replacedChunks: string[] = [];
    const repositories = createQueueRepositories({
      onFileIngestionState: (status) => {
        statusUpdates.push(status);
      },
      onJobUpdate: (status) => {
        jobUpdates.push(status);
      },
      onReplaceChunks: (chunks) => {
        replacedChunks.push(...chunks.map((chunk) => chunk.content));
      },
    });

    await expect(
      runFileIngestionPipeline({
        fileId: 'file-1',
        jobId: 'job-1',
        projectId: 'project-1',
        sessionId: null,
        originalName: 'notes.md',
        sha256: 'hash',
        filePath: 'unused-by-fake-worker.md',
        repositories,
        vectorStore: {
          deleteFileChunks: async () => {
            vectorMutations.push('delete');
          },
          addFileChunks: async () => {
            vectorMutations.push('add');
          },
        },
        runTask: async () => ({
          ...createTaskResult('malformed chunk'),
          fileId: 'other-file',
          vectorRows: [
            {
              ...createTaskResult('malformed chunk').vectorRows[0]!,
              fileId: 'other-file',
              projectId: 'other-project',
            },
          ],
        }),
      }),
    ).rejects.toThrow('File ingestion worker returned mismatched file metadata.');

    expect(vectorMutations).toEqual([]);
    expect(replacedChunks).toEqual([]);
    expect(statusUpdates).toContain('error');
    expect(jobUpdates).toContain('failed');
  });
});

type FakeWorkerListener = (payload: unknown) => void;

type FakeWorker = {
  readonly postMessage: (message: unknown) => void;
  readonly once: (event: string, listener: FakeWorkerListener) => FakeWorker;
  readonly terminate: () => Promise<number>;
};

function createFakeWorker(messages: unknown[], taskResult: FileIngestionTaskResult): FakeWorker {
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

type QueueRepositoryOptions = {
  readonly onFileIngestionState?: (status: string) => void;
  readonly onFileMetadataPatch?: (metadataPatch: Record<string, unknown>) => void;
  readonly onJobError?: (error: unknown) => void;
  readonly onJobUpdate?: (status: string) => void;
  readonly onReplaceChunks?: (
    chunks: readonly {
      readonly content: string;
    }[],
  ) => void | never;
};

function createQueueRepositories(options: QueueRepositoryOptions = {}): Repositories {
  return {
    jobs: {
      updateJob: async (id, input) => {
        options.onJobUpdate?.(input.status ?? 'running');
        options.onJobError?.(input.error);

        return {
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
          error_json: input.error === undefined ? null : JSON.stringify(input.error),
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: '2026-01-01T00:00:00.000Z',
          started_at: null,
          finished_at: null,
        };
      },
    },
    files: {
      updateFileStatus: async (id, status) => createFileRow(id, status),
      updateFileIngestionState: async (id, input) => {
        options.onFileIngestionState?.(input.status ?? 'registered');
        options.onFileMetadataPatch?.(input.metadataPatch ?? {});

        return createFileRow(id, input.status ?? 'registered');
      },
      replaceFileChunks: async (input) => {
        options.onReplaceChunks?.(input.chunks);

        return [];
      },
    },
  } as unknown as Repositories;
}

function createTaskResult(content = 'Worker chunk'): FileIngestionTaskResult {
  return {
    fileId: 'file-1',
    projectId: 'project-1',
    sessionId: null,
    lineCount: 1,
    chunks: [
      {
        chunkIndex: 0,
        content,
        charStart: 0,
        charEnd: content.length,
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
        content,
        sourceName: 'notes.md',
        sha256: 'hash',
        charStart: 0,
        charEnd: content.length,
        vector: Array.from({ length: 64 }, (_, index) => (index === 0 ? 1 : 0)),
        embeddingRuntime: 'local-hash-v1',
        embeddingVersion: 1,
      },
    ],
  };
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
