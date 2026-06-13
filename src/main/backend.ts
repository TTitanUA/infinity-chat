import type pg from 'pg';
import type { Kysely } from 'kysely';
import { buildLocalServicesConfig, type LocalServicesConfig } from './config/local-services';
import { ensureLocalDataPaths } from './db/paths';
import { createPostgresKysely, createPostgresPool } from './db/postgres';
import { runPostgresMigrations } from './db/postgres-migration-runner';
import { postgresMigrations } from './db/postgres-migrations';
import { createRepositories } from './db/repositories';
import type { JournalService, RecordJournalEntryInput } from './observability/journal-service';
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
    const migrationResult = await runPostgresMigrations(postgresPool, postgresMigrations);
    const repositories = createRepositories(db);
    const localServicesConfig =
      input.localServicesConfig ??
      buildLocalServicesConfig({
        fileVaultToken: bootstrapConfig.fileVault.token,
      });
    const services = createBackendServices(db, repositories, paths, {
      databasePath: formatPostgresDatabasePath(localServicesConfig.postgres),
      localServicesConfig,
      ...(input.providerAdapters ? { providerAdapters: input.providerAdapters } : {}),
    });
    await recordJournalSafely(services.journal, {
      level: 'info',
      source: 'main',
      area: 'startup',
      event: 'backend.ready',
      message: 'Backend services are ready.',
      details: {
        appliedMigrationIds: migrationResult.appliedMigrationIds,
      },
    });
    services.fileIngestionRunner?.start();
    services.memoryExtractionRunner?.start();
    services.summaryRefreshRunner?.start();
    services.storySceneCheckpointRunner?.start();
    services.memoryReindexRunner?.start();

    return {
      db,
      postgresPool,
      paths,
      localServicesConfig,
      repositories,
      services,
      dispose: async () => {
        services.fileIngestionRunner?.stop();
        await services.memoryExtractionRunner?.stop();
        await services.summaryRefreshRunner?.stop();
        await services.storySceneCheckpointRunner?.stop();
        await services.memoryReindexRunner?.stop();
        await recordJournalSafely(services.journal, {
          level: 'info',
          source: 'main',
          area: 'shutdown',
          event: 'backend.dispose',
          message: 'Backend services are disposing.',
        });
        await services.journal.dispose();
        await db.destroy();
      },
    };
  } catch (error) {
    await db.destroy();

    throw error;
  }
}

async function recordJournalSafely(
  journal: JournalService,
  input: RecordJournalEntryInput,
): Promise<void> {
  try {
    await journal.record(input);
  } catch (error) {
    console.warn('Journal record failed.', error);
  }
}
