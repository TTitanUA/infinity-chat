// @vitest-environment node

import { describe, expect, it } from 'vitest';
import config from '../../electron.vite.config';

type PreloadConfig = {
  readonly preload?: {
    readonly build?: {
      readonly externalizeDeps?: boolean;
    };
    readonly plugins?: readonly unknown[];
  };
};

describe('electron-vite config', () => {
  it('fully bundles preload dependencies for sandboxed preload scripts', () => {
    const electronConfig = config as PreloadConfig;

    expect(electronConfig.preload?.build?.externalizeDeps).toBe(false);
    expect(electronConfig.preload?.plugins ?? []).toHaveLength(0);
  });
});
