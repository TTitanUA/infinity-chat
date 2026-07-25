import { join } from 'node:path';
import type { Kysely } from 'kysely';
import type { LocalServicesConfig } from '@main/config/local-services';
import { createFileContextRetriever } from '@main/chat/file-context-retriever';
import { createHttpMemoryReranker } from '@main/chat/http-memory-reranker';
import { resolveChatMessageTraceMode } from '@main/chat/message-trace-recorder';
import { createHttpStoryReranker } from '@main/story/story-reranker';
import { createMemoryContextRetriever } from '@main/chat/memory-context-retriever';
import { createTokenizerRuntime } from '@main/chat/tokenizer-runtime';
import type { Repositories } from '@main/db/repositories';
import type {
  AppJournalEntryRow,
  InfinityDatabase,
  JsonValue,
  TimestampValue,
} from '@main/db/schema';
import { createFileVaultClient } from '@main/files/file-vault-client';
import {
  createFileIngestionRunner,
  type FileIngestionRunner,
} from '@main/files/file-ingestion-runner';
import { claimAndRunFileIngestionJob } from '@main/files/file-ingestion-worker';
import { createPostgresJobQueue } from '@main/jobs/postgres-job-queue';
import { createProviderAdapterRegistry } from '@main/providers/adapter-registry';
import { createJsonlJournalSink } from '@main/observability/jsonl-journal-sink';
import {
  createJournalService,
  type JournalEntry,
  type JournalRepository,
} from '@main/observability/journal-service';
import { createMemorySemanticIndexer } from '@main/memory/memory-semantic-indexer';
import { createMemoryExtractionPolicy } from '@main/memory/memory-extraction-policy';
import {
  createMemoryExtractionRunner,
  type MemoryExtractionRunner,
} from '@main/memory/memory-extraction-runner';
import { claimAndRunMemoryExtractionJob } from '@main/memory/memory-extraction-worker';
import { createLlmMemoryCandidateExtractor } from '@main/memory/llm-memory-candidate-extractor';
import {
  createMemoryReindexRunner,
  type MemoryReindexRunner,
} from '@main/memory/memory-reindex-runner';
import { claimAndRunMemoryReindexJob } from '@main/memory/memory-reindex-worker';
import {
  createSummaryRefreshRunner,
  type SummaryRefreshRunner,
} from '@main/memory/summary-refresh-runner';
import { claimAndRunSummaryRefreshJob } from '@main/memory/summary-refresh-worker';
import { createConfiguredEmbeddingRuntime } from '@main/rag/embedding-runtime';
import { createQdrantClient } from '@main/rag/qdrant-client';
import { ensureInfinityCollections, qdrantCollections } from '@main/rag/qdrant-collections';
import { createQdrantSemanticIndex } from '@main/rag/semantic-index';
import { createStoryCanonSemanticIndexer } from '@main/story/story-canon-semantic-indexer';
import { createStoryCanonSemanticReindexer } from '@main/story/story-canon-semantic-reindexer';
import { createStoryCanonSemanticRetriever } from '@main/story/story-canon-semantic-retriever';
import {
  createStorySceneCheckpointRunner,
  type StorySceneCheckpointRunner,
} from '@main/story/story-scene-checkpoint-runner';
import { createStorySceneCheckpointSummarizer } from '@main/story/story-scene-checkpoint-summarizer';
import { createStorySceneCompletionSummaryRegenerator } from '@main/story/story-scene-completion-summary-regenerator';
import { createStorySceneMemoryReflectionRegenerator } from '@main/story/story-scene-memory-reflection-regenerator';
import { createStorySceneCanonExtractor } from '@main/story/story-scene-canon-extractor';
import { createStorySceneCanonEventExtractor } from '@main/story/story-scene-canon-event-extractor';
import { createStorySceneGoalDraftGenerator } from '@main/story/story-scene-goal-draft';
import { createStoryAttributeLibraryAssistant } from '@main/story/story-attribute-library-assistant';
import { createStorySceneStorylineExtractor } from '@main/story/story-scene-storyline-extractor';
import { createStorySceneRelationExtractor } from '@main/story/story-scene-relation-extractor';
import { createStorySceneAttributeExtractor } from '@main/story/story-scene-attribute-extractor';
import { createStorySceneBeliefExtractor } from '@main/story/story-scene-belief-extractor';
import { createStoryScenePhantomExtractor } from '@main/story/story-scene-phantom-extractor';
import { createStoryTurnRegistry } from '@main/story/story-turn-cancellation';
import { claimAndRunStorySceneCheckpointJob } from '@main/story/story-scene-checkpoint-worker';
import { createAppSettingsService } from './app-settings-service';
import { createCopilotService } from './copilot-service';
import { createFilesService } from './files-service';
import { createHealthService } from './health-service';
import { createJobsService } from './jobs-service';
import { createMemoryService } from './memory-service';
import { createMessagesService } from './messages-service';
import { createMessageTracesService } from './message-traces-service';
import { createModelSelectionService } from './model-selection-service';
import { createProjectAiChatSettingsService } from './project-ai-chat-settings-service';
import { createProjectsService } from './projects-service';
import { createProvidersService } from './providers-service';
import { createSessionsService } from './sessions-service';
import { createSetupService } from './setup-service';
import { createStoryAttributeLibraryService } from './story-attribute-library-service';
import { createStoryCodexService } from './story-codex-service';
import { createStoryReadinessService } from './story-readiness-service';
import { createStorySceneCheckpointsService } from './story-scene-checkpoints-service';
import { createStoryScenesService } from './story-scenes-service';
import type { LocalDataPaths } from '@main/db/paths';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import { createChatRuntimeService } from './chat-runtime-service';
import { createStoryRuntimeService } from './story-runtime-service';

