import type { Repositories } from '@main/db/repositories';
import type { SqliteConnection } from '@main/db/sqlite';
import { createProviderAdapterRegistry } from '@main/providers/adapter-registry';
import { createFileIngestionQueue, type FileIngestionQueue } from '@main/files/file-ingestion-queue';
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
import type { DatabasePaths } from '@main/db/paths';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import { createChatRuntimeService } from './chat-runtime-service';

export type BackendServicesOptions = {
  readonly providerAdapters?: ProviderAdapterRegistry;
  readonly fileIngestionQueue?: FileIngestionQueue;
};

export function createBackendServices(
  connection: SqliteConnection,
  repositories: Repositories,
  paths: DatabasePaths,
  options: BackendServicesOptions = {},
) {
  const providerAdapters = options.providerAdapters ?? createProviderAdapterRegistry();
  const fileIngestionQueue =
    options.fileIngestionQueue ?? createFileIngestionQueue(repositories, paths);

  return {
    appSettings: createAppSettingsService(repositories),
    chatRuntime: createChatRuntimeService(repositories, providerAdapters),
    files: createFilesService(repositories, paths, {
      enqueueIngestion: fileIngestionQueue.enqueue,
    }),
    health: createHealthService(connection, repositories),
    jobs: createJobsService(repositories),
    memory: createMemoryService(repositories),
    messages: createMessagesService(repositories),
    projects: createProjectsService(repositories),
    providers: createProvidersService(repositories, providerAdapters),
    sessions: createSessionsService(repositories),
    setup: createSetupService(paths, repositories, connection.db, providerAdapters),
    dispose: () => fileIngestionQueue.dispose(),
  };
}

export type BackendServices = ReturnType<typeof createBackendServices>;
