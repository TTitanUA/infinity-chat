import type { Repositories } from '@main/db/repositories';
import type { BackgroundJobRow, MemoryItemRow } from '@main/db/schema';
import type { PostgresJobQueue } from '@main/jobs/postgres-job-queue';
import type { EmbeddingRuntimeMetadata } from '@main/rag/embedding-runtime';
import type { MemorySemanticIndexer } from './memory-semantic-indexer';

export type MemoryReindexWorkerDependencies = {
  readonly repositories: Repositories;
  readonly jobQueue: Pick<
    PostgresJobQueue,
    'claimNext' | 'updateProgress' | 'complete' | 'fail'
  >;
  readonly memoryIndex: Pick<MemorySemanticIndexer, 'upsertItem'>;
  readonly embeddingRuntimeMetadata: EmbeddingRuntimeMetadata;
};

export type MemoryReindexWorkerResult = {
  readonly jobId: string;
  readonly reindexedCount: number;
  readonly skippedCount: number;
  readonly runtime: EmbeddingRuntimeMetadata;
};

type MemoryReindexScope =
  | {
      readonly type: 'app';
    }
  | {
      readonly type: 'project';
      readonly projectId: string;
    };

function resolveReindexScope(
  job: Pick<BackgroundJobRow, 'project_id' | 'scope_type'>,
): MemoryReindexScope {
  if (job.project_id !== null) {
    return { type: 'project', projectId: job.project_id };
  }

  if (job.scope_type === 'app') {
    return { type: 'app' };
  }

  throw new Error(
    `Invalid memory reindex job scope: ${job.scope_type} requires project scope`,
  );
}

export async function claimAndRunMemoryReindexJob(
  dependencies: MemoryReindexWorkerDependencies,
): Promise<MemoryReindexWorkerResult | null> {
  const job = await dependencies.jobQueue.claimNext(['memory.reindex']);

  if (job === null) {
    return null;
  }

  try {
    const scope = resolveReindexScope(job);

    await dependencies.jobQueue.updateProgress(job.id, {
      progress: 0.1,
      userStatus: 'Готовим память к переиндексации',
    });

    const items =
      scope.type === 'app'
        ? await dependencies.repositories.memory.listMemoryItemsForReindex()
        : await dependencies.repositories.memory.listMemoryItemsForReindex({
            projectId: scope.projectId,
          });

    if (items.length === 0) {
      await dependencies.jobQueue.updateProgress(job.id, {
        progress: 0.9,
        userStatus: 'Активная память для переиндексации не найдена',
        detailsPatch: { reindexedCount: 0 },
      });
    }

    let reindexedCount = 0;
    let skippedCount = 0;

    for (let index = 0; index < items.length; index += 1) {
      const item = items[index];

      if (item === undefined) {
        continue;
      }

      const indexed = await upsertMemoryItemWithProjectLock(dependencies, item);

      if (indexed) {
        reindexedCount += 1;
      } else {
        skippedCount += 1;
      }

      await dependencies.jobQueue.updateProgress(job.id, {
        progress: 0.1 + ((index + 1) / items.length) * 0.8,
        userStatus: 'Переиндексируем память',
        detailsPatch: { reindexedCount, skippedCount },
      });
    }

    const result = {
      jobId: job.id,
      reindexedCount,
      skippedCount,
      runtime: dependencies.embeddingRuntimeMetadata,
    };

    await dependencies.jobQueue.complete(job.id, result);

    return result;
  } catch (error) {
    await dependencies.jobQueue.fail(job.id, error);

    return null;
  }
}

async function upsertMemoryItemWithProjectLock(
  dependencies: MemoryReindexWorkerDependencies,
  item: MemoryItemRow,
): Promise<boolean> {
  if (item.project_id === null) {
    if (item.scope_type !== 'user') {
      return false;
    }

    await dependencies.memoryIndex.upsertItem(item);

    return true;
  }

  const result = await dependencies.repositories.projects.withProjectIndexingLock(
    item.project_id,
    async () => {
      await dependencies.memoryIndex.upsertItem(item);

      return true;
    },
  );

  return result === true;
}