export type BackendServicesOptions = {
  readonly providerAdapters?: ProviderAdapterRegistry;
  readonly localServicesConfig?: LocalServicesConfig;
  readonly databasePath: string;
};

export type BackendServices = {
  readonly appSettings: ReturnType<typeof createAppSettingsService>;
  readonly chatRuntime: ReturnType<typeof createChatRuntimeService>;
  readonly copilot: ReturnType<typeof createCopilotService>;
  readonly files: ReturnType<typeof createFilesService>;
  readonly health: ReturnType<typeof createHealthService>;
  readonly journal: ReturnType<typeof createJournalService>;
  readonly jobs: ReturnType<typeof createJobsService>;
  readonly memory: ReturnType<typeof createMemoryService>;
  readonly messages: ReturnType<typeof createMessagesService>;
  readonly messageTraces: ReturnType<typeof createMessageTracesService>;
  readonly models: ReturnType<typeof createModelSelectionService>;
  readonly projectAiChats: ReturnType<typeof createProjectAiChatSettingsService>;
  readonly projects: ReturnType<typeof createProjectsService>;
  readonly providers: ReturnType<typeof createProvidersService>;
  readonly sessions: ReturnType<typeof createSessionsService>;
  readonly setup: ReturnType<typeof createSetupService>;
  readonly storyAttributeLibrary: ReturnType<typeof createStoryAttributeLibraryService>;
  readonly storyCodex: ReturnType<typeof createStoryCodexService>;
  readonly storyReadiness: ReturnType<typeof createStoryReadinessService>;
  readonly storySceneCheckpoints: ReturnType<typeof createStorySceneCheckpointsService>;
  readonly storyScenes: ReturnType<typeof createStoryScenesService>;
  readonly storyRuntime: ReturnType<typeof createStoryRuntimeService>;
  readonly fileIngestionRunner?: FileIngestionRunner;
  readonly memoryExtractionRunner?: MemoryExtractionRunner;
  readonly memoryReindexRunner?: MemoryReindexRunner;
  readonly storySceneCheckpointRunner?: StorySceneCheckpointRunner;
  readonly summaryRefreshRunner?: SummaryRefreshRunner;
};

