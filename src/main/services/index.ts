import type { Kysely } from 'kysely';
import type { LocalServicesConfig } from '@main/config/local-services';
import type { Repositories } from '@main/db/repositories';
import type { InfinityDatabase } from '@main/db/schema';
import { createFileVaultClient } from '@main/files/file-vault-client';
import {
  createFileIngestionRunner,
  type FileIngestionRunner,
} from '@main/files/file-ingestion-runner';
import { claimAndRunFileIngestionJob } from '@main/files/file-ingestion-worker';
import { createPostgresJobQueue } from '@main/jobs/postgres-job-queue';
import { createProviderAdapterRegistry } from '@main/providers/adapter-registry';
import { createLocalHashEmbeddingRuntime } from '@main/rag/local-embedding-runtime';
import { createQdrantClient } from '@main/rag/qdrant-client';
import { ensureInfinityCollections, qdrantCollections } from '@main/rag/qdrant-collections';
import { createQdrantSemanticIndex } from '@main/rag/semantic-index';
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

export type BackendServices = {
  readonly appSettings: ReturnType<typeof createAppSettingsService>;
  readonly chatRuntime: ReturnType<typeof createChatRuntimeService>;
  readonly files: ReturnType<typeof createFilesService>;
  readonly health: ReturnType<typeof createHealthService>;
  readonly jobs: ReturnType<typeof createJobsService>;
  readonly memory: ReturnType<typeof createMemoryService>;
  readonly messages: ReturnType<typeof createMessagesService>;
  readonly projects: ReturnType<typeof createProjectsService>;
  readonly providers: ReturnType<typeof createProvidersService>;
  readonly sessions: ReturnType<typeof createSessionsService>;
  readonly setup: ReturnType<typeof createSetupService>;
  readonly fileIngestionRunner?: FileIngestionRunner;
};

export function createBackendServices(
  db: Kysely<InfinityDatabase>,
  repositories: Repositories,
  paths: LocalDataPaths,
  options: BackendServicesOptions,
): BackendServices {
  const providerAdapters = options.providerAdapters ?? createProviderAdapterRegistry();
  const jobQueue = createPostgresJobQueue(db, { workerId: 'electron-main' });
  const localServicesConfig = options.localServicesConfig;
  const fileVault =
    localServicesConfig === undefined
      ? undefined
      : createFileVaultClient(localServicesConfig.fileVault);
  const filesDependencies =
    fileVault === undefined
      ? { jobQueue }
      : {
          fileVault,
          jobQueue,
        };
  const embeddingRuntime =
    localServicesConfig === undefined ? undefined : createLocalHashEmbeddingRuntime();
  const qdrantClient =
    localServicesConfig === undefined ? undefined : createQdrantClient(localServicesConfig.qdrant);
  const semanticIndex =
    qdrantClient === undefined ? undefined : createQdrantSemanticIndex(qdrantClient);
  const fileIngestionRunner =
    fileVault === undefined ||
    embeddingRuntime === undefined ||
    semanticIndex === undefined ||
    qdrantClient === undefined
      ? undefined
      : createFileIngestionRunner({
          ensureCollections: () =>
            ensureInfinityCollections(qdrantClient, {
              vectorSize: embeddingRuntime.dimensions,
            }),
          claimAndRun: () =>
            claimAndRunFileIngestionJob({
              repositories,
              jobQueue,
              fileVault,
              semanticIndex,
              embeddingRuntime,
              collectionName: qdrantCollections.knowledgeChunks,
            }),
          onError: (error) => {
            console.error('File ingestion runner failed.', error);
          },
        });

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
    ...(fileIngestionRunner === undefined ? {} : { fileIngestionRunner }),
  };
}
