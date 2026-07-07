import type { z } from 'zod';
import { createId } from '@main/db/ids';
import { decodeJson } from '@main/db/json';
import type { Repositories, StoryCharacterAgentListRow } from '@main/db/repositories';
import type { CopilotProposalRow, JsonValue, MessageRow, SessionRow } from '@main/db/schema';
import { createMessageTraceRecorder, type ChatMessageTraceMode } from '@main/chat';
import { resolveRuntimeChatModel } from '@main/chat/runtime-model-selection';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import type { ProviderChatMessage } from '@main/providers/types';
import {
  buildCopilotProjectSnapshot,
  formatCopilotProjectSnapshot,
  resolveCopilotEntityRef,
  resolveCopilotSceneRef,
  type CopilotProjectSnapshot,
} from '@main/story/copilot-project-snapshot';
import { createCopilotRecall, type CopilotRecall, type CopilotRecallResult } from '@main/story/copilot-recall';
import {
  buildCopilotLibrarySnapshot,
  formatCopilotLibrarySnapshotBlock,
} from '@main/story/copilot-library-snapshot';
import type { StoryCanonSemanticRetriever } from '@main/story/story-canon-semantic-retriever';
import {
  buildCopilotDispatcherMessages,
  buildCopilotDispatcherSystemPrompt,
  COPILOT_LIBRARY_DISPATCHER_SYSTEM_PROMPT,
  COPILOT_THREAD_HISTORY_LIMIT,
  COPILOT_THREAD_MESSAGE_CHAR_LIMIT,
  CopilotDispatcherError,
  type CopilotDispatcherFocus,
  runCopilotDispatcher,
} from '@main/story/copilot-dispatcher';
import {
  CopilotOperationError,
  isCopilotOperationReplyResult,
  type CopilotOperationContext,
  type CopilotOperationResult,
} from '@main/story/copilot-operations/types';
import { runEntityPatchOperation } from '@main/story/copilot-operations/entity-patch';
import { runEntityCreateOperation } from '@main/story/copilot-operations/entity-create';
import { runEntityFieldsPreviewOperation } from '@main/story/copilot-operations/entity-fields-preview';
import { runEntityFillFromDraftOperation } from '@main/story/copilot-operations/entity-fill-from-draft';
import { runEntityFillAgentFromDraftOperation } from '@main/story/copilot-operations/entity-fill-agent-from-draft';
import { runEntityFillAgentOperation } from '@main/story/copilot-operations/entity-fill-agent';
import { runAuditFillOperation } from '@main/story/copilot-operations/audit-fill';
import { runSceneProposeOperation } from '@main/story/copilot-operations/scene-propose';
import { runDraftPatchOperation } from '@main/story/copilot-operations/draft-patch';
import {
  runDraftExtractOperation,
  runDraftPreviewOperation,
} from '@main/story/copilot-operations/draft-extract';
import { runBeliefsExtractOperation } from '@main/story/copilot-operations/beliefs-extract';
import { runRelationsExtractOperation } from '@main/story/copilot-operations/relations-extract';
import { runRelationsSuggestOperation } from '@main/story/copilot-operations/relations-suggest';
import { runPerspectivesSuggestOperation } from '@main/story/copilot-operations/perspectives-suggest';
import { runParametersPatchOperation } from '@main/story/copilot-operations/parameters-patch';
import { runScenePatchOperation } from '@main/story/copilot-operations/scene-patch';
import { runProfileFieldCreateOperation } from '@main/story/copilot-operations/profile-field-create';
import { runAttributeTemplateCreateOperation } from '@main/story/copilot-operations/attribute-template-create';
import { recordCopilotTraceGraph } from '@main/story/copilot-trace';
import type { StoryStageTrace } from '@main/story/story-llm-json';
import {
  createStoryTurnRegistry,
  isStoryTurnAbort,
  storyTurnKey,
} from '@main/story/story-turn-cancellation';
import { resolveStoryStageCall, type StoryStageCall } from '@main/story/story-stage-model-selection';
import type { StoryRuntimeJournal } from '@main/story/story-runtime-narrator-journal';
import { persistStoryTraceSafely } from '@main/story/story-runtime-narrator-trace';
import type { StoryScenesService } from './story-scenes-service';
import type { StoryCodexService } from './story-codex-service';
import type { StoryAttributeLibraryService } from './story-attribute-library-service';
import type { ProjectsService } from './projects-service';
import { mapMessage } from './mappers';
import {
  ipcContracts,
  type CopilotStreamEvent as SharedCopilotStreamEvent,
  type IpcRequest,
  type IpcResponse,
} from '@shared/ipc';
import {
  buildCopilotThreadSettings,
  COPILOT_LIBRARY_SYSTEM_ROLE,
  copilotAttributeTemplatePayloadSchema,
  copilotBeliefAuthorPayloadSchema,
  copilotDraftPatchPayloadSchema,
  copilotEntityCreatePayloadSchema,
  copilotEntityPatchPayloadSchema,
  copilotParametersPatchPayloadSchema,
  copilotProfileFieldCreatePayloadSchema,
  copilotProposalPayloadSchema,
  copilotProposalProvenanceSchema,
  copilotRelationCreatePayloadSchema,
  copilotScenePatchPayloadSchema,
  copilotSceneProposePayloadSchema,
  copilotThreadSettingsSchema,
  isCopilotLibraryProjectSettings,
  isCopilotThreadSession,
  resolveAllowedCopilotOperations,
  COPILOT_SURFACE_LABELS,
  type CopilotDispatcherDecision,
  type CopilotEntityPatchAgentPayload,
  type CopilotOperationKind,
  type CopilotProposalDto,
  type CopilotThreadDto,
  type CopilotThreadScope,
  type CopilotThreadSettings,
} from '@shared/story-copilot';
import {
  STORY_COPILOT_DISPATCHER_CHAT_KEY,
  STORY_COPILOT_EXECUTOR_CHAT_KEY,
} from '@shared/story-stage-sampling';
import {
  storyScenePreparationSchema,
  storySceneDraftPreparationInputSchema,
  type StorySceneActor,
} from '@shared/story-scene-settings';
import { storyCharacterAgentConfigSchema } from '@shared/story-character-agents';
import {
  createDefaultStoryParameters,
  normalizeStoryParameters,
  storyProjectDraftSettingsSchema,
  type StoryParameters,
} from '@shared/story-settings';

// Соавтор: Ф4 построил хранение (треды/предложения, без LLM); Ф5 добавляет диспетчер+операции
// (sendTurn), LLM-сводку закрытия треда (closeThread) и аппликатор для scene.propose + секции
// `agent` патча персонажа. applyProposal/rejectProposal/createProposal/listProposals/
// createThread/listThreads — логика Ф4, не тронута по существу.

// Совпадает 1:1 с @shared/ipc copilotStreamEventSchema — переиспользуем выведенный тип, чтобы
// сигнатура сервиса не могла разойтись с формой, которую register-ipc-handlers.ts валидирует на
// выходе (copilotStreamEventSchema.parse(streamEvent) при отправке в SSE).
export type CopilotStreamEvent = SharedCopilotStreamEvent;

export type CopilotEventEmitter = (event: CopilotStreamEvent) => void;

export type CopilotService = {
  ensureLibraryScope(): Promise<IpcResponse<'copilot:ensureLibraryScope'>>;
  createThread(input: IpcRequest<'copilot:createThread'>): Promise<IpcResponse<'copilot:createThread'>>;
  listThreads(input: IpcRequest<'copilot:listThreads'>): Promise<IpcResponse<'copilot:listThreads'>>;
  closeThread(input: IpcRequest<'copilot:closeThread'>): Promise<IpcResponse<'copilot:closeThread'>>;
  deleteThread(
    input: IpcRequest<'copilot:deleteThread'>,
  ): Promise<IpcResponse<'copilot:deleteThread'>>;
  createProposal(
    input: IpcRequest<'copilot:createProposal'>,
  ): Promise<IpcResponse<'copilot:createProposal'>>;
  listProposals(
    input: IpcRequest<'copilot:listProposals'>,
  ): Promise<IpcResponse<'copilot:listProposals'>>;
  applyProposal(
    input: IpcRequest<'copilot:applyProposal'>,
  ): Promise<IpcResponse<'copilot:applyProposal'>>;
  rejectProposal(
    input: IpcRequest<'copilot:rejectProposal'>,
  ): Promise<IpcResponse<'copilot:rejectProposal'>>;
  sendTurn(
    input: IpcRequest<'copilot:sendTurn'>,
    emit: CopilotEventEmitter,
  ): Promise<IpcResponse<'copilot:sendTurn'>>;
  cancelTurn(
    input: IpcRequest<'copilot:cancelTurn'>,
  ): Promise<IpcResponse<'copilot:cancelTurn'>>;
  regenerateTurn(
    input: IpcRequest<'copilot:regenerateTurn'>,
    emit: CopilotEventEmitter,
  ): Promise<IpcResponse<'copilot:regenerateTurn'>>;
};

export type CopilotServiceDependencies = {
  readonly repositories: Repositories;
  readonly storyCodex: StoryCodexService;
  readonly adapterRegistry: ProviderAdapterRegistry;
  readonly storyScenes: StoryScenesService;
  // Ф7c: аппликатор attribute-template.create создаёт шаблон ТЕМ ЖЕ сервисным методом, что канал
  // storyLibrary:createTemplate (дубль key уже проверяет сам сервис — RangeError).
  readonly storyLibrary: StoryAttributeLibraryService;
  // Ф7a: аппликатор draft.patch сохраняет markdown ТЕМ ЖЕ сервисным методом, что канал
  // projects:updateStoryDraft (не сырой репозиторий — метод сам решает setupPhase/settingsVersion).
  readonly projects: ProjectsService;
  readonly storyCanonSemanticRetriever?: StoryCanonSemanticRetriever;
  readonly journal?: StoryRuntimeJournal;
  readonly traceMode?: ChatMessageTraceMode;
};

