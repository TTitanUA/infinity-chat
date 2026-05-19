import type pg from 'pg';
import type { Kysely } from 'kysely';
import { buildLocalServicesConfig, type LocalServicesConfig } from './config/local-services';
import { ensureLocalDataPaths } from './db/paths';
import { createPostgresKysely, createPostgresPool } from './db/postgres';
import { runPostgresMigrations } from './db/postgres-migration-runner';
import { postgresMigrations } from './db/postgres-migrations';
import { createRepositories } from './db/repositories';
import { createBackendServices } from './services';
import type { LocalDataPaths } from './db/paths';
import type { Repositories } from './db/repositories';
import type { InfinityDatabase } from './db/schema';
import type { BackendServices } from './services';
import type { ProviderAdapterRegistry } from './providers/adapter-registry';

export type MainBackend = {
  readonly db: Kysely<InfinityDatabase>;
  readonly postgresPool: pg.Pool;
  readonly paths: LocalDataPaths;
  readonly localServicesConfig: LocalServicesConfig;
  readonly repositories: Repositories;
  readonly services: BackendServices;
  readonly dispose: () => Promise<void>;
};

export type CreateMainBackendInput = {
  readonly userDataPath: string;
  readonly providerAdapters?: ProviderAdapterRegistry;
  readonly postgresPool?: pg.Pool;
  readonly localServicesConfig?: LocalServicesConfig;
};

const fileVaultTokenSettingKey = 'localServices.fileVaultToken';

function formatPostgresDatabasePath(config: LocalServicesConfig['postgres']): string {
  return `postgres://${config.host}:${config.port}/${config.database}`;
}

export async function createMainBackend(input: CreateMainBackendInput): Promise<MainBackend> {
  const paths = await ensureLocalDataPaths(input.userDataPath);
  const bootstrapConfig =
    input.localServicesConfig ?? buildLocalServicesConfig({ fileVaultToken: '' });
  const postgresPool = input.postgresPool ?? createPostgresPool(bootstrapConfig.postgres);
  const db = createPostgresKysely(postgresPool);

  try {
    await runPostgresMigrations(postgresPool, postgresMigrations);
    const repositories = createRepositories(db);
    const storedFileVaultToken =
      await repositories.appSettings.get<string>(fileVaultTokenSettingKey);
    const localServicesConfig =
      input.localServicesConfig ??
      buildLocalServicesConfig({
        fileVaultToken: storedFileVaultToken ?? bootstrapConfig.fileVault.token,
      });
    const services = createBackendServices(db, repositories, paths, {
      databasePath: formatPostgresDatabasePath(localServicesConfig.postgres),
      localServicesConfig,
      ...(input.providerAdapters ? { providerAdapters: input.providerAdapters } : {}),
    });
    services.fileIngestionRunner?.start();

    return {
      db,
      postgresPool,
      paths,
      localServicesConfig,
      repositories,
      services,
      dispose: async () => {
        services.fileIngestionRunner?.stop();
        await db.destroy();
      },
    };
  } catch (error) {
    await db.destroy();

    throw error;
  }
}
