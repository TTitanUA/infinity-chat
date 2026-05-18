import type { Repositories } from '@main/db/repositories';
import type { SqliteConnection } from '@main/db/sqlite';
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

export function createBackendServices(
  connection: SqliteConnection,
  repositories: Repositories,
  paths: DatabasePaths,
) {
  return {
    appSettings: createAppSettingsService(repositories),
    files: createFilesService(repositories),
    health: createHealthService(connection, repositories),
    jobs: createJobsService(repositories),
    memory: createMemoryService(repositories),
    messages: createMessagesService(repositories),
    projects: createProjectsService(repositories),
    providers: createProvidersService(repositories),
    sessions: createSessionsService(repositories),
    setup: createSetupService(paths, repositories, connection.db),
  };
}

export type BackendServices = ReturnType<typeof createBackendServices>;