export function createBackendServices(
  db: Kysely<InfinityDatabase>,
  repositories: Repositories,
  paths: LocalDataPaths,
  options: BackendServicesOptions,
): BackendServices {
  const providerAdapters = options.providerAdapters ?? createProviderAdapterRegistry();
  const tokenizerRuntime = createTokenizerRuntime();
  const jobQueue = createPostgresJobQueue(db, { workerId: 'electron-main' });
  const journal = createJournalService({
    repository: createJournalRepositoryAdapter(repositories),
    sinks: [
      createJsonlJournalSink({
        logsDir: resolveJournalLogsDir(paths),
      }),
    ],
  });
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
    localServicesConfig === undefined
      ? undefined
      : createConfiguredEmbeddingRuntime({
          cacheDir: join(paths.dataDir, 'models', 'embedding-cache'),
          localModelPath:
            process.env.INFINITY_LOCAL_EMBEDDING_MODEL_PATH ??
            join(paths.dataDir, 'models', 'embeddings'),
        });
  const qdrantClient =
    localServicesConfig === undefined ? undefined : createQdrantClient(localServicesConfig.qdrant);
  let semanticCollectionsReady: Promise<void> | null = null;
  const ensureSemanticCollections =
    qdrantClient === undefined || embeddingRuntime === undefined
      ? undefined
      : () => {
          semanticCollectionsReady ??= ensureInfinityCollections(qdrantClient, {
            vectorSize: embeddingRuntime.dimensions,
          }).catch((error) => {
            semanticCollectionsReady = null;
            throw error;
          });

          return semanticCollectionsReady;
        };
  const semanticIndex =
    qdrantClient === undefined ? undefined : createQdrantSemanticIndex(qdrantClient);
  const fileContextRetriever =
    semanticIndex === undefined || embeddingRuntime === undefined
      ? undefined
      : createFileContextRetriever({
          collectionName: qdrantCollections.knowledgeChunks,
          embeddingRuntime,
          filesRepository: repositories.files,
          semanticIndex,
        });
  const memorySemanticIndexer =
    semanticIndex === undefined || embeddingRuntime === undefined
      ? undefined
      : createMemorySemanticIndexer({
          embeddingRuntime,
          semanticIndex,
        });
  const storyCanonSemanticIndexer =
    semanticIndex === undefined || embeddingRuntime === undefined
      ? undefined
      : createStoryCanonSemanticIndexer({
          embeddingRuntime,
          semanticIndex,
          ...(ensureSemanticCollections === undefined
            ? {}
            : { ensureCollections: ensureSemanticCollections }),
        });
  const storyCanonSemanticReindexer =
    storyCanonSemanticIndexer === undefined
      ? undefined
      : createStoryCanonSemanticReindexer({
          repositories,
          storyCanonSemanticIndexer,
        });
  const storyCanonSemanticRetriever =
    semanticIndex === undefined || embeddingRuntime === undefined
      ? undefined
      : createStoryCanonSemanticRetriever({
          repositories,
          embeddingRuntime,
          semanticIndex,
          ...(ensureSemanticCollections === undefined
            ? {}
            : { ensureCollections: ensureSemanticCollections }),
          ...(storyCanonSemanticReindexer === undefined ? {} : { storyCanonSemanticReindexer }),
        });
  const memoryReindexRunner =
    memorySemanticIndexer === undefined ||
    embeddingRuntime === undefined ||
    ensureSemanticCollections === undefined
      ? undefined
      : createMemoryReindexRunner({
          claimAndRun: async () => {
            await ensureSemanticCollections();

            return claimAndRunMemoryReindexJob({
              repositories,
              jobQueue,
              memoryIndex: memorySemanticIndexer,
              embeddingRuntimeMetadata: embeddingRuntime.metadata,
            });
          },
          onError: (error) => {
            void journal
              .record({
                level: 'error',
                source: 'job',
                area: 'memory',
                event: 'memory.reindex.runner.failed',
                message: 'Memory reindex runner failed.',
                error,
              })
              .catch((journalError: unknown) => {
                console.warn('Journal record failed.', journalError);
              });
          },
        });
  const memoryContextRetriever =
    semanticIndex === undefined || embeddingRuntime === undefined
      ? undefined
      : createMemoryContextRetriever({
          repositories,
          embeddingRuntime,
          reranker: createHttpMemoryReranker(),
          semanticIndex,
        });
  const memoryExtractionPolicy = createMemoryExtractionPolicy({ jobQueue, journal });
  const llmMemoryCandidateExtractor = createLlmMemoryCandidateExtractor({
    adapterRegistry: providerAdapters,
  });
  const fileIngestionRunner =
    fileVault === undefined ||
    embeddingRuntime === undefined ||
    semanticIndex === undefined ||
    qdrantClient === undefined ||
    ensureSemanticCollections === undefined
      ? undefined
      : createFileIngestionRunner({
          ensureCollections: ensureSemanticCollections,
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
            void journal
              .record({
                level: 'error',
                source: 'job',
                area: 'files',
                event: 'file.ingestion.runner.failed',
                message: 'File ingestion runner failed.',
                error,
              })
              .catch((journalError: unknown) => {
                console.warn('Journal record failed.', journalError);
              });
          },
        });
  const memoryExtractionRunner = createMemoryExtractionRunner({
    claimAndRun: () =>
      claimAndRunMemoryExtractionJob({
        repositories,
        jobQueue,
        llmExtractor: llmMemoryCandidateExtractor,
        ...(embeddingRuntime === undefined ? {} : { embeddingRuntime }),
      }),
    onError: (error) => {
      void journal
        .record({
          level: 'error',
          source: 'job',
          area: 'memory',
          event: 'memory.extraction.runner.failed',
          message: 'Memory extraction runner failed.',
          error,
        })
        .catch((journalError: unknown) => {
          console.warn('Journal record failed.', journalError);
        });
    },
  });
  const summaryRefreshRunner = createSummaryRefreshRunner({
    claimAndRun: () =>
      claimAndRunSummaryRefreshJob({
        repositories,
        jobQueue,
      }),
    onError: (error) => {
      void journal
        .record({
          level: 'error',
          source: 'job',
          area: 'memory',
          event: 'summary.refresh.runner.failed',
          message: 'Summary refresh runner failed.',
          error,
        })
        .catch((journalError: unknown) => {
          console.warn('Journal record failed.', journalError);
        });
    },
  });
  const storySceneCheckpointRunner = createStorySceneCheckpointRunner({
    claimAndRun: () =>
      claimAndRunStorySceneCheckpointJob({
        repositories,
        jobQueue,
        adapterRegistry: providerAdapters,
      }),
    onError: (error) => {
      void journal
        .record({
          level: 'error',
          source: 'job',
          area: 'story',
          event: 'story.scene.checkpoint.runner.failed',
          message: 'Story scene checkpoint runner failed.',
          error,
        })
        .catch((journalError: unknown) => {
          console.warn('Journal record failed.', journalError);
        });
    },
  });
  const storySceneCheckpoints = createStorySceneCheckpointsService(repositories, { jobQueue });
  const storySceneCheckpointSummarizer = createStorySceneCheckpointSummarizer({
    repositories,
    adapterRegistry: providerAdapters,
  });
  const storySceneCompletionSummaryRegenerator = createStorySceneCompletionSummaryRegenerator({
    repositories,
    adapterRegistry: providerAdapters,
  });
  const storySceneCompletionMemoryReflectionRegenerator =
    createStorySceneMemoryReflectionRegenerator({
      repositories,
      adapterRegistry: providerAdapters,
    });
  const storySceneCanonExtractor = createStorySceneCanonExtractor({
    repositories,
    adapterRegistry: providerAdapters,
  });
  // Fix 9 (00plans/story-fixes-plan.md): продюсер кандидатов НОВЫХ событий канона (таймлайна) —
  // до этого канон-события ревью завершения были всегда пустыми (см. story-scene-canon-event-
  // extractor.ts).
  const storySceneCanonEventExtractor = createStorySceneCanonEventExtractor({
    repositories,
    adapterRegistry: providerAdapters,
  });
  const storySceneStorylineExtractor = createStorySceneStorylineExtractor({
    repositories,
    adapterRegistry: providerAdapters,
  });
  const storySceneRelationExtractor = createStorySceneRelationExtractor({
    repositories,
    adapterRegistry: providerAdapters,
  });
  const storySceneAttributeExtractor = createStorySceneAttributeExtractor({
    repositories,
    adapterRegistry: providerAdapters,
  });
  const storySceneBeliefExtractor = createStorySceneBeliefExtractor({
    repositories,
    adapterRegistry: providerAdapters,
  });
  const storyScenePhantomExtractor = createStoryScenePhantomExtractor({
    repositories,
    adapterRegistry: providerAdapters,
  });
  const storySceneGoalDraftGenerator = createStorySceneGoalDraftGenerator({
    repositories,
    adapterRegistry: providerAdapters,
  });
  const storyAttributeLibraryAssistant = createStoryAttributeLibraryAssistant({
    repositories,
    adapterRegistry: providerAdapters,
  });

  // Вынесен в переменную: copilot-сервис применяет предложения ТЕМИ ЖЕ методами кодекс-сервиса
  // (createEntity/updateEntity/createRelation), а не дублирует их логику (ref_slug, canon-индексер).
  const storyCodexService = createStoryCodexService(repositories, {
    ...(storyCanonSemanticIndexer === undefined ? {} : { storyCanonSemanticIndexer }),
  });
  // Вынесен в переменную (Ф7a): copilot-сервис применяет draft.patch ТЕМ ЖЕ projects.updateStoryDraft,
  // которым сохраняется обычная правка черновика с экрана — сервис создаётся здесь один раз, до copilot.
  const projectsService = createProjectsService(repositories, {
    ...(fileVault === undefined ? {} : { fileVault }),
    ...(semanticIndex === undefined ? {} : { semanticIndex }),
    ...(ensureSemanticCollections === undefined ? {} : { ensureSemanticCollections }),
  });
  // Вынесен в переменную (Ф7c): copilot-сервис применяет profile-field.create/attribute-template.create
  // ТЕМИ ЖЕ методами (storyCodex.createProfileField уже доступен через storyCodexService выше;
  // storyLibrary.createTemplate требует отдельный сервис) — создаётся здесь один раз, до copilot.
  const storyAttributeLibraryService = createStoryAttributeLibraryService(repositories, {
    assistant: storyAttributeLibraryAssistant,
  });
  // Общий реестр ходов: storyRuntime регистрирует в нём активные ходы, а storyScenes.resetGenerated
  // через НЕГО ЖЕ обрывает и джойнит активный ход перед откатом сцены. Два раздельных инстанса
  // означали бы, что reset не видит живой ход — гонка «каскад отката vs хвост хода».
  const sharedStoryTurnRegistry = createStoryTurnRegistry();
  // Вынесен в переменную (Ф5-B): copilot-сервис применяет scene.propose ТЕМ ЖЕ storyScenes.create,
  // которым создаётся обычный черновик сцены — сервис создаётся здесь один раз, до copilot.
  const storyScenesService = createStoryScenesService(repositories, {
    ...(storyCanonSemanticIndexer === undefined ? {} : { storyCanonSemanticIndexer }),
    ...(memorySemanticIndexer === undefined ? {} : { memorySemanticIndexer }),
    turnRegistry: sharedStoryTurnRegistry,
    storySceneCheckpointSummarizer,
    storySceneCompletionSummaryRegenerator,
    storySceneCompletionMemoryReflectionRegenerator,
    storySceneCanonExtractor,
    storySceneCanonEventExtractor,
    storySceneStorylineExtractor,
    storySceneRelationExtractor,
    storySceneAttributeExtractor,
    storySceneBeliefExtractor,
    storyScenePhantomExtractor,
    storySceneGoalDraftGenerator,
  });

  return {
    appSettings: createAppSettingsService(repositories),
    chatRuntime: createChatRuntimeService(repositories, providerAdapters, journal, {
      ...(fileContextRetriever === undefined ? {} : { fileContextRetriever }),
      ...(memoryContextRetriever === undefined ? {} : { memoryContextRetriever }),
      memoryExtractionPolicy,
      tokenizerRuntime,
      traceMode: resolveChatMessageTraceMode(),
    }),
    copilot: createCopilotService({
      repositories,
      storyCodex: storyCodexService,
      adapterRegistry: providerAdapters,
      storyScenes: storyScenesService,
      storyLibrary: storyAttributeLibraryService,
      projects: projectsService,
      ...(storyCanonSemanticRetriever === undefined ? {} : { storyCanonSemanticRetriever }),
      journal,
      traceMode: resolveChatMessageTraceMode(),
    }),
    files: createFilesService(repositories, filesDependencies),
    health: createHealthService(
      db,
      repositories,
      options.databasePath,
      options.localServicesConfig,
    ),
    journal,
    jobs: createJobsService(repositories, jobQueue),
    memory: createMemoryService(repositories, {
      jobQueue,
      journal,
      ...(memorySemanticIndexer === undefined ? {} : { memoryIndex: memorySemanticIndexer }),
    }),
    messages: createMessagesService(repositories),
    messageTraces: createMessageTracesService(repositories, {
      // Чтение трейса гейтится тем же тумблером, что и запись (INFINITY_TRACE_MODE → NODE_ENV).
      // Иначе в докер-образе (NODE_ENV=production) трейс пишется, но get возвращает null → «Данных нет».
      isDevelopment: resolveChatMessageTraceMode() === 'development',
    }),
    models: createModelSelectionService(repositories),
    projectAiChats: createProjectAiChatSettingsService(repositories),
    projects: projectsService,
    providers: createProvidersService(repositories, providerAdapters),
    sessions: createSessionsService(repositories),
    setup: createSetupService(paths, repositories, db, providerAdapters, {
      databasePath: options.databasePath,
      ...(options.localServicesConfig
        ? { fileVaultToken: options.localServicesConfig.fileVault.token }
        : {}),
    }),
    storyAttributeLibrary: storyAttributeLibraryService,
    storyCodex: storyCodexService,
    storyReadiness: createStoryReadinessService(repositories),
    storySceneCheckpoints,
    storyScenes: storyScenesService,
    storyRuntime: createStoryRuntimeService(repositories, providerAdapters, journal, {
      memoryExtractionPolicy,
      ...(storyCanonSemanticRetriever === undefined ? {} : { storyCanonSemanticRetriever }),
      storyReranker: createHttpStoryReranker(),
      storySceneCheckpoints,
      tokenizerRuntime,
      turnRegistry: sharedStoryTurnRegistry,
      traceMode: resolveChatMessageTraceMode(),
    }),
    ...(fileIngestionRunner === undefined ? {} : { fileIngestionRunner }),
    memoryExtractionRunner,
    ...(memoryReindexRunner === undefined ? {} : { memoryReindexRunner }),
    storySceneCheckpointRunner,
    summaryRefreshRunner,
  };
}

