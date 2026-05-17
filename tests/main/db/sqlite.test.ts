// @vitest-environment node

import { mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { closeSqliteConnection, openSqliteConnection } from '@main/db/sqlite';

describe('sqlite connection', () => {
  it('closes the native SQLite handle even when Kysely has not queried yet', async () => {
    const root = join(tmpdir(), `infinity-chat-sqlite-${crypto.randomUUID()}`);
    await mkdir(root, { recursive: true });
    const connection = openSqliteConnection(join(root, 'test.sqlite'));

    try {
      expect(connection.native.open).toBe(true);

      await closeSqliteConnection(connection);

      expect(connection.native.open).toBe(false);
    } finally {
      if (connection.native.open) {
        connection.native.close();
      }

      await rm(root, { force: true, recursive: true });
    }
  });
});
