import type { DatabasePaths } from '@main/db/paths';
import type { Repositories } from '@main/db/repositories';
import { createLanceDbFileChunkStore, type LanceDbFileChunkStore } from '@main/rag/lancedb-store';
import {
  runFileIngestionPipeline,
  type RunFileIngestionPipelineInput,
} from './file-ingestion-pipeline';

export type QueueFileIngestionInput = Omit<
  RunFileIngestionPipelineInput,
  'repositories' | 'vectorStore' | 'runTask'
>;

export type FileIngestionQueue = {
  readonly enqueue: (input: QueueFileIngestionInput) => Promise<void>;
  readonly drainForTests: () => Promise<void>;
};

export type CreateFileIngestionQueueDependencies = {
  readonly createVectorStore?: () => Promise<LanceDbFileChunkStore>;
  readonly runPipeline?: (input: RunFileIngestionPipelineInput) => Promise<void>;
};

export function createFileIngestionQueue(
  repositories: Repositories,
  paths: DatabasePaths,
  dependencies: CreateFileIngestionQueueDependencies = {},
): FileIngestionQueue {
  let tail: Promise<void> = Promise.resolve();
  let vectorStorePromise: Promise<LanceDbFileChunkStore> | null = null;
  const runPipeline = dependencies.runPipeline ?? runFileIngestionPipeline;

  function getVectorStore(): Promise<LanceDbFileChunkStore> {
    vectorStorePromise ??=
      dependencies.createVectorStore?.() ??
      createLanceDbFileChunkStore({
        vectorDir: paths.vectorDir,
        dimension: 64,
      });

    return vectorStorePromise;
  }

  return {
    async enqueue(input) {
      tail = tail
        .then(async () => {
          await runPipeline({
            ...input,
            repositories,
            vectorStore: await getVectorStore(),
          });
        })
        .catch(() => undefined);
    },

    drainForTests() {
      return tail;
    },
  };
}