export function createCopilotService(input: CopilotServiceDependencies): CopilotService {
  const {
    repositories,
    storyCodex,
    adapterRegistry,
    storyScenes,
    storyLibrary,
    projects,
    storyCanonSemanticRetriever,
    journal,
    traceMode,
  } = input;

  // Общий набор зависимостей пайплайна хода — sendTurn и regenerateTurn гоняют один и тот же
  // executeCopilotTurnPipeline, различаясь лишь подготовкой сообщений (новые vs переиспользованные).
  const deps: CopilotTurnDeps = {
    repositories,
    storyCodex,
    adapterRegistry,
    storyScenes,
    storyLibrary,
    projects,
    ...(storyCanonSemanticRetriever === undefined ? {} : { storyCanonSemanticRetriever }),
    ...(journal === undefined ? {} : { journal }),
    ...(traceMode === undefined ? {} : { traceMode }),
  };

  // Реестр отмены хода соавтора — по одному AbortController на тред (переиспользуем доменно-
  // нейтральный storyTurnRegistry, несмотря на «story» в имени). cancelTurn обрывает активный ход,
  // sendTurn/regenerateTurn запускают его под run(signal).
  const turnRegistry = createStoryTurnRegistry();

  return {
    async ensureLibraryScope() {
      return { projectId: await ensureCopilotLibraryScopeProjectId(repositories) };
    },

    async createThread(rawInput) {
      const parsed = ipcContracts['copilot:createThread'].input.parse(rawInput);
      await requireStoryProject(repositories, parsed.projectId);

      const title = parsed.title ?? defaultThreadTitle();
      const settings = buildCopilotThreadSettings(
        parsed.scope === undefined ? {} : { scope: parsed.scope },
      );
      const session = await repositories.sessions.createSession({
        projectId: parsed.projectId,
        title,
        settings,
      });

      return mapCopilotThread(session, 0);
    },

    async listThreads(rawInput) {
      const parsed = ipcContracts['copilot:listThreads'].input.parse(rawInput);
      await requireStoryProject(repositories, parsed.projectId);

      const sessions = await repositories.sessions.listSessions(parsed.projectId);
      const threadSessions = sessions.filter((session) =>
        isCopilotThreadSession(decodeJson<unknown>(session.settings_json)),
      );
      const pendingCounts = await repositories.copilotProposals.countPendingByThread(
        threadSessions.map((session) => session.id),
      );

      return threadSessions.map((session) =>
        mapCopilotThread(session, pendingCounts.get(session.id) ?? 0),
      );
    },

    async closeThread(rawInput) {
      const parsed = ipcContracts['copilot:closeThread'].input.parse(rawInput);
      await requireStoryProject(repositories, parsed.projectId);

      const session = await requireCopilotThread(
        repositories,
        parsed.projectId,
        parsed.threadSessionId,
      );
      const threadSettings = parseCopilotThreadSettings(session);
      const proposals = await repositories.copilotProposals.listByThread(session.id);
      const deterministicSummary = buildClosedThreadSummary(proposals);
      const llmSummary = await tryBuildCopilotClosedThreadLlmSummary({
        repositories,
        adapterRegistry,
        ...(journal === undefined ? {} : { journal }),
        project: await requireStoryProjectRow(repositories, parsed.projectId),
        thread: session,
        deterministicSummary,
      });
      const closedSummary =
        llmSummary === null ? deterministicSummary : `${llmSummary}\n\n${deterministicSummary}`;
      const updated = await repositories.sessions.updateSession({
        id: session.id,
        status: 'archived',
        settings: { ...threadSettings, closedSummary },
      });

      return mapCopilotThread(updated, 0);
    },

    async deleteThread(rawInput) {
      const parsed = ipcContracts['copilot:deleteThread'].input.parse(rawInput);
      await requireStoryProject(repositories, parsed.projectId);

      const session = await requireCopilotThread(
        repositories,
        parsed.projectId,
        parsed.threadSessionId,
      );

      // Если тред занят ходом на сервере — сперва обрываем его, чтобы пайплайн не писал в
      // удаляемую сессию после сноса (записи упадут/осиротеют). cancel — no-op, если хода нет.
      turnRegistry.cancel(storyTurnKey(parsed.projectId, session.id));

      // Сессия сносится целиком: сообщения (FK sessions ON DELETE CASCADE), предложения
      // (copilot_proposals.thread_session_id ON DELETE CASCADE) и трассы уходят каскадом. Уже
      // применённые к миру правки НЕ откатываются — они живут в кодексе/черновике, тред лишь их родил.
      await repositories.sessions.deleteSession(session.id);

      return { deleted: true };
    },

    async createProposal(rawInput) {
      const parsed = ipcContracts['copilot:createProposal'].input.parse(rawInput);
      await requireStoryProject(repositories, parsed.projectId);
      await requireCopilotThread(repositories, parsed.projectId, parsed.threadSessionId);

      // Доменная строгость payload↔kind — IPC-контракт валидирует только транспортную форму
      // (jsonValueSchema); здесь — точная схема по конкретному kind (discriminated union).
      const validated = copilotProposalPayloadSchema.parse({
        kind: parsed.kind,
        payload: parsed.payload,
      });

      const row = await repositories.copilotProposals.create({
        projectId: parsed.projectId,
        threadSessionId: parsed.threadSessionId,
        kind: validated.kind,
        payload: validated.payload,
        provenance: copilotProposalProvenanceSchema.parse(parsed.provenance ?? {}),
      });

      return mapCopilotProposal(row);
    },

    async listProposals(rawInput) {
      const parsed = ipcContracts['copilot:listProposals'].input.parse(rawInput);
      await requireStoryProject(repositories, parsed.projectId);

      const rows = await repositories.copilotProposals.listByProject({
        projectId: parsed.projectId,
        ...(parsed.threadSessionId === undefined ? {} : { threadSessionId: parsed.threadSessionId }),
        ...(parsed.status === undefined ? {} : { status: parsed.status }),
      });

      return rows.map(mapCopilotProposal);
    },

    async applyProposal(rawInput) {
      const parsed = ipcContracts['copilot:applyProposal'].input.parse(rawInput);
      await requireStoryProject(repositories, parsed.projectId);

      const row = await requireCopilotProposal(repositories, parsed.projectId, parsed.proposalId);

      if (row.status === 'rejected') {
        throw new RangeError('Предложение отклонено.');
      }

      if (row.status === 'accepted') {
        // Идемпотентность: повторный apply уже принятого предложения — no-op, возвращаем текущее
        // состояние без повторного обращения к кодекс-сервисам.
        const entityId = readAppliedEntityId(row);

        return { proposal: mapCopilotProposal(row), result: { entityId } };
      }

      try {
        const entityId = await applyPendingProposal(
          repositories,
          storyCodex,
          storyScenes,
          storyLibrary,
          projects,
          row,
          // Ручной «Принять»: attribute-template.create — no-op, черновик уходит в форму библиотеки.
          false,
        );
        const applied = await repositories.copilotProposals.updateStatus({
          id: row.id,
          status: 'accepted',
          appliedAt: new Date().toISOString(),
          error: null,
          // appliedEntityId живёт в provenance (не отдельной колонкой) — читает его повторный
          // idempotent apply ниже (readAppliedEntityId), не трогая уже применённые записи заново.
          provenance: { ...decodeJson<Record<string, JsonValue>>(row.provenance_json), appliedEntityId: entityId },
        });

        return { proposal: mapCopilotProposal(applied), result: { entityId } };
      } catch (error) {
        // Ошибка применения: статус ОСТАЁТСЯ pending (не accepted, не отдельный error-статус —
        // модель статусов Ф4 всего три значения), причина пишется в error для диагностики.
        await repositories.copilotProposals.updateStatus({
          id: row.id,
          status: 'pending',
          error: error instanceof Error ? error.message : String(error),
        });

        throw error;
      }
    },

    async rejectProposal(rawInput) {
      const parsed = ipcContracts['copilot:rejectProposal'].input.parse(rawInput);
      await requireStoryProject(repositories, parsed.projectId);

      const row = await requireCopilotProposal(repositories, parsed.projectId, parsed.proposalId);

      if (row.status === 'accepted') {
        throw new RangeError('Предложение уже применено, отклонить нельзя.');
      }

      if (row.status === 'rejected') {
        return mapCopilotProposal(row);
      }

      const rejected = await repositories.copilotProposals.updateStatus({
        id: row.id,
        status: 'rejected',
      });

      return mapCopilotProposal(rejected);
    },

    async sendTurn(rawInput, emit) {
      const parsed = ipcContracts['copilot:sendTurn'].input.parse(rawInput);
      const project = await requireStoryProjectRow(repositories, parsed.projectId);
      const thread = await requireCopilotThread(repositories, parsed.projectId, parsed.threadSessionId);

      if (thread.status === 'archived') {
        throw new RangeError('Тред закрыт.');
      }

      const setup = await prepareCopilotTurn(deps, project, thread);

      // Ход исполняется под реестром отмены: cancelTurn (кнопка «Стоп») обрывает его signal, и
      // executeCopilotTurnPipeline завершает ход остановкой вместо ошибки (см. isStoryTurnAbort ниже).
      return turnRegistry.run(storyTurnKey(project.id, thread.id), async (signal) => {
        const { provider, chatModel } = setup.modelSelection;
        const runId = createId();
        const userMessage = await repositories.messages.appendMessage({
          projectId: project.id,
          sessionId: thread.id,
          role: 'user',
          content: parsed.content,
          status: 'complete',
          metadata: { runId },
          tokenCount: null,
        });
        const assistantStreaming = await repositories.messages.createStreamingAssistantMessage({
          projectId: project.id,
          sessionId: thread.id,
          metadata: {
            runId,
            providerId: provider.id,
            providerKind: provider.kind,
            modelId: chatModel.id,
            modelName: chatModel.display_name,
            providerModelId: chatModel.provider_model_id,
          },
        });
        const traceRecorder = createMessageTraceRecorder({
          mode: traceMode ?? 'production',
          projectId: project.id,
          sessionId: thread.id,
          runId,
          assistantMessageId: assistantStreaming.id,
        });

        return executeCopilotTurnPipeline(deps, {
          project,
          thread,
          setup,
          runId,
          userMessage,
          assistantStreaming,
          traceRecorder,
          content: parsed.content,
          emit,
          signal,
        });
      });
    },

    async cancelTurn(rawInput) {
      const parsed = ipcContracts['copilot:cancelTurn'].input.parse(rawInput);

      return { cancelled: turnRegistry.cancel(storyTurnKey(parsed.projectId, parsed.threadSessionId)) };
    },

    async regenerateTurn(rawInput, emit) {
      const parsed = ipcContracts['copilot:regenerateTurn'].input.parse(rawInput);
      const project = await requireStoryProjectRow(repositories, parsed.projectId);
      const thread = await requireCopilotThread(repositories, parsed.projectId, parsed.threadSessionId);

      if (thread.status === 'archived') {
        throw new RangeError('Тред закрыт.');
      }

      // Перегенерация НА МЕСТЕ: находим assistant-сообщение хода и предшествующее ему сообщение
      // автора — его текст переиспользуем как вход (нового сообщения автора не добавляем, лента не
      // двоится). Кап окна — потолок листинга; ретрай в UI доступен только на последнем ходе, он
      // всегда внутри окна.
      const recent = await repositories.messages.listRecentMessages(thread.id, 200);
      const assistantIndex = recent.findIndex(
        (message) => message.id === parsed.assistantMessageId && message.role === 'assistant',
      );

      if (assistantIndex < 0) {
        throw new RangeError('Сообщение хода недоступно для повтора.');
      }

      // Перегенерировать можно ТОЛЬКО последний ход треда (UI и так предлагает ретрай лишь на нём).
      // Иначе сброс среднего assistant-сообщения оставил бы более поздние ходы в ленте, и
      // buildCopilotThreadHistory подсунул бы будущие реплики как контекст ДО повторяемого хода
      // (listRecentMessages возвращает asc — «хвост» после цели уцелел бы). Жёсткий guard на сервере,
      // а не только конвенция клиента: канал доступен и по сырому RPC.
      if (assistantIndex !== recent.length - 1) {
        throw new RangeError('Повторить можно только последний ход треда.');
      }

      const priorUserMessage = [...recent.slice(0, assistantIndex)]
        .reverse()
        .find((message) => message.role === 'user');

      if (priorUserMessage === undefined) {
        throw new RangeError('Нет исходного сообщения автора для повтора.');
      }

      const setup = await prepareCopilotTurn(deps, project, thread);

      return turnRegistry.run(storyTurnKey(project.id, thread.id), async (signal) => {
        const { provider, chatModel } = setup.modelSelection;
        const runId = createId();

        // Сносим НЕпринятые предложения прошлого прохода этого хода (принятые уже применены к миру —
        // их не трогаем), иначе они копились бы с каждым повтором.
        await repositories.copilotProposals.deleteByMessage({
          messageId: parsed.assistantMessageId,
          keepAccepted: true,
        });

        // Переиспользуем ТО ЖЕ assistant-сообщение: сбрасываем в streaming/пусто под новый runId.
        const assistantStreaming = await repositories.messages.updateMessage({
          id: parsed.assistantMessageId,
          content: '',
          status: 'streaming',
          metadata: {
            runId,
            providerId: provider.id,
            providerKind: provider.kind,
            modelId: chatModel.id,
            modelName: chatModel.display_name,
            providerModelId: chatModel.provider_model_id,
          },
        });
        const traceRecorder = createMessageTraceRecorder({
          mode: traceMode ?? 'production',
          projectId: project.id,
          sessionId: thread.id,
          runId,
          assistantMessageId: assistantStreaming.id,
        });

        return executeCopilotTurnPipeline(deps, {
          project,
          thread,
          setup,
          runId,
          userMessage: priorUserMessage,
          assistantStreaming,
          traceRecorder,
          content: priorUserMessage.content,
          emit,
          signal,
        });
      });
    },
  };
}

