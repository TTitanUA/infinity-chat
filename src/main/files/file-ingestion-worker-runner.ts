import { existsSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { Worker, type WorkerOptions } from 'node:worker_threads';
import type {
  FileIngestionTaskResult,
  RunFileIngestionTaskInput,
} from '../../workers/file-ingestion-task';

const workerPathEnvName = 'INFINITY_FILE_INGESTION_WORKER_PATH';

export type FileIngestionTaskRunner = (
  input: RunFileIngestionTaskInput,
) => Promise<FileIngestionTaskResult>;

export type FileIngestionWorkerLike = {
  readonly postMessage: (message: RunFileIngestionTaskInput) => void;
  once(event: 'message', listener: (message: unknown) => void): FileIngestionWorkerLike;
  once(event: 'error', listener: (error: Error) => void): FileIngestionWorkerLike;
  once(event: 'exit', listener: (code: number) => void): FileIngestionWorkerLike;
  readonly terminate: () => Promise<number> | number;
};

export type FileIngestionWorkerFactory = (
  workerUrl: URL,
  options: WorkerOptions,
) => FileIngestionWorkerLike;

export type CreateFileIngestionWorkerTaskRunnerOptions = {
  readonly createWorker?: FileIngestionWorkerFactory;
  readonly resolveWorkerUrl?: () => URL;
};

export type ResolveFileIngestionWorkerUrlOptions = {
  readonly cwd?: string;
  readonly env?: Pick<NodeJS.ProcessEnv, typeof workerPathEnvName | 'NODE_ENV'>;
  readonly fileExists?: (filePath: string) => boolean;
  readonly moduleUrl?: string;
};

type WorkerResponse =
  | {
      readonly ok: true;
      readonly result: FileIngestionTaskResult;
    }
  | {
      readonly ok: false;
      readonly error: string;
    };

export function createFileIngestionWorkerTaskRunner(
  options: CreateFileIngestionWorkerTaskRunnerOptions = {},
): FileIngestionTaskRunner {
  const createWorker =
    options.createWorker ??
    ((workerUrl, workerOptions) => new Worker(workerUrl, workerOptions) as FileIngestionWorkerLike);
  const resolveWorkerUrl = options.resolveWorkerUrl ?? (() => resolveFileIngestionWorkerUrl());

  return (input) =>
    new Promise<FileIngestionTaskResult>((resolvePromise, rejectPromise) => {
      const worker = createWorker(resolveWorkerUrl(), {});
      let settled = false;

      function settle(settlePromise: () => void): void {
        if (settled) {
          return;
        }

        settled = true;
        void Promise.resolve(worker.terminate()).catch(() => undefined);
        settlePromise();
      }

      worker
        .once('message', (message) => {
          if (isWorkerResponse(message)) {
            if (message.ok) {
              settle(() => resolvePromise(message.result));
            } else {
              settle(() => rejectPromise(new Error(message.error)));
            }

            return;
          }

          settle(() => rejectPromise(new TypeError('File ingestion worker returned an invalid response.')));
        })
        .once('error', (error) => {
          settle(() => rejectPromise(error));
        })
        .once('exit', (code) => {
          if (settled) {
            return;
          }

          const error =
            code === 0
              ? new Error('File ingestion worker exited without a response.')
              : new Error(`File ingestion worker stopped unexpectedly with code ${code}.`);
          settle(() => rejectPromise(error));
        });

      worker.postMessage(input);
    });
}

export function resolveFileIngestionWorkerUrl(
  options: ResolveFileIngestionWorkerUrlOptions = {},
): URL {
  const cwd = options.cwd ?? process.cwd();
  const env = options.env ?? process.env;
  const fileExists = options.fileExists ?? existsSync;
  const overridePath = env[workerPathEnvName];

  if (overridePath !== undefined && overridePath.trim().length > 0) {
    return pathToFileURL(isAbsolute(overridePath) ? overridePath : resolve(cwd, overridePath));
  }

  const moduleDirectory = dirname(fileURLToPath(options.moduleUrl ?? import.meta.url));
  const compiledCandidates = [
    resolve(moduleDirectory, '../../workers/file-ingestion-worker.js'),
    resolve(moduleDirectory, '../workers/file-ingestion-worker.js'),
    resolve(moduleDirectory, 'workers/file-ingestion-worker.js'),
    resolve(cwd, 'out/main/workers/file-ingestion-worker.js'),
    resolve(cwd, 'out/workers/file-ingestion-worker.js'),
  ];
  const compiledWorkerPath = compiledCandidates.find(fileExists);

  if (compiledWorkerPath !== undefined) {
    return pathToFileURL(compiledWorkerPath);
  }

  const sourceWorkerPath = resolve(cwd, 'src/workers/file-ingestion-worker.ts');

  if (env.NODE_ENV !== 'production' && fileExists(sourceWorkerPath)) {
    return pathToFileURL(sourceWorkerPath);
  }

  throw new Error(
    `Unable to resolve file ingestion worker. Set ${workerPathEnvName} or include the compiled worker in out/main/workers/file-ingestion-worker.js.`,
  );
}

function isWorkerResponse(value: unknown): value is WorkerResponse {
  if (typeof value !== 'object' || value === null || !('ok' in value)) {
    return false;
  }

  if (value.ok === true) {
    return 'result' in value;
  }

  return value.ok === false && 'error' in value && typeof value.error === 'string';
}
