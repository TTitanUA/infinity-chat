import type { DatabasePaths } from '@main/db/paths';
import type { Repositories } from '@main/db/repositories';
import { createLanceDbFileChunkStore, type LanceDbFileChunkStore } from '@main/rag/lancedb-store';
import {
  runFileIngestionPipeline,
  type RunFileIngestionPipelineInput,
} from './file-ingestion-pipeline';
import {
  createFileIngestionWorkerTaskRunner,
  type FileIngestionTaskRunner,
  type FileIngestionWorkerFactory,
} from './file-ingestion-worker-runner';
import type { RunFileIngestionTaskInput } from '../../workers/file-ingestion-task';

export type QueueFileIngestionInput = RunFileIngestionTaskInput & {
  readonly jobId: string;
};

export type FileIngestionQueue = {
  readonly enqueue: (input: QueueFileIngestionInput) => Promise<void>;
  readonly drainForTests: () => Promise<void>;
  readonly dispose: () => Promise<void>;
};

export type CreateFileIngestionQueueDependencies = {
  readonly createVectorStore?: () => Promise<LanceDbFileChunkStore>;
  readonly createTaskRunner?: () => FileIngestionTaskRunner;
  readonly createWorker?: FileIngestionWorkerFactory;
  readonly resolveWorkerUrl?: () => URL;
  readonly runPipeline?: (input: RunFileIngestionPipelineInput) => Promise<void>;
};

export function createFileIngestionQueue(
  repositories: Repositories,
  paths: DatabasePaths,
  dependencies: CreateFileIngestionQueueDependencies = {},
): FileIngestionQueue {
  let tail: Promise<void> = Promise.resolve();
  let drainTasks: Promise<void>[] = [];
  let vectorStorePromise: Promise<LanceDbFileChunkStore> | null = null;
  let taskRunner: FileIngestionTaskRunner | null = null;
  let disposed = false;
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

  function getTaskRunner(): FileIngestionTaskRunner {
    taskRunner ??=
      dependencies.createTaskRunner?.() ??
      createFileIngestionWorkerTaskRunner({
        ...(dependencies.createWorker !== undefined ? { createWorker: dependencies.createWorker } : {}),
        ...(dependencies.resolveWorkerUrl !== undefined
          ? { resolveWorkerUrl: dependencies.resolveWorkerUrl }
          : {}),
      });

    return taskRunner;
  }

  return {
    async enqueue(input) {
      if (disposed) {
        throw new Error('File ingestion queue is disposed.');
      }

      const task = tail.then(async () => {
        await runPipeline({
          ...input,
          repositories,
          getVectorStore,
          runTask: getTaskRunner(),
        });
      });
      drainTasks.push(task);
      tail = task.catch(() => undefined);
    },

    async drainForTests() {
      const tasks = drainTasks;
      drainTasks = [];
      const results = await Promise.allSettled(tasks);
      const rejected = results.find((result) => result.status === 'rejected');

      if (rejected !== undefined && rejected.status === 'rejected') {
        throw rejected.reason;
      }
    },

    async dispose() {
      disposed = true;
      const tasks = drainTasks;
      drainTasks = [];
      await Promise.allSettled(tasks);
      await tail.catch(() => undefined);
    },
  };
}