// Зависимости пайплайна хода (подмножество CopilotServiceDependencies) — sendTurn и regenerateTurn
// собирают его один раз в замыкании и прокидывают в общие prepareCopilotTurn/executeCopilotTurnPipeline.
type CopilotTurnDeps = {
  readonly repositories: Repositories;
  readonly storyCodex: StoryCodexService;
  readonly adapterRegistry: ProviderAdapterRegistry;
  readonly storyScenes: StoryScenesService;
  readonly storyLibrary: StoryAttributeLibraryService;
  readonly projects: ProjectsService;
  readonly storyCanonSemanticRetriever?: StoryCanonSemanticRetriever;
  readonly journal?: StoryRuntimeJournal;
  readonly traceMode?: ChatMessageTraceMode;
};

// Результат подготовки хода: скоуп/режим + разрешённая модель чата (fallback-вызов + сама выборка).
type CopilotTurnSetup = {
  readonly isLibraryScope: boolean;
  // Контекст-осознанность: замороженный при старте треда scope (экран/открытая карточка/сцена) и
  // вычисленный из него набор разрешённых операций (гейтинг диспетчера + авто-таргет).
  readonly threadScope: CopilotThreadScope | null;
  readonly allowedOperations: readonly CopilotOperationKind[];
  readonly copilotTrustMode: boolean;
  readonly fallbackCall: StoryStageCall;
  readonly modelSelection: NonNullable<Awaited<ReturnType<typeof resolveRuntimeChatModel>>>;
};

// Всё, что пайплайну нужно поверх deps: проект/тред, подготовка, runId, уже созданные сообщения хода
// (новые в sendTurn, переиспользованные в regenerateTurn), рекордер трассы, текст и signal отмены.
type CopilotTurnExecution = {
  readonly project: Awaited<ReturnType<typeof requireStoryProjectRow>>;
  readonly thread: SessionRow;
  readonly setup: CopilotTurnSetup;
  readonly runId: string;
  readonly userMessage: MessageRow;
  readonly assistantStreaming: MessageRow;
  readonly traceRecorder: ReturnType<typeof createMessageTraceRecorder>;
  readonly content: string;
  readonly emit: CopilotEventEmitter;
  readonly signal: AbortSignal;
};

// Подготовка хода — общая часть sendTurn/regenerateTurn: библиотечный скоуп, доверенный режим и
// разрешение модели чата (с fallback-вызовом). Fail-loud, если модель не выбрана.
async function prepareCopilotTurn(
  deps: CopilotTurnDeps,
  project: Awaited<ReturnType<typeof requireStoryProjectRow>>,
  thread: SessionRow,
): Promise<CopilotTurnSetup> {
  const isLibraryScope = isCopilotLibraryProjectSettings(project.settings_json);
  const copilotTrustMode = readCopilotTrustMode(project.settings_json);
  const threadScope = parseCopilotThreadSettings(thread).scope ?? null;
  // Library-проект жёстко ограничен единственной операцией независимо от surface треда (совместимость
  // со сносом пикера проектов); иначе — набор операций из контекста экрана, на котором создан тред.
  const allowedOperations: readonly CopilotOperationKind[] = isLibraryScope
    ? ['attribute-template.create']
    : resolveAllowedCopilotOperations(threadScope);

  const modelSelection = await resolveRuntimeChatModel({
    repositories: deps.repositories,
    project,
    session: thread,
  });

  if (modelSelection === null) {
    throw new RangeError('Для проекта не выбрана модель чата.');
  }

  const { provider, chatModel } = modelSelection;
  const fallbackCall: StoryStageCall = {
    adapter: deps.adapterRegistry.get(provider.kind),
    providerId: provider.id,
    model: chatModel.provider_model_id,
    settings: decodeJson<JsonValue>(provider.settings_json),
  };

  return { isLibraryScope, threadScope, allowedOperations, copilotTrustMode, fallbackCall, modelSelection };
}

// Фокус диспетчера из контекста треда: имя открытой сущности / название открытой сцены для промпта
// (сам авто-таргет id enforced ниже независимо от промпта).
function resolveCopilotDispatcherFocus(
  scope: CopilotThreadScope | null,
  snapshot: CopilotProjectSnapshot,
): CopilotDispatcherFocus | undefined {
  if (scope?.surface === 'entity' && scope.entityId !== undefined) {
    const entity = resolveCopilotEntityRef(snapshot.entityDirectory, scope.entityId);
    const focus: CopilotDispatcherFocus = {
      ...(entity?.label === undefined ? {} : { entityLabel: entity.label }),
      ...(scope.entityKindId === undefined ? {} : { entityKindId: scope.entityKindId }),
    };

    return focus.entityLabel === undefined && focus.entityKindId === undefined ? undefined : focus;
  }

  if (scope?.surface === 'scene' && scope.sceneId !== undefined) {
    const scene = resolveCopilotSceneRef(snapshot.sceneDirectory, scope.sceneId);

    return scene?.title === undefined ? undefined : { sceneTitle: scene.title };
  }

  return undefined;
}

// Reply-подсказка, когда автор просит операцию вне набора текущего экрана (resolveAllowedCopilotOperations).
function buildCopilotOutOfScopeReply(
  operation: CopilotOperationKind,
  scope: CopilotThreadScope | null,
): string {
  const surfaceLabel = COPILOT_SURFACE_LABELS[scope?.surface ?? 'project'];

  return `Операцию «${operation}» на этом экране (${surfaceLabel}) запустить нельзя — здесь доступны другие инструменты. Откройте нужный экран проекта и начните тред соавтора там (создание сущностей — в вики мира, параметры истории — на экране параметров, подготовка сцены — на её экране).`;
}

