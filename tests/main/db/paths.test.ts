// @vitest-environment node

import { mkdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ensureDatabasePaths, resolveDatabasePaths } from '@main/db/paths';

describe('database paths', () => {
  it('resolves the Stage 2 database under userData/data', () => {
    const userDataPath = 'C:\\Users\\tester\\AppData\\Roaming\\Infinity Chat';
    const paths = resolveDatabasePaths(userDataPath);

    expect(paths.dataDir).toBe(join(userDataPath, 'data'));
    expect(paths.dbPath).toBe(join(userDataPath, 'data', 'infinity.sqlite'));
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
      await expect(stat(paths.dbPath)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });
});
