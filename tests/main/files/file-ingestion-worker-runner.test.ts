// @vitest-environment node

import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  createFileIngestionWorkerTaskRunner,
  resolveFileIngestionWorkerUrl,
} from '@main/files/file-ingestion-worker-runner';
import type { RunFileIngestionTaskInput } from '../../../src/workers/file-ingestion-task';

describe('file ingestion worker runner', () => {
  it('uses an explicit worker path override when provided', () => {
    const workerPath = resolve('custom/file-ingestion-worker.js');

    expect(
      resolveFileIngestionWorkerUrl({
        cwd: resolve('.'),
        env: {
          INFINITY_FILE_INGESTION_WORKER_PATH: workerPath,
          NODE_ENV: 'production',
        },
        fileExists: () => false,
        moduleUrl: pathToFileURL(resolve('out/main/index.js')).href,
      }),
    ).toEqual(pathToFileURL(workerPath));
  });

  it('does not fall back to the TypeScript source worker outside production', () => {
    const cwd = resolve('.');
    const sourceWorkerPath = join(cwd, 'src/workers/file-ingestion-worker.ts');

    expect(() =>
      resolveFileIngestionWorkerUrl({
        cwd,
        env: { NODE_ENV: 'development' },
        fileExists: (filePath) => filePath === sourceWorkerPath,
        moduleUrl: pathToFileURL(resolve('out/main/index.js')).href,
      }),
    ).toThrow('Unable to resolve file ingestion worker');
  });

  it('fails clearly instead of falling back to in-process work in production', () => {
    expect(() =>
      resolveFileIngestionWorkerUrl({
        cwd: resolve('.'),
        env: { NODE_ENV: 'production' },
        fileExists: () => false,
        moduleUrl: pathToFileURL(resolve('out/main/index.js')).href,
      }),
    ).toThrow('Unable to resolve file ingestion worker');
  });

  it('rejects when a worker exits cleanly without posting a response', async () => {
    const runTask = createFileIngestionWorkerTaskRunner({
      createWorker: () => createExitOnlyWorker(),
      resolveWorkerUrl: () => new URL('file:///file-ingestion-worker.js'),
    });
    const result = Promise.race([
      runTask({
        fileId: 'file-1',
        projectId: 'project-1',
        sessionId: null,
        originalName: 'notes.md',
        sha256: 'hash',
        filePath: 'notes.md',
      }),
      new Promise((resolvePromise) => {
        setTimeout(() => resolvePromise('timed out'), 10);
      }),
    ]);

    await expect(result).rejects.toThrow('exited without a response');
  });
});

type FakeWorkerListener = (payload: unknown) => void;

type FakeWorker = {
  readonly postMessage: (message: RunFileIngestionTaskInput) => void;
  readonly once: (event: string, listener: FakeWorkerListener) => FakeWorker;
  readonly terminate: () => Promise<number>;
};

function createExitOnlyWorker(): FakeWorker {
  const listeners = new Map<string, FakeWorkerListener>();
  const worker: FakeWorker = {
    postMessage() {
      queueMicrotask(() => listeners.get('exit')?.(0));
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