// Ядро хода соавтора (recall → диспетчер → операция → предложения → трасса), общее для sendTurn и
// regenerateTurn. Различие вызывающих — только в подготовке сообщений (новые vs переиспользованные):
// здесь `params.userMessage`/`params.assistantStreaming` уже созданы. signal протянут в диспетчер и
// ctx операции: cancelTurn обрывает LLM-вызов, и ход завершается нейтральной остановкой
// (isStoryTurnAbort), а не ошибкой.
async function executeCopilotTurnPipeline(
  deps: CopilotTurnDeps,
  params: CopilotTurnExecution,
): Promise<IpcResponse<'copilot:sendTurn'>> {
  const { repositories, adapterRegistry, storyCodex, storyScenes, storyLibrary, projects, journal } =
    deps;
  const { project, thread, setup, runId, userMessage, assistantStreaming, traceRecorder, content, emit, signal } =
    params;
  const { isLibraryScope, threadScope, allowedOperations, copilotTrustMode, fallbackCall } = setup;
  const { provider, chatModel } = setup.modelSelection;
  const assistantMessageId = assistantStreaming.id;

  emit({
    type: 'started',
    runId,
    projectId: project.id,
    sessionId: thread.id,
    userMessage: mapMessage(userMessage),
    assistantMessage: mapMessage(assistantStreaming),
  });

  try {
    emit({
      type: 'progress',
      runId,
      projectId: project.id,
      sessionId: thread.id,
      assistantMessageId,
      step: 'recall',
      label: 'Собираю контекст проекта',
    });

    // Library-режим: НЕ строим проектный снапшот/recall (директория сущностей, чек-лист,
    // канон — всё это принадлежит проекту, у скрытого контейнера ничего этого нет и быть не
    // может), только пустая типовая заглушка снапшота для ctx операции ниже (см. её комментарий) —
    // attribute-template.create физически её не читает, остальные операции здесь недостижимы
    // (защита в раннере ниже деградирует любую другую операцию в reply ДО их запуска).
    const snapshot = isLibraryScope
      ? EMPTY_COPILOT_PROJECT_SNAPSHOT
      : await buildCopilotProjectSnapshot({ repositories, project });
    const recall = isLibraryScope
      ? createNoopCopilotRecall()
      : createCopilotRecall({
          repositories,
          project,
          session: thread,
          ...(deps.storyCanonSemanticRetriever === undefined
            ? {}
            : { semanticRetriever: deps.storyCanonSemanticRetriever }),
        });
    const recallResult = isLibraryScope ? undefined : await recall(content);

    const threadHistory = await buildCopilotThreadHistory(repositories, thread.id, userMessage.id);

    const dispatcherRow = await repositories.projectAiChatSettings.getSettings({
      projectId: project.id,
      chatKey: STORY_COPILOT_DISPATCHER_CHAT_KEY,
    });
    const dispatcherCall = await resolveStoryStageCall({
      repositories,
      adapterRegistry,
      ...(journal === undefined ? {} : { journal }),
      stageRow: dispatcherRow,
      fallback: fallbackCall,
    });

    emit({
      type: 'progress',
      runId,
      projectId: project.id,
      sessionId: thread.id,
      assistantMessageId,
      step: 'dispatcher',
      label: 'Выбираю действие',
    });

    const dispatcherTraces: StoryStageTrace[] = [];
    let decision: CopilotDispatcherDecision | null = null;
    let dispatcherError: string | undefined;

    try {
      const dispatcherSnapshotBlock = isLibraryScope
        ? formatCopilotLibrarySnapshotBlock(await buildCopilotLibrarySnapshot(repositories))
        : formatCopilotProjectSnapshot(snapshot);

      // Контекст-осознанность: library — свой промпт; surface=project/легаси — полный дефолтный промпт
      // (без регресса старого поведения); прочие экраны — динамический промпт только с разрешёнными для
      // экрана операциями + фокус на открытой сущности/сцене.
      const dispatcherSystemPrompt = isLibraryScope
        ? COPILOT_LIBRARY_DISPATCHER_SYSTEM_PROMPT
        : threadScope === null || threadScope.surface === 'project'
          ? undefined
          : buildCopilotDispatcherSystemPrompt(
              allowedOperations,
              resolveCopilotDispatcherFocus(threadScope, snapshot),
            );

      decision = await runCopilotDispatcher({
        call: dispatcherCall,
        messages: buildCopilotDispatcherMessages({
          ...(dispatcherSystemPrompt === undefined ? {} : { systemPrompt: dispatcherSystemPrompt }),
          snapshotBlock: dispatcherSnapshotBlock,
          ...(recallResult === undefined ? {} : { recall: recallResult }),
          threadHistory,
          userMessage: content,
        }),
        captureTrace: (trace) => dispatcherTraces.push(trace),
        signal,
      });

      // Защита в раннере (снос пикера — library-режим): диспетчер библиотеки может всё равно
      // галлюцинировать сюжетную операцию (обучающая инерция — copilotOperationKindSchema
      // допускает все 11 значений независимо от того, какой промпт получил диспетчер). Единственная
      // разрешённая в library-режиме операция — attribute-template.create; любая другая ЗДЕСЬ,
      // ДО запуска исполнителя, деградирует в вежливый reply (не ошибка хода).
      // Защита в раннере: диспетчер (особенно локальная модель) может по инерции выбрать операцию вне
      // разрешённого для экрана набора — деградируем её в вежливый reply ДО запуска исполнителя.
      if (decision.action === 'operation' && !allowedOperations.includes(decision.operation)) {
        decision = {
          action: 'reply',
          text: isLibraryScope
            ? 'В библиотеке доступно только создание шаблонов атрибутов — сюжетные операции недоступны здесь. Откройте соавтора внутри нужного проекта истории.'
            : buildCopilotOutOfScopeReply(decision.operation, threadScope),
        };
      }
    } catch (error) {
      if (!(error instanceof CopilotDispatcherError)) {
        throw error;
      }

      dispatcherError = error.message;
      decision = {
        action: 'reply',
        // Fallback-подсказка тоже скоупится: в библиотеке примеры про проект только путают.
        text: isLibraryScope
          ? 'Я не смог разобрать запрос. Сформулируйте, пожалуйста, что сделать с библиотекой — например: «создай шаблон атрибута для боевого стиля».'
          : 'Я не смог разобрать запрос. Сформулируйте, пожалуйста, что сделать с проектом — например: «создай персонажа-антагониста» или «заполни пропуски в карточках».',
      };
    }

    let proposalIds: string[] = [];
    let operationInfo:
      | {
          readonly kind: CopilotOperationKind;
          readonly traces: readonly StoryStageTrace[];
          readonly proposalId?: string;
          readonly error?: string;
        }
      | undefined;
    let assistantText: string;

    if (decision.action === 'operation') {
      const executorRow = await repositories.projectAiChatSettings.getSettings({
        projectId: project.id,
        chatKey: STORY_COPILOT_EXECUTOR_CHAT_KEY,
      });
      const executorCall = await resolveStoryStageCall({
        repositories,
        adapterRegistry,
        ...(journal === undefined ? {} : { journal }),
        stageRow: executorRow,
        fallback: fallbackCall,
      });

      emit({
        type: 'progress',
        runId,
        projectId: project.id,
        sessionId: thread.id,
        assistantMessageId,
        step: 'operation',
        label: `Операция ${decision.operation}`,
      });

      const operationTraces: StoryStageTrace[] = [];
      // Авто-таргет открытой карточки/сцены: если диспетчер не назвал цель явно, подставляем id из
      // контекста треда (entity→targetEntityId, scene→targetEntityId как id сцены; entityKindId→kindId).
      const scopeAutoTargetId =
        threadScope?.surface === 'entity'
          ? threadScope.entityId
          : threadScope?.surface === 'scene'
            ? threadScope.sceneId
            : undefined;
      const resolvedTargetEntityId = decision.targetEntityId ?? scopeAutoTargetId;
      const resolvedKindId =
        decision.kindId ?? (threadScope?.surface === 'entity' ? threadScope.entityKindId : undefined);
      const ctx: CopilotOperationContext = {
        call: executorCall,
        repositories,
        project,
        snapshot,
        recall,
        instruction: decision.instruction,
        // Сообщение автора как есть (draft.extract распознаёт по нему запрошенные виды, а не по
        // перефразу диспетчера в instruction — см. CopilotOperationContext.userMessage).
        userMessage: content,
        ...(resolvedTargetEntityId === undefined ? {} : { targetEntityId: resolvedTargetEntityId }),
        ...(resolvedKindId === undefined ? {} : { kindId: resolvedKindId }),
        captureTrace: (trace) => operationTraces.push(trace),
        emitProgress: (label) =>
          emit({
            type: 'progress',
            runId,
            projectId: project.id,
            sessionId: thread.id,
            assistantMessageId,
            step: 'operation',
            label,
          }),
        // Отмена: операции-исполнители (draft.extract/beliefs.extract и др.) прокидывают signal в
        // completeCopilotStageJson → adapter.completeChat, поэтому «Стоп» рвёт и LLM-вызов операции.
        signal,
      };

      try {
        const result = await runCopilotOperation(decision.operation, ctx);

        if (isCopilotOperationReplyResult(result)) {
          // Операция-ОТВЕТ (A, draft.preview): исполнитель прогнал LLM-стадию, но предложений не
          // порождает — только текст автору. Не создаём proposal, не трогаем trust-apply.
          assistantText = result.reply;
          operationInfo = { kind: decision.operation, traces: operationTraces };
        } else {
          const proposal = await repositories.copilotProposals.create({
            projectId: project.id,
            threadSessionId: thread.id,
            messageId: assistantStreaming.id,
            kind: result.kind,
            payload: result.payload,
            provenance: { source: 'copilot-thread', operation: decision.operation },
          });

          // Ф7a: мульти-proposal операции (draft.extract, beliefs.extract) несут дополнительные
          // предложения помимо главного — каждое создаётся тем же провенансом, ПОСЛЕДОВАТЕЛЬНО
          // (не Promise.all — порядок id должен совпадать с порядком, в котором операция вернула
          // сущности/убеждения, это упрощает ручную проверку в трассе хода).
          const extraProposalIds: string[] = [];
          const createdProposals: CopilotProposalRow[] = [proposal];

          for (const extra of result.extraProposals ?? []) {
            const extraProposal = await repositories.copilotProposals.create({
              projectId: project.id,
              threadSessionId: thread.id,
              messageId: assistantStreaming.id,
              kind: extra.kind,
              payload: extra.payload,
              provenance: { source: 'copilot-thread', operation: decision.operation },
            });

            extraProposalIds.push(extraProposal.id);
            createdProposals.push(extraProposal);
          }

          proposalIds = [proposal.id, ...extraProposalIds];
          assistantText = result.summaryText;
          operationInfo = { kind: decision.operation, traces: operationTraces, proposalId: proposal.id };

          // Ф8: доверенный режим — КАЖДОЕ созданное предложение хода (главное + extras) сразу
          // прогоняется через тот же аппликатор, что и ручной copilot:applyProposal,
          // ПОСЛЕДОВАТЕЛЬНО (тот же порядок, что и их создание выше — не Promise.all). Провал
          // применения одного предложения НЕ прерывает цикл и НЕ роняет ход — оно остаётся pending
          // с error, автор увидит карточку.
          if (copilotTrustMode) {
            let allApplied = true;

            for (const createdProposal of createdProposals) {
              const applied = await tryAutoApplyProposal({
                repositories,
                storyCodex,
                storyScenes,
                storyLibrary,
                projects,
                row: createdProposal,
              });
              allApplied &&= applied;
            }

            assistantText += allApplied
              ? ' Применено автоматически (доверенный режим).'
              : ' Часть предложений не применилась — посмотрите карточки.';
          }
        }
      } catch (error) {
        if (!(error instanceof CopilotOperationError)) {
          throw error;
        }

        assistantText = `Операция не выполнена: ${error.message}`;
        operationInfo = { kind: decision.operation, traces: operationTraces, error: error.message };
      }
    } else {
      assistantText = decision.text;
    }

    const final = await repositories.messages.updateMessage({
      id: assistantStreaming.id,
      content: assistantText,
      status: 'complete',
      metadata: {
        runId,
        providerId: provider.id,
        providerKind: provider.kind,
        modelId: chatModel.id,
        modelName: chatModel.display_name,
        providerModelId: chatModel.provider_model_id,
        ...(proposalIds.length > 0 ? { proposalIds } : {}),
      },
    });

    recordCopilotTraceGraph(traceRecorder, {
      userMessage: content,
      // Library-режим не зовёт recall вовсе (canon/memory принадлежат проекту, у контейнера их
      // нет) — поле опционально в recordCopilotTraceGraph, отсутствие честнее фиктивных нулей.
      ...(recallResult === undefined
        ? {}
        : {
            recall: {
              query: content,
              canonFound: recallResult.canonContext !== null,
              memoryCount: recallResult.memories.length,
            },
          }),
      dispatcherTraces,
      decision,
      ...(dispatcherError === undefined ? {} : { dispatcherError }),
      ...(operationInfo === undefined ? {} : { operation: operationInfo }),
    });
    await persistStoryTraceSafely(repositories, traceRecorder);

    emit({
      type: 'completed',
      runId,
      projectId: project.id,
      sessionId: thread.id,
      assistantMessage: mapMessage(final),
      proposalIds,
    });

    return {
      runId,
      userMessage: mapMessage(userMessage),
      assistantMessage: mapMessage(final),
      proposalIds,
    };
  } catch (error) {
    // Остановка хода (кнопка «Стоп» → cancelTurn оборвал signal): это НЕ ошибка. Предложения
    // ещё не создавались (abort рвёт LLM-вызов диспетчера/операции ДО их записи) — помечаем
    // сообщение завершённым нейтральным текстом и отдаём completed без предложений, чтобы UI не
    // показывал красную ошибку и спурьёзное «не удалось отправить».
    if (isStoryTurnAbort(signal, error)) {
      // Персистим нейтральную остановку. Если тред удалили ПРЯМО во время хода (deleteThread сперва
      // обрывает ход, затем сносит сессию — сообщение уходит каскадом ON DELETE CASCADE), запись в
      // уже несуществующую строку кинет — толерируем и отдаём in-memory строку, не роняя ход промисом
      // (тред всё равно удалён, ронять IPC-вызов нечестной ошибкой незачем).
      let stopped = assistantStreaming;

      try {
        stopped = await repositories.messages.updateMessage({
          id: assistantMessageId,
          content: 'Ход остановлен.',
          status: 'complete',
          metadata: { runId, stopped: true },
        });
      } catch {
        // Сообщение снесено вместе с тредом — оставляем in-memory assistantStreaming для emit/return.
      }

      emit({
        type: 'completed',
        runId,
        projectId: project.id,
        sessionId: thread.id,
        assistantMessage: mapMessage(stopped),
        proposalIds: [],
      });

      return {
        runId,
        userMessage: mapMessage(userMessage),
        assistantMessage: mapMessage(stopped),
        proposalIds: [],
      };
    }

    const message = error instanceof Error ? error.message : String(error);

    await repositories.messages.updateMessage({
      id: assistantMessageId,
      content: '',
      status: 'error',
      metadata: { runId, error: { message } },
    });

    emit({
      type: 'failed',
      runId,
      projectId: project.id,
      sessionId: thread.id,
      assistantMessageId,
      // Форма без явной аннотации UserFacingError (readonly fieldErrors) — copilotStreamEventSchema
      // (Zod output, mutable fieldErrors) требует структурно совместимый, но не readonly массив.
      error: { code: 'unavailable', message: 'Ход соавтора не удался.' },
    });

    throw error;
  }
}

