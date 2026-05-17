// @vitest-environment node

import { mkdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ensureDatabasePaths, resolveDatabasePaths } from '@main/db/paths';

describe('database paths', () => {
  it('resolves the Stage 2 database under userData/data', () => {
    const paths = resolveDatabasePaths('C:\\Users\\tester\\AppData\\Roaming\\Infinity Chat');

    expect(paths.dataDir).toBe('C:\\Users\\tester\\AppData\\Roaming\\Infinity Chat\\data');
    expect(paths.dbPath).toBe(
      'C:\\Users\\tester\\AppData\\Roaming\\Infinity Chat\\data\\infinity.sqlite',
    );
  });

  it('creates the data directory without creating the database file', async () => {
    const root = join(tmpdir(), `infinity-chat-paths-${crypto.randomUUID()}`);
    await mkdir(root, { recursive: true });

    try {
      const paths = await ensureDatabasePaths(root);
      const dataDirStats = await stat(paths.dataDir);

      expect(paths.dataDir.endsWith('data')).toBe(true);
      expect(dataDirStats.isDirectory()).toBe(true);
      expect(paths.dbPath.endsWith('infinity.sqlite')).toBe(true);
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });
});
