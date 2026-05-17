import { ensureDatabasePaths } from './db/paths';
import { runSqlMigrations } from './db/migration-runner';
import { sqlMigrations } from './db/migrations';
import { createRepositories } from './db/repositories';
import { closeSqliteConnection, openSqliteConnection } from './db/sqlite';
import type { DatabasePaths } from './db/paths';
import type { Repositories } from './db/repositories';
import type { SqliteConnection } from './db/sqlite';

export type MainBackend = {
  readonly connection: SqliteConnection;
  readonly paths: DatabasePaths;
  readonly repositories: Repositories;
  readonly dispose: () => Promise<void>;
};

export type CreateMainBackendInput = {
  readonly userDataPath: string;
};

export async function createMainBackend(input: CreateMainBackendInput): Promise<MainBackend> {
  const paths = await ensureDatabasePaths(input.userDataPath);
  const connection = openSqliteConnection(paths.dbPath);

  try {
    runSqlMigrations(connection.native, sqlMigrations);

    return {
      connection,
      paths,
      repositories: createRepositories(connection.db),
      dispose: () => closeSqliteConnection(connection),
    };
  } catch (error) {
    await closeSqliteConnection(connection);
    throw error;
  }
}