// Library-режим sendTurn: ctx операции (CopilotOperationContext) требует project/snapshot/recall
// как обязательные поля типа (общий контракт для ВСЕХ 10 операций), но attribute-template.create —
// единственная операция, достижимая в library-режиме (защита в раннере выше деградирует остальные
// в reply ДО запуска исполнителя) — она физически не читает ни snapshot, ни recall (см.
// copilot-operations/attribute-template-create.ts: только ctx.repositories/instruction/call).
// Поэтому здесь достаточно валидной, но пустой заглушки — не второго боевого пути построения
// снапшота.
const EMPTY_COPILOT_PROJECT_SNAPSHOT: CopilotProjectSnapshot = {
  storySettingsBlock: '',
  draft: { present: false, charCount: 0, excerpt: '' },
  entityDirectory: [],
  entityDirectoryTruncated: false,
  sceneDirectory: [],
  checklist: [],
  threadDigest: [],
};

function createNoopCopilotRecall(): CopilotRecall {
  const empty: CopilotRecallResult = { canonContext: null, memories: [] };

  return async () => empty;
}

// Скрытый служебный проект-контейнер соавтора библиотеки (снос пикера проектов на /library*, см.
// @shared/story-copilot.ts COPILOT_LIBRARY_SYSTEM_ROLE): find-first по существующим проектам
// (includeArchived — контейнер логически никогда не архивируется, но ищем максимально широко, чтобы
// не завести дубль, если кто-то когда-нибудь его архивирует), иначе создаём один раз через
// РЕПОЗИТОРНЫЙ createProject напрямую (НЕ через projects-сервисный createStory — тот сеет поля
// профиля/группы/дефолтные настройки истории, которые контейнеру не нужны никогда: он не открывается
// как обычный Story-проект, у него нет кодекса/сцен/черновика). providerId/chatModelId намеренно НЕ
// задаются — resolveRuntimeChatModel сам падает на app-wide дефолт модели чата (тот же путь, что и
// project-less ассистент библиотеки атрибутов), когда у проекта провайдер/модель не выбраны.
// Идемпотентность: повторный вызов (например, повторное открытие панели) находит уже созданную
// строку по маркеру — гонка на самое первое открытие теоретически возможна (два параллельных вызова
// оба не находят контейнер и оба создают), но безвредна для одного локального пользователя и не
// стоит транзакционной сложности ради этого случая.
async function ensureCopilotLibraryScopeProjectId(repositories: Repositories): Promise<string> {
  const existing = await findCopilotLibraryScopeProject(repositories);

  if (existing !== null) {
    return existing.id;
  }

  const created = await repositories.projects.createProject({
    title: 'Библиотека (служебный тред соавтора)',
    type: 'interactive-story',
    language: 'ru',
    nsfw: false,
    tags: [],
    settings: { systemRole: COPILOT_LIBRARY_SYSTEM_ROLE },
  });

  return created.id;
}

async function findCopilotLibraryScopeProject(
  repositories: Repositories,
): Promise<{ readonly id: string } | null> {
  const rows = await repositories.projects.listProjects({ includeArchived: true });

  return (
    rows.find((row) => isCopilotLibraryProjectSettings(decodeJson<unknown>(row.settings_json))) ??
    null
  );
}

// Диспетчер решает ЧТО делать (operation kind), эта функция — единственная точка ветвления НА
// конкретную LLM-операцию-исполнитель. audit.fill переиспользует ту же схему результата
// (kind: 'entity.patch'), что и entity.patch — см. copilot-operations/audit-fill.ts. Ф7a добавляет
// draft.patch/draft.extract/beliefs.extract — последние две мульти-proposal (result.extraProposals).
async function runCopilotOperation(
  operation: CopilotOperationKind,
  ctx: CopilotOperationContext,
): Promise<CopilotOperationResult> {
  if (operation === 'entity.patch') {
    return runEntityPatchOperation(ctx);
  }

  if (operation === 'entity.create') {
    return runEntityCreateOperation(ctx);
  }

  if (operation === 'entity.fields-preview') {
    return runEntityFieldsPreviewOperation(ctx);
  }

  if (operation === 'entity.fill-from-draft') {
    return runEntityFillFromDraftOperation(ctx);
  }

  if (operation === 'entity.fill-agent-from-draft') {
    return runEntityFillAgentFromDraftOperation(ctx);
  }

  if (operation === 'entity.fill-agent') {
    return runEntityFillAgentOperation(ctx);
  }

  if (operation === 'audit.fill') {
    return runAuditFillOperation(ctx);
  }

  if (operation === 'scene.propose') {
    return runSceneProposeOperation(ctx);
  }

  if (operation === 'draft.patch') {
    return runDraftPatchOperation(ctx);
  }

  if (operation === 'draft.extract') {
    return runDraftExtractOperation(ctx);
  }

  if (operation === 'draft.preview') {
    return runDraftPreviewOperation(ctx);
  }

  if (operation === 'beliefs.extract') {
    return runBeliefsExtractOperation(ctx);
  }

  if (operation === 'relations.extract') {
    return runRelationsExtractOperation(ctx);
  }

  if (operation === 'relations.suggest') {
    return runRelationsSuggestOperation(ctx);
  }

  if (operation === 'perspectives.suggest') {
    return runPerspectivesSuggestOperation(ctx);
  }

  if (operation === 'parameters.patch') {
    return runParametersPatchOperation(ctx);
  }

  if (operation === 'scene.patch') {
    return runScenePatchOperation(ctx);
  }

  if (operation === 'profile-field.create') {
    return runProfileFieldCreateOperation(ctx);
  }

  return runAttributeTemplateCreateOperation(ctx);
}

// История треда для промпта диспетчера/сводки закрытия: последние сообщения треда в
// ХРОНОЛОГИЧЕСКОМ порядке (listRecentMessages уже возвращает asc — см. messages-repository),
// отфильтрованные до завершённых user/assistant реплик (без только что созданного сообщения
// автора — оно передаётся отдельным полем userMessage) и обрезанные капами диспетчера.
async function buildCopilotThreadHistory(
  repositories: Repositories,
  threadId: string,
  excludeMessageId?: string,
): Promise<{ role: 'user' | 'assistant'; content: string }[]> {
  const recent = await repositories.messages.listRecentMessages(threadId, 30);
  const filtered = recent.filter(
    (message) =>
      (message.role === 'user' || message.role === 'assistant') &&
      message.status === 'complete' &&
      message.id !== excludeMessageId,
  );

  return filtered.slice(-COPILOT_THREAD_HISTORY_LIMIT).map((message) => ({
    role: message.role as 'user' | 'assistant',
    content: truncateForPrompt(message.content, COPILOT_THREAD_MESSAGE_CHAR_LIMIT),
  }));
}

function truncateForPrompt(value: string, maxLength: number): string {
  return value.length > maxLength ? `${value.slice(0, maxLength)}…` : value;
}

// LLM-сводка закрытия треда: best-effort, НИКОГДА не роняет closeThread (сеть/модель могут быть
// недоступны — деградация на детерминированный протокол уже покрывает суть изменений). Заметку в
// общую память проекта НЕ пишем: сводка треда утекла бы в НПС-промпты хода (см. FM1 в памяти
// агента) — дайджест новых тредов читает closedSummary сессий напрямую (buildCopilotThreadDigest).
async function tryBuildCopilotClosedThreadLlmSummary(input: {
  readonly repositories: Repositories;
  readonly adapterRegistry: ProviderAdapterRegistry;
  readonly journal?: StoryRuntimeJournal;
  readonly project: Awaited<ReturnType<typeof requireStoryProjectRow>>;
  readonly thread: SessionRow;
  readonly deterministicSummary: string;
}): Promise<string | null> {
  const { repositories, adapterRegistry, journal, project, thread, deterministicSummary } = input;

  try {
    const threadHistory = await buildCopilotThreadHistory(repositories, thread.id);

    if (threadHistory.length === 0) {
      return null;
    }

    const modelSelection = await resolveRuntimeChatModel({ repositories, project, session: thread });

    if (modelSelection === null) {
      return null;
    }

    const { provider, chatModel } = modelSelection;
    const fallbackCall: StoryStageCall = {
      adapter: adapterRegistry.get(provider.kind),
      providerId: provider.id,
      model: chatModel.provider_model_id,
      settings: decodeJson<JsonValue>(provider.settings_json),
    };
    const executorRow = await repositories.projectAiChatSettings.getSettings({
      projectId: project.id,
      chatKey: STORY_COPILOT_EXECUTOR_CHAT_KEY,
    });
    const executorCall = await resolveStoryStageCall({
      repositories,
      adapterRegistry,
      ...(journal === undefined ? {} : { journal }),
      stageRow: executorRow,
      fallback: fallbackCall,
    });

    const messages: ProviderChatMessage[] = [
      {
        role: 'system',
        content:
          'Ты сводишь закрытый тред соавтора интерактивной истории. Верни ТОЛЬКО текст сводки 2–4 предложения: что обсуждали, что решили, что применено. Без markdown и преамбул.',
      },
      {
        role: 'user',
        content: [
          ...threadHistory.map((message) => `${message.role === 'user' ? 'Автор' : 'Соавтор'}: ${message.content}`),
          '',
          `Применённые предложения: ${deterministicSummary}`,
        ].join('\n'),
      },
    ];

    const completion = await executorCall.adapter.completeChat({
      providerId: executorCall.providerId,
      model: executorCall.model,
      messages,
      settings: executorCall.settings,
      signal: new AbortController().signal,
    });
    const text = completion.content.trim();

    return text.length >= 20 && text.length <= 1000 ? text : null;
  } catch {
    // closeThread НИКОГДА не должен падать из-за LLM-сводки — детерминированный протокол уже
    // отражает суть изменений.
    return null;
  }
}

// Ф8: доверенный режим — применяет ОДНО только что созданное pending-предложение хода тем же
// путём, что и ручной canal copilot:applyProposal (applyPendingProposal + updateStatus), НЕ через
// сам публичный applyProposal метод — тот заново читает proposal по id из БД и требует
// project/thread-принадлежность, что здесь избыточно (row уже свежесозданная запись текущего
// хода). Провал применения НЕ пробрасывается наружу — proposal остаётся pending с error (та же
// механика статусов, что у applyProposal), sendTurn продолжает как обычно. Возвращает true при
// успехе, false при ошибке — вызывающий код sendTurn использует это для суффикса assistantText.
async function tryAutoApplyProposal(input: {
  readonly repositories: Repositories;
  readonly storyCodex: StoryCodexService;
  readonly storyScenes: StoryScenesService;
  readonly storyLibrary: StoryAttributeLibraryService;
  readonly projects: ProjectsService;
  readonly row: CopilotProposalRow;
}): Promise<boolean> {
  const { repositories, storyCodex, storyScenes, storyLibrary, projects, row } = input;

  try {
    // Доверенный авто-режим (интерактивной формы у автора нет) применяет attribute-template.create
    // СРАЗУ в БД — потому autoApply=true, в отличие от ручного «Принять» на экране библиотеки.
    const entityId = await applyPendingProposal(
      repositories,
      storyCodex,
      storyScenes,
      storyLibrary,
      projects,
      row,
      true,
    );

    await repositories.copilotProposals.updateStatus({
      id: row.id,
      status: 'accepted',
      appliedAt: new Date().toISOString(),
      error: null,
      provenance: { ...decodeJson<Record<string, JsonValue>>(row.provenance_json), appliedEntityId: entityId },
    });

    return true;
  } catch (error) {
    await repositories.copilotProposals.updateStatus({
      id: row.id,
      status: 'pending',
      error: error instanceof Error ? error.message : String(error),
    });

    return false;
  }
}