function resolveJournalLogsDir(paths: LocalDataPaths): string {
  if (process.env.NODE_ENV === 'production') {
    return paths.logsDir;
  }

  return join(process.cwd(), 'logs', 'journal');
}

function createJournalRepositoryAdapter(repositories: Repositories): JournalRepository {
  return {
    async insert(input) {
      const row = await repositories.journal.insert({
        id: input.id,
        createdAt: input.createdAt,
        level: input.level,
        source: input.source,
        area: input.area,
        event: input.event,
        message: input.message,
        projectId: input.projectId ?? null,
        sessionId: input.sessionId ?? null,
        fileId: input.fileId ?? null,
        jobId: input.jobId ?? null,
        providerId: input.providerId ?? null,
        runId: input.runId ?? null,
        correlationId: input.correlationId ?? null,
        durationMs: input.durationMs ?? null,
        details: input.details,
        payload: input.payload ?? null,
        error: input.error ?? null,
      });

      return mapJournalRow(row);
    },
    async list(input) {
      const rows = await repositories.journal.list(input);

      return rows.map(mapJournalRow);
    },
    clear: (input) => repositories.journal.clear(input),
  };
}

function mapJournalRow(row: AppJournalEntryRow): JournalEntry {
  return {
    id: row.id,
    createdAt: timestampToIso(row.created_at),
    level: row.level,
    source: row.source,
    area: row.area,
    event: row.event,
    message: row.message,
    projectId: row.project_id,
    sessionId: row.session_id,
    fileId: row.file_id,
    jobId: row.job_id,
    providerId: row.provider_id,
    runId: row.run_id,
    correlationId: row.correlation_id,
    durationMs: row.duration_ms,
    details: row.details_json as JsonValue,
    payload: row.payload_json,
    error: row.error_json,
  };
}

function timestampToIso(value: TimestampValue): string {
  if (value instanceof Date) {
    return value.toISOString();
  }

  return new Date(value).toISOString();
}
