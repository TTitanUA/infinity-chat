// @vitest-environment node

import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import config from '../../electron.vite.config';

type MainConfig = {
  readonly main?: {
    readonly build?: {
      readonly rollupOptions?: {
        readonly input?: Record<string, string>;
      };
    };
  };
};

type PreloadConfig = {
  readonly preload?: {
    readonly build?: {
      readonly externalizeDeps?: boolean;
    };
    readonly plugins?: readonly unknown[];
  };
};

describe('electron-vite config', () => {
  it('emits the file ingestion worker as a stable main build entrypoint', () => {
    const electronConfig = config as MainConfig;

    expect(electronConfig.main?.build?.rollupOptions?.input).toMatchObject({
      index: resolve(__dirname, '../../src/main/index.ts'),
      'workers/file-ingestion-worker': resolve(
        __dirname,
        '../../src/workers/file-ingestion-worker.ts',
      ),
    });
  });

  it('fully bundles preload dependencies for sandboxed preload scripts', () => {
    const electronConfig = config as PreloadConfig;

    expect(electronConfig.preload?.build?.externalizeDeps).toBe(false);
    expect(electronConfig.preload?.plugins ?? []).toHaveLength(0);
  });
});