async function applyPendingProposal(
  repositories: Repositories,
  storyCodex: StoryCodexService,
  storyScenes: StoryScenesService,
  storyLibrary: StoryAttributeLibraryService,
  projects: ProjectsService,
  row: CopilotProposalRow,
  autoApply: boolean,
): Promise<string | null> {
  const payload = decodeJson<unknown>(row.payload_json);

  if (row.kind === 'entity.patch') {
    return applyEntityPatchProposal(repositories, storyCodex, row.project_id, payload);
  }

  if (row.kind === 'entity.create') {
    return applyEntityCreateProposal(repositories, storyCodex, row.project_id, payload);
  }

  if (row.kind === 'relation.create') {
    return applyRelationCreateProposal(repositories, storyCodex, row.project_id, payload);
  }

  if (row.kind === 'scene.propose') {
    return applySceneProposeProposal(repositories, storyScenes, row.project_id, payload);
  }

  if (row.kind === 'draft.patch') {
    return applyDraftPatchProposal(projects, row.project_id, payload);
  }

  if (row.kind === 'belief.author') {
    return applyBeliefAuthorProposal(storyCodex, row.project_id, payload);
  }

  if (row.kind === 'parameters.patch') {
    return applyParametersPatchProposal(repositories, projects, row.project_id, payload);
  }

  if (row.kind === 'scene.patch') {
    return applyScenePatchProposal(repositories, storyScenes, row.project_id, payload);
  }

  if (row.kind === 'profile-field.create') {
    return applyProfileFieldCreateProposal(storyCodex, row.project_id, payload);
  }

  if (row.kind === 'attribute-template.create') {
    return applyAttributeTemplateCreateProposal(storyLibrary, payload, autoApply);
  }

  throw new RangeError(`Неизвестный тип предложения: ${row.kind}.`);
}

async function applyEntityPatchProposal(
  repositories: Repositories,
  storyCodex: StoryCodexService,
  projectId: string,
  rawPayload: unknown,
): Promise<string> {
  const patch = copilotEntityPatchPayloadSchema.parse(rawPayload);
  const entities = await repositories.storyCodex.listEntities({
    projectId,
    includeArchived: true,
  });
  const current = entities.find((entity) => entity.id === patch.entityId);

  if (current === undefined) {
    throw new RangeError(`Сущность недоступна: ${patch.entityId}.`);
  }

  // Fail-loud ДО любых записей: агент-секция на не-персонаже — ошибка запроса, а не сбой
  // применения одной из двух частей патча. Проверяем раньше вызова updateEntity, чтобы «плохой»
  // patch.agent не провоцировал холостую запись карточки перед тем, как упасть.
  if (patch.agent !== undefined && current.kind_id !== 'character') {
    throw new RangeError('Агент-настройки применимы только к персонажам.');
  }

  // storyCodex:updateEntity ЗАМЕНЯЕТ attributes/attributeVisibility целиком (репозиторий не
  // мержит — jsonb(input.attributes) переписывает колонку), поэтому мерж с текущим состоянием
  // делаем здесь: ключи, отсутствующие в патче, должны остаться как есть.
  const currentAttributes = asStringRecord(decodeJson<JsonValue>(current.attributes_json));
  const currentVisibility = asVisibilityRecord(
    decodeJson<JsonValue>(current.attribute_visibility_json),
  );
  const mergedAttributes =
    patch.attributes === undefined
      ? undefined
      : { ...currentAttributes, ...patch.attributes };
  const mergedVisibility =
    patch.attributeVisibility === undefined
      ? undefined
      : { ...currentVisibility, ...patch.attributeVisibility };

  // Карточный патч (summary/attributes/visibility) пишем ТОЛЬКО когда есть что менять: storyCodex
  // .updateEntity требует хотя бы одно поле (refine «At least one story entity field must be
  // updated»), а agent-only патч (#7 entity.fill-agent-from-draft / #8 entity.fill-agent) карточных
  // полей не несёт — холостой вызов упал бы на валидации и рушил apply (агент так и не применялся).
  const hasCardPatch =
    patch.summary !== undefined || mergedAttributes !== undefined || mergedVisibility !== undefined;

  // Совсем пустой патч (ни карточки, ни агента) — ошибка запроса, а не молчаливый no-op apply.
  if (!hasCardPatch && patch.agent === undefined) {
    throw new RangeError('Пустой патч сущности: нечего применять.');
  }

  if (hasCardPatch) {
    await storyCodex.updateEntity({
      projectId,
      id: patch.entityId,
      ...(patch.summary === undefined ? {} : { summary: patch.summary }),
      ...(mergedAttributes === undefined ? {} : { attributes: mergedAttributes }),
      ...(mergedVisibility === undefined ? {} : { attributeVisibility: mergedVisibility }),
    });
  }

  // Ф5-B: секция agent патча применяется ПОСЛЕ карточки — правка карточки главнее. Если применение
  // агент-секции упадёт здесь (напр. запись в story_character_agents недоступна), карточка уже
  // записана (допустимое полусостояние: статус предложения останется pending с error, повторный
  // apply доприменит агент — мерж идемпотентен). Ошибка «не персонаж» уже отсеяна выше.
  if (patch.agent !== undefined) {
    await applyCopilotEntityPatchAgent(repositories, projectId, patch.entityId, patch.agent);
  }

  return patch.entityId;
}

// Секция `agent` патча — частичная (только заданные поля меняются). upsertConfig репозитория
// парсит ПОЛНУЮ storyCharacterAgentConfigSchema (все поля с .default(...), НЕ .partial()) — без
// явного мержа текущего состояния незаданные поля патча откатились бы на дефолты схемы и стёрли
// бы существующие goals/boundaries/voice/initiative. Поэтому читаем текущий конфиг персонажа
// (listByProject().find по entityId) и мержим ТОЛЬКО присланные ключи поверх него.
async function applyCopilotEntityPatchAgent(
  repositories: Repositories,
  projectId: string,
  entityId: string,
  agentPatch: CopilotEntityPatchAgentPayload,
): Promise<void> {
  const agents = await repositories.storyCharacterAgents.listByProject(projectId);
  const currentRow = agents.find((agent) => agent.entity_id === entityId);
  const currentConfig = readCurrentAgentConfig(currentRow);

  const config = storyCharacterAgentConfigSchema.parse({
    ...currentConfig,
    ...(agentPatch.enabled === undefined ? {} : { enabled: agentPatch.enabled }),
    ...(agentPatch.displayName === undefined ? {} : { displayName: agentPatch.displayName }),
    ...(agentPatch.initiative === undefined ? {} : { initiative: agentPatch.initiative }),
    ...(agentPatch.voice === undefined ? {} : { voice: agentPatch.voice }),
    ...(agentPatch.goals === undefined ? {} : { goals: agentPatch.goals }),
    ...(agentPatch.boundaries === undefined ? {} : { boundaries: agentPatch.boundaries }),
  });

  await repositories.storyCharacterAgents.upsertConfig({ projectId, entityId, config });
}

function readCurrentAgentConfig(row: StoryCharacterAgentListRow | undefined): Record<string, unknown> {
  if (row === undefined || row.id === null) {
    return storyCharacterAgentConfigSchema.parse({});
  }

  return {
    enabled: row.enabled,
    displayName: row.display_name,
    goals: parseStringArray(row.goals_json),
    boundaries: parseStringArray(row.boundaries_json),
    initiative: row.initiative,
    voice: row.voice,
  };
}

function parseStringArray(value: JsonValue): string[] {
  const decoded = decodeJson<unknown>(value);

  return Array.isArray(decoded) ? decoded.filter((entry): entry is string => typeof entry === 'string') : [];
}

async function applyEntityCreateProposal(
  repositories: Repositories,
  storyCodex: StoryCodexService,
  projectId: string,
  rawPayload: unknown,
): Promise<string> {
  const create = copilotEntityCreatePayloadSchema.parse(rawPayload);
  const relations = create.relations ?? [];

  if (relations.length > 0) {
    // Fail-loud ДО каких-либо записей: если хоть одна цель связи не существует/не активна,
    // предложение не применяется вообще (ни сущность, ни связи не создаются).
    const entities = await repositories.storyCodex.listEntities({ projectId, includeArchived: true });
    const activeIds = new Set(
      entities.filter((entity) => entity.status === 'active').map((entity) => entity.id),
    );
    const missing = relations.find((relation) => !activeIds.has(relation.targetEntityId));

    if (missing !== undefined) {
      throw new RangeError(`Целевая сущность связи недоступна: ${missing.targetEntityId}.`);
    }
  }

  const entity = await storyCodex.createEntity({
    projectId,
    kindId: create.kindId,
    label: create.label ?? create.name,
    summary: create.summary ?? '',
    // name всегда из верхнеуровневого поля — не даём attributes.name (если авторский слой его
    // всё же прислал) молча разойтись с обязательным create.name.
    attributes: { ...create.attributes, name: create.name },
    // Политика «всё извлечённое приватно»: карту заполняет операция (draft.extract/entity.create,
    // см. copilot-operations/extracted-attributes.ts), здесь только проброс поверх default_visibility.
    ...(create.attributeVisibility === undefined
      ? {}
      : { attributeVisibility: create.attributeVisibility }),
  });

  for (const relation of relations) {
    await storyCodex.createRelation({
      projectId,
      sourceEntityId: entity.id,
      targetEntityId: relation.targetEntityId,
      relationType: relation.relationType,
    });
  }

  return entity.id;
}

// relation.create (relations.extract, применяется ПОСЛЕ того, как обе сущности уже в кодексе):
// fail-loud ДО записи — если хоть одна сторона недоступна/неактивна, предложение не применяется
// вообще. Возвращает null: в отличие от entity.create/scene.propose это предложение не порождает
// собственную сущность — appliedEntityId предложению ставить нечего.
async function applyRelationCreateProposal(
  repositories: Repositories,
  storyCodex: StoryCodexService,
  projectId: string,
  rawPayload: unknown,
): Promise<string | null> {
  const relation = copilotRelationCreatePayloadSchema.parse(rawPayload);
  const entities = await repositories.storyCodex.listEntities({ projectId, includeArchived: true });
  const activeIds = new Set(
    entities.filter((entity) => entity.status === 'active').map((entity) => entity.id),
  );

  if (!activeIds.has(relation.sourceEntityId)) {
    throw new RangeError(`Сущность связи недоступна: ${relation.sourceEntityId}.`);
  }

  if (!activeIds.has(relation.targetEntityId)) {
    throw new RangeError(`Сущность связи недоступна: ${relation.targetEntityId}.`);
  }

  await storyCodex.createRelation({
    projectId,
    sourceEntityId: relation.sourceEntityId,
    targetEntityId: relation.targetEntityId,
    relationType: relation.relationType,
    // Подробность связи → attributes.summary (стадия деталей relations.extract). Именно её рантайм
    // подставляет в текст факта связи («A → тип → B — summary», см. buildStoryRelationFactsByEntityId).
    ...(relation.summary === undefined || relation.summary.length === 0
      ? {}
      : { attributes: { summary: relation.summary } }),
  });

  return null;
}

