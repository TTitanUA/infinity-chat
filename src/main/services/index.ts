import type { Kysely } from 'kysely';
import type { LocalServicesConfig } from '@main/config/local-services';
import type { Repositories } from '@main/db/repositories';
import type { InfinityDatabase } from '@main/db/schema';
import { createFileVaultClient } from '@main/files/file-vault-client';
import { createPostgresJobQueue } from '@main/jobs/postgres-job-queue';
import { createProviderAdapterRegistry } from '@main/providers/adapter-registry';
import { createAppSettingsService } from './app-settings-service';
import { createFilesService } from './files-service';
import { createHealthService } from './health-service';
import { createJobsService } from './jobs-service';
import { createMemoryService } from './memory-service';
import { createMessagesService } from './messages-service';
import { createProjectsService } from './projects-service';
import { createProvidersService } from './providers-service';
import { createSessionsService } from './sessions-service';
import { createSetupService } from './setup-service';
import type { LocalDataPaths } from '@main/db/paths';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import { createChatRuntimeService } from './chat-runtime-service';

export type BackendServicesOptions = {
  readonly providerAdapters?: ProviderAdapterRegistry;
  readonly localServicesConfig?: LocalServicesConfig;
  readonly databasePath: string;
};

export function createBackendServices(
  db: Kysely<InfinityDatabase>,
  repositories: Repositories,
  paths: LocalDataPaths,
  options: BackendServicesOptions,
) {
  const providerAdapters = options.providerAdapters ?? createProviderAdapterRegistry();
  const jobQueue = createPostgresJobQueue(db, { workerId: 'electron-main' });
  const filesDependencies =
    options.localServicesConfig === undefined
      ? { jobQueue }
      : {
          fileVault: createFileVaultClient(options.localServicesConfig.fileVault),
          jobQueue,
        };

  return {
    appSettings: createAppSettingsService(repositories),
    chatRuntime: createChatRuntimeService(repositories, providerAdapters),
    files: createFilesService(repositories, filesDependencies),
    health: createHealthService(
      db,
      repositories,
      options.databasePath,
      options.localServicesConfig,
    ),
    jobs: createJobsService(repositories, jobQueue),
    memory: createMemoryService(repositories),
    messages: createMessagesService(repositories),
    projects: createProjectsService(repositories),
    providers: createProvidersService(repositories, providerAdapters),
    sessions: createSessionsService(repositories),
    setup: createSetupService(paths, repositories, db, providerAdapters, {
      databasePath: options.databasePath,
      ...(options.localServicesConfig
        ? { fileVaultToken: options.localServicesConfig.fileVault.token }
        : {}),
    }),
  };
}

export type BackendServices = ReturnType<typeof createBackendServices>;
