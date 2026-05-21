// @vitest-environment node

import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const packageJson = require('../../../package.json') as {
  readonly devDependencies: Record<string, string>;
  readonly scripts: Record<string, string>;
};

describe('packaging npm scripts', () => {
  it('pins electron-builder as the v1 packager', () => {
    expect(packageJson.devDependencies['electron-builder']).toBe('26.8.1');
  });

  it('exposes local packaging commands that never publish artifacts', () => {
    expect(packageJson.scripts.pack).toBe(
      'npm run build && electron-builder --config electron-builder.json --dir --publish=never',
    );
    expect(packageJson.scripts.dist).toBe(
      'npm run build && electron-builder --config electron-builder.json --win nsis --publish=never',
    );
    expect(packageJson.scripts['dist:win:dir']).toBe(
      'npm run build && electron-builder --config electron-builder.json --win dir --publish=never',
    );
    expect(packageJson.scripts['test:e2e:packaged']).toBe('node scripts/run-packaged-e2e.mjs');
    expect(packageJson.scripts['backup:local:v1']).toBe('node scripts/local-v1-backup.mjs');
  });
});