// scene.propose: черновик сцены → session-сцена в фазе draft (confirmed: false — автор
// доподготавливает и подтверждает как обычный черновик). Участники/локация валидируются ДО записи
// (как entity.create), чтобы не создать сцену со ссылкой на несуществующую/архивную сущность.
async function applySceneProposeProposal(
  repositories: Repositories,
  storyScenes: StoryScenesService,
  projectId: string,
  rawPayload: unknown,
): Promise<string> {
  const payload = copilotSceneProposePayloadSchema.parse(rawPayload);
  const entities = await repositories.storyCodex.listEntities({ projectId, includeArchived: true });
  const activeIds = new Set(entities.filter((entity) => entity.status === 'active').map((entity) => entity.id));

  for (const participantEntityId of payload.participantEntityIds) {
    if (!activeIds.has(participantEntityId)) {
      throw new RangeError(`Участник сцены недоступен: ${participantEntityId}.`);
    }
  }

  if (payload.locationEntityId !== undefined && !activeIds.has(payload.locationEntityId)) {
    throw new RangeError(`Участник сцены недоступен: ${payload.locationEntityId}.`);
  }

  const preparation = storySceneDraftPreparationInputSchema.parse({
    location: payload.location ?? '',
    locationEntityId: payload.locationEntityId ?? null,
    participants: payload.participantEntityIds,
    openingSituation: payload.openingSituation,
    playerRoleMode: 'director',
  });

  const session = await storyScenes.create({
    projectId,
    title: payload.title,
    preparation,
  });

  return session.id;
}

// Ф7a: draft.patch сохраняет revisedMarkdown ТЕМ ЖЕ сервисным методом, что канал
// projects:updateStoryDraft (см. projects-service.ts updateStoryDraft) — не сырой репозиторий,
// чтобы не дублировать логику setupPhase/settingsVersion. Возвращает projectId как id применённого
// объекта (черновик не имеет собственной сущности — применённый объект и есть сам проект).
async function applyDraftPatchProposal(
  projects: ProjectsService,
  projectId: string,
  rawPayload: unknown,
): Promise<string> {
  const patch = copilotDraftPatchPayloadSchema.parse(rawPayload);

  const updated = await projects.updateStoryDraft({
    projectId,
    draftMarkdown: patch.revisedMarkdown,
  });

  return updated.id;
}

// Ф7a: belief.author применяется ТЕМ ЖЕ сервисным методом, что канал
// storyCodex:authorCharacterBelief (не приватная логика story-codex-service.ts напрямую — она
// инкапсулирует stateKey-дедуп с GM-раскрытием и провенанс сессии авторства, дублировать не нужно).
// Метод сам валидирует holder/target как active (requireActiveEntities) ДО записи. Возвращает
// holderEntityId — сущность-носитель убеждения (ни одна новая сущность не создаётся).
async function applyBeliefAuthorProposal(
  storyCodex: StoryCodexService,
  projectId: string,
  rawPayload: unknown,
): Promise<string> {
  const belief = copilotBeliefAuthorPayloadSchema.parse(rawPayload);

  await storyCodex.authorCharacterBelief({
    projectId,
    holderEntityId: belief.holderEntityId,
    targetEntityId: belief.targetEntityId,
    aboutAttribute: belief.aboutAttribute ?? null,
    summary: belief.belief,
    // confidence не указан у кандидата → канал сам дефолтит к 0.6 (authorCharacterBeliefInputSchema).
    ...(belief.confidence === undefined ? {} : { confidence: belief.confidence }),
  });

  return belief.holderEntityId;
}

// Ф7b: parameters.patch применяется ТЕМ ЖЕ сервисным методом, что канал
// projects:updateStoryParameters — но тот канал ЗАМЕНЯЕТ parameters ЦЕЛИКОМ (полная перезапись
// story.parameters, не мерж), поэтому мерж патча с ТЕКУЩИМИ параметрами проекта делаем здесь, ДО
// вызова сервисного метода: скалярные поля — замена, genres/toneTags — замена массивом целиком
// (та же семантика патча, что у клиентского снесённого applyStoryParametersPatch).
async function applyParametersPatchProposal(
  repositories: Repositories,
  projects: ProjectsService,
  projectId: string,
  rawPayload: unknown,
): Promise<string> {
  const parsed = copilotParametersPatchPayloadSchema.parse(rawPayload);
  const project = await repositories.projects.getProject(projectId);

  if (project === null) {
    throw new RangeError('Проект недоступен.');
  }

  const currentParameters = readCurrentStoryParameters(project.settings_json);
  const patch = parsed.patch;
  const mergedParameters = normalizeStoryParameters({
    ...currentParameters,
    ...patch,
    ...(patch.genres === undefined ? {} : { genres: [...patch.genres] }),
    ...(patch.toneTags === undefined ? {} : { toneTags: [...patch.toneTags] }),
  });

  const updated = await projects.updateStoryParameters({
    projectId,
    parameters: mergedParameters,
  });

  return updated.id;
}

// Ф7c: scene.patch применяется каналом storyScenes:updatePreparation, но тот канал ЗАМЕНЯЕТ
// sceneSetup ЦЕЛИКОМ (полная перезапись, не мерж — см. story-scenes-service.ts updatePreparation),
// поэтому здесь читается ТЕКУЩАЯ подготовка сцены НА МОМЕНТ apply (могла измениться с момента, когда
// операция сформировала payload) и мержится с частичным патчем ДО вызова сервисного метода: скалярные
// поля — замена, actors — мерж ПО entityId (патч-актёр обновляет существующего или добавляется,
// поля актёра внутри — только заданные, массивы goals/conditions — замена целиком, как и у самого
// патча). participants/locationEntityId/actors[].entityId валидируются как активные сущности ДО
// записи — validatePreparationReferences сервиса это НЕ делает (проверяет только files/memoryItems),
// поэтому битая ссылка иначе тихо долетела бы до сцены (см. applySceneProposeProposal — тот же паттерн
// валидации для scene.propose).
async function applyScenePatchProposal(
  repositories: Repositories,
  storyScenes: StoryScenesService,
  projectId: string,
  rawPayload: unknown,
): Promise<string> {
  const patch = copilotScenePatchPayloadSchema.parse(rawPayload);
  const session = await repositories.sessions.getSession(patch.sceneSessionId);

  if (session === null || session.project_id !== projectId) {
    throw new RangeError(`Сцена недоступна: ${patch.sceneSessionId}.`);
  }

  const settings = decodeJson<unknown>(session.settings_json);
  const storySettings = isRecord(settings) && isRecord(settings.story) ? settings.story : {};
  const currentPreparation = storyScenePreparationSchema.parse(storySettings.sceneSetup ?? {});

  const participantEntityIds = patch.participantEntityIds ?? currentPreparation.participants;
  const locationEntityId =
    patch.locationEntityId === undefined ? currentPreparation.locationEntityId : patch.locationEntityId;
  const mergedActors = mergeScenePatchActors(currentPreparation.actors, patch.actors);

  await requireActiveScenePatchEntities(repositories, projectId, {
    participantEntityIds,
    locationEntityId,
    actorEntityIds: mergedActors.map((actor) => actor.entityId),
  });

  const preparation = storySceneDraftPreparationInputSchema.parse({
    ...currentPreparation,
    ...(patch.location === undefined ? {} : { location: patch.location }),
    locationEntityId,
    participants: participantEntityIds,
    ...(patch.openingSituation === undefined ? {} : { openingSituation: patch.openingSituation }),
    ...(patch.possibleDevelopments === undefined
      ? {}
      : { possibleDevelopments: patch.possibleDevelopments }),
    ...(patch.direction === undefined
      ? {}
      : { sceneDirection: { ...currentPreparation.sceneDirection, ...patch.direction } }),
    actors: mergedActors,
  });

  const updated = await storyScenes.updatePreparation({
    sessionId: patch.sceneSessionId,
    preparation,
  });

  // title сцены живёт на самой session (колонка title), НЕ внутри sceneSetup/preparation —
  // storySceneDraftPreparationInputSchema его не несёт. Обновляем ПОСЛЕ успешного updatePreparation
  // (та же логика, что агент-секция ПОСЛЕ карточки в applyEntityPatchProposal): если updatePreparation
  // упадёт на валидации, title не должен успеть смениться зря.
  if (patch.title !== undefined) {
    await repositories.sessions.updateSession({ id: patch.sceneSessionId, title: patch.title });
  }

  return updated.id;
}

// Мерж патча актёров с текущими ПО entityId: патч-актёр из payload обновляет существующего актёра
// (только заданные поля патча меняются — незаданные остаются как в текущем состоянии) либо
// добавляется новым, если entityId ещё не в списке. Порядок текущих актёров сохраняется, новые —
// в конце (тот же порядок, в котором их прислал патч).
function mergeScenePatchActors(
  currentActors: readonly StorySceneActor[],
  patchActors: NonNullable<z.output<typeof copilotScenePatchPayloadSchema>['actors']> | undefined,
): StorySceneActor[] {
  if (patchActors === undefined) {
    return [...currentActors];
  }

  const merged = new Map(currentActors.map((actor) => [actor.entityId, actor] as const));

  for (const actorPatch of patchActors) {
    const current = merged.get(actorPatch.entityId);
    const base: Partial<StorySceneActor> =
      current ?? { entityId: actorPatch.entityId, controller: 'ai-personal' };

    merged.set(actorPatch.entityId, {
      ...base,
      entityId: actorPatch.entityId,
      controller: base.controller ?? 'ai-personal',
      ...(actorPatch.roleLabel === undefined ? {} : { roleLabel: actorPatch.roleLabel }),
      ...(actorPatch.instructions === undefined ? {} : { instructions: actorPatch.instructions }),
      ...(actorPatch.goals === undefined ? {} : { goals: actorPatch.goals }),
      ...(actorPatch.conditions === undefined ? {} : { conditions: actorPatch.conditions }),
      ...(actorPatch.position === undefined ? {} : { position: { pose: actorPatch.position } }),
    } as StorySceneActor);
  }

  return [...merged.values()];
}

// Валидация участников/локации/актёров как активных сущностей ДО записи (см. комментарий
// applyScenePatchProposal выше — сервис updatePreparation этого не делает).
async function requireActiveScenePatchEntities(
  repositories: Repositories,
  projectId: string,
  refs: {
    readonly participantEntityIds: readonly string[];
    readonly locationEntityId: string | null;
    readonly actorEntityIds: readonly string[];
  },
): Promise<void> {
  const entities = await repositories.storyCodex.listEntities({ projectId, includeArchived: true });
  const activeIds = new Set(entities.filter((entity) => entity.status === 'active').map((entity) => entity.id));

  for (const participantEntityId of refs.participantEntityIds) {
    if (!activeIds.has(participantEntityId)) {
      throw new RangeError(`Участник сцены недоступен: ${participantEntityId}.`);
    }
  }

  if (refs.locationEntityId !== null && !activeIds.has(refs.locationEntityId)) {
    throw new RangeError(`Локация сцены недоступна: ${refs.locationEntityId}.`);
  }

  for (const actorEntityId of refs.actorEntityIds) {
    if (!activeIds.has(actorEntityId)) {
      throw new RangeError(`Актёр сцены недоступен: ${actorEntityId}.`);
    }
  }
}

