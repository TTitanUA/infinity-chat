import type { Repositories } from '@main/db/repositories';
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
  readonly runtime: EmbeddingRuntimeMetadata;
};

export async function claimAndRunMemoryReindexJob(
  dependencies: MemoryReindexWorkerDependencies,
): Promise<MemoryReindexWorkerResult | null> {
  const job = await dependencies.jobQueue.claimNext(['memory.reindex']);

  if (job === null) {
    return null;
  }

  try {
    await dependencies.jobQueue.updateProgress(job.id, {
      progress: 0.1,
      userStatus: 'Готовим память к переиндексации',
    });

    const items =
      job.project_id === null
        ? await dependencies.repositories.memory.listMemoryItemsForReindex()
        : await dependencies.repositories.memory.listMemoryItemsForReindex({
            projectId: job.project_id,
          });

    if (items.length === 0) {
      await dependencies.jobQueue.updateProgress(job.id, {
        progress: 0.9,
        userStatus: 'Активная память для переиндексации не найдена',
        detailsPatch: { reindexedCount: 0 },
      });
    }

    for (let index = 0; index < items.length; index += 1) {
      const item = items[index];

      if (item === undefined) {
        continue;
      }

      await dependencies.memoryIndex.upsertItem(item);
      await dependencies.jobQueue.updateProgress(job.id, {
        progress: 0.1 + ((index + 1) / items.length) * 0.8,
        userStatus: 'Переиндексируем память',
        detailsPatch: { reindexedCount: index + 1 },
      });
    }

    const result = {
      jobId: job.id,
      reindexedCount: items.length,
      runtime: dependencies.embeddingRuntimeMetadata,
    };

    await dependencies.jobQueue.complete(job.id, result);

    return result;
  } catch (error) {
    await dependencies.jobQueue.fail(job.id, error);

    return null;
  }
}
