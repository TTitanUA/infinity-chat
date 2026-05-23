// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { BackgroundJobRow, MemoryItemRow } from '@main/db/schema';
import type { EmbeddingRuntimeMetadata } from '@main/rag/embedding-runtime';
import { claimAndRunMemoryReindexJob } from '@main/memory/memory-reindex-worker';

const now = '2026-05-22T10:00:00.000Z';

function jobRow(overrides: Partial<BackgroundJobRow> = {}): BackgroundJobRow {
  return {
    id: 'job-1',
    type: 'memory.reindex',
    status: 'running',
    scope_type: 'project',
    project_id: 'project-1',
    session_id: null,
    file_id: null,
    progress: 0,
    user_status: 'Переиндексируем память',
    details_json: {},
    error_json: null,
    priority: 0,
    run_after: now,
    attempts: 1,
    max_attempts: 1,
    locked_by: 'memory-reindex-worker-test',
    locked_at: now,
    result_json: null,
    created_at: now,
    updated_at: now,
    started_at: now,
    finished_at: null,
    ...overrides,
  };
}

function memoryRow(overrides: Partial<MemoryItemRow> = {}): MemoryItemRow {
  return {
    id: 'memory-1',
    scope_type: 'project',
    project_id: 'project-1',
    session_id: null,
    type: 'fact',
    status: 'active',
    priority: 0,
    content: 'Active memory should be reindexed.',
    source_type: 'manual',
    source_message_id: null,
    source_file_id: null,
    pinned: false,
    confidence: null,
    metadata_json: {},
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

function createTransformersMetadataFixture(): EmbeddingRuntimeMetadata {
  return {
    kind: 'transformers-local',
    model: 'local/test-embedder',
    name: 'local-transformers-v1',
    version: '1',
    dimensions: 384,
    localOnly: true,
  };
}

function createHashMetadataFixture(): EmbeddingRuntimeMetadata {
  return {
    kind: 'hash-fallback',
    model: 'local-hash',
    name: 'local-hash-v1',
    version: '1',
    dimensions: 64,
    localOnly: true,
  };
}

describe('memory reindex worker', () => {
  it('claims memory.reindex jobs and upserts active memory through the memory indexer', async () => {
    const items = [memoryRow({ id: 'memory-1' }), memoryRow({ id: 'memory-2' })];
    const metadata = createTransformersMetadataFixture();
    const jobQueue = {
      claimNext: vi.fn(async () => jobRow()),
      updateProgress: vi.fn(async (jobId: string) => jobRow({ id: jobId })),
      complete: vi.fn(async (jobId: string, result: unknown) =>
        jobRow({
          id: jobId,
          status: 'succeeded',
          progress: 1,
          result_json: result as BackgroundJobRow['result_json'],
        }),
      ),
      fail: vi.fn(),
    };
    const repositories = {
      memory: {
        listMemoryItemsForReindex: vi.fn(async () => items),
      },
      projects: {
        withProjectIndexingLock: vi.fn(
          async (_projectId: string, operation: () => Promise<boolean>) => operation(),
        ),
      },
    };
    const memoryIndex = {
      upsertItem: vi.fn(async () => undefined),
    };

    await expect(
      claimAndRunMemoryReindexJob({
        repositories: repositories as never,
        jobQueue: jobQueue as never,
        memoryIndex,
        embeddingRuntimeMetadata: metadata,
      }),
    ).resolves.toEqual({
      jobId: 'job-1',
      reindexedCount: 2,
      skippedCount: 0,
      runtime: metadata,
    });

    expect(jobQueue.claimNext).toHaveBeenCalledWith(['memory.reindex']);
    expect(repositories.memory.listMemoryItemsForReindex).toHaveBeenCalledWith({
      projectId: 'project-1',
    });
    expect(repositories.projects.withProjectIndexingLock).toHaveBeenNthCalledWith(
      1,
      'project-1',
      expect.any(Function),
    );
    expect(repositories.projects.withProjectIndexingLock).toHaveBeenNthCalledWith(
      2,
      'project-1',
      expect.any(Function),
    );
    expect(memoryIndex.upsertItem).toHaveBeenNthCalledWith(1, items[0]);
    expect(memoryIndex.upsertItem).toHaveBeenNthCalledWith(2, items[1]);
    expect(jobQueue.complete).toHaveBeenCalledWith('job-1', {
      jobId: 'job-1',
      reindexedCount: 2,
      skippedCount: 0,
      runtime: metadata,
    });
  });

  it('skips project memory rows when the project indexing lock is unavailable', async () => {
    const items = [memoryRow({ id: 'memory-1' }), memoryRow({ id: 'memory-2' })];
    const metadata = createHashMetadataFixture();
    const jobQueue = {
      claimNext: vi.fn(async () => jobRow()),
      updateProgress: vi.fn(async (jobId: string) => jobRow({ id: jobId })),
      complete: vi.fn(async (jobId: string, result: unknown) =>
        jobRow({
          id: jobId,
          status: 'succeeded',
          progress: 1,
          result_json: result as BackgroundJobRow['result_json'],
        }),
      ),
      fail: vi.fn(),
    };
    const repositories = {
      memory: {
        listMemoryItemsForReindex: vi.fn(async () => items),
      },
      projects: {
        withProjectIndexingLock: vi.fn(async () => null),
      },
    };
    const memoryIndex = {
      upsertItem: vi.fn(async () => undefined),
    };

    await expect(
      claimAndRunMemoryReindexJob({
        repositories: repositories as never,
        jobQueue: jobQueue as never,
        memoryIndex,
        embeddingRuntimeMetadata: metadata,
      }),
    ).resolves.toEqual({
      jobId: 'job-1',
      reindexedCount: 0,
      skippedCount: 2,
      runtime: metadata,
    });

    expect(repositories.projects.withProjectIndexingLock).toHaveBeenCalledTimes(2);
    expect(memoryIndex.upsertItem).not.toHaveBeenCalled();
    expect(jobQueue.complete).toHaveBeenCalledWith('job-1', {
      jobId: 'job-1',
      reindexedCount: 0,
      skippedCount: 2,
      runtime: metadata,
    });
  });

  it('returns null when there is no queued reindex job', async () => {
    const jobQueue = {
      claimNext: vi.fn(async () => null),
    };

    await expect(
      claimAndRunMemoryReindexJob({
        repositories: { memory: { listMemoryItemsForReindex: vi.fn() } } as never,
        jobQueue: jobQueue as never,
        memoryIndex: { upsertItem: vi.fn() },
        embeddingRuntimeMetadata: createHashMetadataFixture(),
      }),
    ).resolves.toBeNull();

    expect(jobQueue.claimNext).toHaveBeenCalledWith(['memory.reindex']);
  });

  it('fails a claimed job and returns null when indexing throws', async () => {
    const error = new Error('index unavailable');
    const jobQueue = {
      claimNext: vi.fn(async () => jobRow()),
      updateProgress: vi.fn(async (jobId: string) => jobRow({ id: jobId })),
      complete: vi.fn(),
      fail: vi.fn(async (jobId: string) => jobRow({ id: jobId, status: 'failed' })),
    };
    const repositories = {
      memory: {
        listMemoryItemsForReindex: vi.fn(async () => [memoryRow()]),
      },
      projects: {
        withProjectIndexingLock: vi.fn(
          async (_projectId: string, operation: () => Promise<boolean>) => operation(),
        ),
      },
    };

    await expect(
      claimAndRunMemoryReindexJob({
        repositories: repositories as never,
        jobQueue: jobQueue as never,
        memoryIndex: { upsertItem: vi.fn(async () => Promise.reject(error)) },
        embeddingRuntimeMetadata: createHashMetadataFixture(),
      }),
    ).resolves.toBeNull();

    expect(jobQueue.fail).toHaveBeenCalledWith('job-1', error);
    expect(jobQueue.complete).not.toHaveBeenCalled();
  });

  it('lists all active memory without a project filter for app-wide reindex jobs', async () => {
    const jobQueue = {
      claimNext: vi.fn(async () => jobRow({ scope_type: 'app', project_id: null })),
      updateProgress: vi.fn(async (jobId: string) => jobRow({ id: jobId })),
      complete: vi.fn(async (jobId: string) => jobRow({ id: jobId, status: 'succeeded' })),
      fail: vi.fn(),
    };
    const repositories = {
      memory: {
        listMemoryItemsForReindex: vi.fn(async () => [memoryRow()]),
      },
      projects: {
        withProjectIndexingLock: vi.fn(
          async (_projectId: string, operation: () => Promise<boolean>) => operation(),
        ),
      },
    };

    await claimAndRunMemoryReindexJob({
      repositories: repositories as never,
      jobQueue: jobQueue as never,
      memoryIndex: { upsertItem: vi.fn(async () => undefined) },
      embeddingRuntimeMetadata: createHashMetadataFixture(),
    });

    expect(repositories.memory.listMemoryItemsForReindex).toHaveBeenCalledWith();
  });

  it('does not reindex legacy project-scoped rows that no longer carry a project id', async () => {
    const items = [
      memoryRow({
        id: 'global-memory',
        scope_type: 'user',
        project_id: null,
      }),
      memoryRow({
        id: 'legacy-file-memory',
        scope_type: 'file',
        project_id: null,
        source_file_id: 'deleted-project-file',
      }),
    ];
    const metadata = createHashMetadataFixture();
    const jobQueue = {
      claimNext: vi.fn(async () => jobRow({ scope_type: 'app', project_id: null })),
      updateProgress: vi.fn(async (jobId: string) => jobRow({ id: jobId })),
      complete: vi.fn(async (jobId: string, result: unknown) =>
        jobRow({
          id: jobId,
          status: 'succeeded',
          progress: 1,
          result_json: result as BackgroundJobRow['result_json'],
        }),
      ),
      fail: vi.fn(),
    };
    const repositories = {
      memory: {
        listMemoryItemsForReindex: vi.fn(async () => items),
      },
      projects: {
        withProjectIndexingLock: vi.fn(),
      },
    };
    const memoryIndex = {
      upsertItem: vi.fn(async () => undefined),
    };

    await expect(
      claimAndRunMemoryReindexJob({
        repositories: repositories as never,
        jobQueue: jobQueue as never,
        memoryIndex,
        embeddingRuntimeMetadata: metadata,
      }),
    ).resolves.toEqual({
      jobId: 'job-1',
      reindexedCount: 1,
      skippedCount: 1,
      runtime: metadata,
    });

    expect(memoryIndex.upsertItem).toHaveBeenCalledWith(items[0]);
    expect(memoryIndex.upsertItem).not.toHaveBeenCalledWith(items[1]);
    expect(repositories.projects.withProjectIndexingLock).not.toHaveBeenCalled();
  });

  it('fails claimed project-scoped jobs that are missing a project id', async () => {
    const jobQueue = {
      claimNext: vi.fn(async () => jobRow({ scope_type: 'project', project_id: null })),
      updateProgress: vi.fn(async (jobId: string) => jobRow({ id: jobId })),
      complete: vi.fn(),
      fail: vi.fn(async (jobId: string) => jobRow({ id: jobId, status: 'failed' })),
    };
    const repositories = {
      memory: {
        listMemoryItemsForReindex: vi.fn(async () => [memoryRow()]),
      },
    };

    await expect(
      claimAndRunMemoryReindexJob({
        repositories: repositories as never,
        jobQueue: jobQueue as never,
        memoryIndex: { upsertItem: vi.fn(async () => undefined) },
        embeddingRuntimeMetadata: createHashMetadataFixture(),
      }),
    ).resolves.toBeNull();

    expect(jobQueue.fail).toHaveBeenCalledWith(
      'job-1',
      expect.objectContaining({
        message: expect.stringMatching(/requires project scope|invalid/i),
      }),
    );
    expect(repositories.memory.listMemoryItemsForReindex).not.toHaveBeenCalled();
    expect(jobQueue.complete).not.toHaveBeenCalled();
  });
});
