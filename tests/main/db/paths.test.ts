// @vitest-environment node

import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ensureLocalDataPaths,
  resolveLegacySqliteImportPath,
  resolveLocalDataPaths,
} from '@main/db/paths';

describe('local data paths', () => {
  it('resolves app data paths without naming SQLite as the runtime database', () => {
    const paths = resolveLocalDataPaths('C:\\Users\\tester\\AppData\\Roaming\\Infinity Chat');

    expect(paths.dataDir).toBe('C:\\Users\\tester\\AppData\\Roaming\\Infinity Chat\\data');
    expect(Object.keys(paths)).toEqual(['dataDir']);
  });

  it('keeps the legacy SQLite import path explicit', () => {
    expect(resolveLegacySqliteImportPath('C:\\profile')).toBe('C:\\profile\\data\\infinity.sqlite');
  });

  it('creates the app data directory only', async () => {
    const root = await mkdtemp(join(tmpdir(), 'infinity-paths-'));

    try {
      const paths = await ensureLocalDataPaths(root);

      await expect(stat(paths.dataDir)).resolves.toMatchObject({
        isDirectory: expect.any(Function),
      });
      await expect(stat(resolveLegacySqliteImportPath(root))).rejects.toMatchObject({
        code: 'ENOENT',
      });
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });
});
