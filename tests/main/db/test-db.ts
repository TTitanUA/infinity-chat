import { mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeSqliteConnection, openSqliteConnection } from '@main/db/sqlite';

export type TemporaryDb = {
  readonly root: string;
  readonly connection: ReturnType<typeof openSqliteConnection>;
  readonly cleanup: () => Promise<void>;
};

export async function createTemporaryDb(): Promise<TemporaryDb> {
  const root = join(tmpdir(), `infinity-chat-migrations-${crypto.randomUUID()}`);
  await mkdir(root, { recursive: true });
  const connection = openSqliteConnection(join(root, 'test.sqlite'));

  return {
    root,
    connection,
    cleanup: async () => {
      await closeSqliteConnection(connection);
      await rm(root, { force: true, recursive: true });
    },
  };
}
