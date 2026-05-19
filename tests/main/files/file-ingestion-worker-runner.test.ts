// @vitest-environment node

import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { resolveFileIngestionWorkerUrl } from '@main/files/file-ingestion-worker-runner';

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

  it('falls back to the source worker only outside production', () => {
    const cwd = resolve('.');
    const sourceWorkerPath = join(cwd, 'src/workers/file-ingestion-worker.ts');
    const workerUrl = resolveFileIngestionWorkerUrl({
      cwd,
      env: { NODE_ENV: 'development' },
      fileExists: (filePath) => filePath === sourceWorkerPath,
      moduleUrl: pathToFileURL(resolve('out/main/index.js')).href,
    });

    expect(workerUrl).toEqual(pathToFileURL(sourceWorkerPath));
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
});