// Ф7c: profile-field.create применяется ТЕМ ЖЕ сервисным методом, что канал
// storyCodex:createProfileField — дубль key уже проверяет сам сервис (RangeError), поэтому здесь
// НЕТ отдельной проверки уникальности. Возвращает id созданного поля профиля.
async function applyProfileFieldCreateProposal(
  storyCodex: StoryCodexService,
  projectId: string,
  rawPayload: unknown,
): Promise<string> {
  const field = copilotProfileFieldCreatePayloadSchema.parse(rawPayload);

  const created = await storyCodex.createProfileField({ projectId, ...field });

  return created.id;
}

// Направление «Принять заполняет форму»: при РУЧНОМ применении (autoApply=false) apply — NO-OP по
// данным. Раньше он писал шаблон в БД сразу (тем же путём, что storyLibrary:createTemplate), но
// автор ждёт ревью — «Принять» лишь помечает предложение принятым и кладёт черновик в левую форму
// экрана библиотеки (см. CopilotPanel.tsx handleApplyProposal + copilot-panel-controller
// stageLibraryTemplateDraft), а реальная запись в БД происходит по «Создать шаблон» на этом экране.
// В ДОВЕРЕННОМ авто-режиме (autoApply=true) интерактивной формы нет — там шаблон, как и раньше,
// создаётся сразу. Payload валидируется в обоих случаях, чтобы битое предложение падало здесь.
async function applyAttributeTemplateCreateProposal(
  storyLibrary: StoryAttributeLibraryService,
  rawPayload: unknown,
  autoApply: boolean,
): Promise<string | null> {
  const { template } = copilotAttributeTemplatePayloadSchema.parse(rawPayload);

  // Ручной apply не создаёт сущность — сущности (entityId) нет, отсюда null (не '': контракт
  // требует либо валидный id, либо null).
  if (!autoApply) {
    return null;
  }

  const created = await storyLibrary.createTemplate(template);

  return created.id;
}

// Копия узкого среза читателя параметров из copilot-operations/parameters-patch.ts (та же операция
// читает settings_json.story.parameters ДО генерации патча) — здесь тот же путь нужен ПОСЛЕ, на
// применении, чтобы смержить патч с актуальным состоянием проекта на момент apply (могло измениться
// с момента, когда операция сформировала payload).
function readCurrentStoryParameters(settingsJson: JsonValue): StoryParameters {
  const settings = decodeJson<unknown>(settingsJson);
  const storySettings = isRecord(settings) && isRecord(settings.story) ? settings.story : {};
  const parsedSettings = storyProjectDraftSettingsSchema.safeParse(storySettings);

  if (!parsedSettings.success || parsedSettings.data.parameters === undefined) {
    return createDefaultStoryParameters();
  }

  return normalizeStoryParameters(parsedSettings.data.parameters);
}

// Ф8: тот же путь чтения settings_json.story, что и readCurrentStoryParameters выше — дефолт
// false при отсутствии/невалидных настройках (соответствует дефолту самой схемы).
function readCopilotTrustMode(settingsJson: JsonValue): boolean {
  const settings = decodeJson<unknown>(settingsJson);
  const storySettings = isRecord(settings) && isRecord(settings.story) ? settings.story : {};
  const parsedSettings = storyProjectDraftSettingsSchema.safeParse(storySettings);

  return parsedSettings.success ? parsedSettings.data.copilotTrustMode : false;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asStringRecord(value: JsonValue): Record<string, string> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }

  const result: Record<string, string> = {};

  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === 'string') {
      result[key] = entry;
    }
  }

  return result;
}

function asVisibilityRecord(value: JsonValue): Record<string, 'public' | 'private'> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }

  const result: Record<string, 'public' | 'private'> = {};

  for (const [key, entry] of Object.entries(value)) {
    if (entry === 'public' || entry === 'private') {
      result[key] = entry;
    }
  }

  return result;
}

function readAppliedEntityId(row: CopilotProposalRow): string | null {
  const provenance = decodeJson<unknown>(row.provenance_json);
  const appliedEntityId =
    provenance !== null && typeof provenance === 'object' && !Array.isArray(provenance)
      ? (provenance as Record<string, unknown>).appliedEntityId
      : undefined;

  if (typeof appliedEntityId === 'string') {
    return appliedEntityId;
  }

  // attribute-template.create при РУЧНОМ apply — no-op: сущность не создаётся, appliedEntityId
  // законно null. Повторный (идемпотентный) apply возвращает тот же null, не роняя RangeError ниже.
  if (row.kind === 'attribute-template.create') {
    return null;
  }

  // entity.patch не создаёт новую сущность — entityId уже известен из самого payload'а, даже если
  // appliedEntityId почему-то не был записан (напр. запись из-до этого изменения).
  if (row.kind === 'entity.patch') {
    return copilotEntityPatchPayloadSchema.parse(decodeJson<unknown>(row.payload_json)).entityId;
  }

  throw new RangeError(
    `У принятого предложения ${row.id} не найден appliedEntityId в provenance.`,
  );
}

function defaultThreadTitle(): string {
  const date = new Date().toLocaleDateString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

  return `Тред соавтора от ${date}`;
}

function parseCopilotThreadSettings(session: SessionRow): CopilotThreadSettings {
  // ВАЖНО: парсим через схему (а не только type-guard), чтобы легаси-scope { type, id } реально
  // НОРМАЛИЗОВАЛСЯ в каноническую форму { surface, ... }. isCopilotThreadSession лишь сужает тип, не
  // трансформируя значение, — тогда сырой легаси-scope утекал бы в гейтинг и в DTO (strict) и ронял бы
  // copilot:listThreads для проекта со старым тредом.
  const parsed = copilotThreadSettingsSchema.safeParse(decodeJson<unknown>(session.settings_json));

  if (!parsed.success) {
    throw new RangeError(`Сессия не является тредом соавтора: ${session.id}.`);
  }

  return parsed.data;
}

function buildClosedThreadSummary(proposals: readonly CopilotProposalRow[]): string {
  const applied = proposals.filter((proposal) => proposal.status === 'accepted');

  if (applied.length === 0) {
    return 'Тред закрыт без применённых изменений.';
  }

  const labels = applied.map((proposal) => describeProposalForSummary(proposal));

  return `Применено ${applied.length} ${pluralizeProposals(applied.length)}: ${labels.join('; ')}.`;
}

function pluralizeProposals(count: number): string {
  const mod100 = count % 100;
  const mod10 = count % 10;

  if (mod100 >= 11 && mod100 <= 14) {
    return 'предложений';
  }

  if (mod10 === 1) {
    return 'предложение';
  }

  return mod10 >= 2 && mod10 <= 4 ? 'предложения' : 'предложений';
}

function describeProposalForSummary(proposal: CopilotProposalRow): string {
  const payload = decodeJson<unknown>(proposal.payload_json);

  if (proposal.kind === 'entity.patch') {
    const parsed = copilotEntityPatchPayloadSchema.safeParse(payload);

    return parsed.success
      ? `правка сущности ${parsed.data.entityId}`
      : 'правка сущности';
  }

  if (proposal.kind === 'entity.create') {
    const parsed = copilotEntityCreatePayloadSchema.safeParse(payload);

    return parsed.success ? `создание «${parsed.data.name}»` : 'создание сущности';
  }

  if (proposal.kind === 'scene.propose') {
    const parsed = copilotSceneProposePayloadSchema.safeParse(payload);

    return parsed.success ? `сцена «${parsed.data.title}»` : 'черновик сцены';
  }

  if (proposal.kind === 'draft.patch') {
    return 'правка черновика';
  }

  if (proposal.kind === 'belief.author') {
    const parsed = copilotBeliefAuthorPayloadSchema.safeParse(payload);

    return parsed.success ? `убеждение ${parsed.data.holderEntityId}` : 'убеждение персонажа';
  }

  if (proposal.kind === 'parameters.patch') {
    return 'параметры истории';
  }

  if (proposal.kind === 'scene.patch') {
    const parsed = copilotScenePatchPayloadSchema.safeParse(payload);

    return parsed.success ? `правка сцены ${parsed.data.sceneSessionId}` : 'правка сцены';
  }

  if (proposal.kind === 'profile-field.create') {
    const parsed = copilotProfileFieldCreatePayloadSchema.safeParse(payload);

    return parsed.success ? `поле профиля «${parsed.data.label}»` : 'поле профиля';
  }

  if (proposal.kind === 'attribute-template.create') {
    const parsed = copilotAttributeTemplatePayloadSchema.safeParse(payload);

    return parsed.success ? `шаблон атрибута «${parsed.data.template.label}»` : 'шаблон атрибута';
  }

  return proposal.kind;
}

function mapCopilotThread(session: SessionRow, pendingProposalCount: number): CopilotThreadDto {
  // safeParse (а не type-guard) — чтобы легаси-scope { type, id } нормализовался в канонический
  // { surface, ... } перед выдачей в strict copilotThreadDtoSchema (иначе listThreads падает).
  const parsedSettings = copilotThreadSettingsSchema.safeParse(decodeJson<unknown>(session.settings_json));
  const parsed = parsedSettings.success ? parsedSettings.data : null;

  return {
    id: session.id,
    title: session.title,
    status: session.status,
    scope: parsed?.scope ?? null,
    closedSummary: parsed?.closedSummary ?? null,
    createdAt: timestampToIso(session.created_at),
    pendingProposalCount,
  };
}

function mapCopilotProposal(row: CopilotProposalRow): CopilotProposalDto {
  return {
    id: row.id,
    projectId: row.project_id,
    threadSessionId: row.thread_session_id,
    messageId: row.message_id,
    kind: row.kind as CopilotProposalDto['kind'],
    payload: decodeJson<JsonValue>(row.payload_json),
    status: row.status,
    provenance: decodeJson<JsonValue>(row.provenance_json),
    appliedAt: row.applied_at === null ? null : timestampToIso(row.applied_at),
    error: row.error,
    createdAt: timestampToIso(row.created_at),
    updatedAt: timestampToIso(row.updated_at),
  };
}

function timestampToIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

async function requireStoryProject(repositories: Repositories, projectId: string): Promise<void> {
  await requireStoryProjectRow(repositories, projectId);
}

async function requireStoryProjectRow(repositories: Repositories, projectId: string) {
  const project = await repositories.projects.getProject(projectId);

  if (!project) {
    throw new RangeError('Проект недоступен.');
  }

  if (project.type !== 'interactive-story') {
    throw new RangeError('Проект не является интерактивной историей.');
  }

  return project;
}

async function requireCopilotThread(
  repositories: Repositories,
  projectId: string,
  threadSessionId: string,
): Promise<SessionRow> {
  const session = await repositories.sessions.getSession(threadSessionId);

  if (session === null || session.project_id !== projectId) {
    throw new RangeError(`Тред соавтора недоступен: ${threadSessionId}.`);
  }

  if (!isCopilotThreadSession(decodeJson<unknown>(session.settings_json))) {
    throw new RangeError(`Сессия не является тредом соавтора: ${threadSessionId}.`);
  }

  return session;
}

async function requireCopilotProposal(
  repositories: Repositories,
  projectId: string,
  proposalId: string,
): Promise<CopilotProposalRow> {
  const row = await repositories.copilotProposals.getById(proposalId);

  if (row === null || row.project_id !== projectId) {
    throw new RangeError(`Предложение недоступно: ${proposalId}.`);
  }

  return row;
}
