import { ensureDatabasePaths } from './db/paths';
import { runSqlMigrations } from './db/migration-runner';
import { sqlMigrations } from './db/migrations';
import { createRepositories } from './db/repositories';
import { closeSqliteConnection, openSqliteConnection } from './db/sqlite';
import { createBackendServices } from './services';
import type { DatabasePaths } from './db/paths';
import type { Repositories } from './db/repositories';
import type { SqliteConnection } from './db/sqlite';
import type { BackendServices } from './services';

export type MainBackend = {
  readonly connection: SqliteConnection;
  readonly paths: DatabasePaths;
  readonly repositories: Repositories;
  readonly services: BackendServices;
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
    const repositories = createRepositories(connection.db);
    const services = createBackendServices(connection, repositories, paths);

    return {
      connection,
      paths,
      repositories,
      services,
      dispose: () => closeSqliteConnection(connection),
    };
  } catch (error) {
    await closeSqliteConnection(connection);
    throw error;
  }
}
