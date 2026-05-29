import {
  assembleChatContextWithReport,
  createMessageTraceRecorder,
  redactProviderSettingsForTrace,
  traceGraphToJson,
  type ChatContextAssemblyReport,
  type ChatMessageTraceMode,
  type MessageTraceRecorder,
} from '@main/chat';
import { buildChatContextState } from '@main/chat/chat-context-state';
import { createChatContextBudget, type ChatContextBudget } from '@main/chat/context-budget';
import { resolveRuntimeChatModel } from '@main/chat/runtime-model-selection';
import {
  createEstimatedTokenizerRuntime,
  type TokenCountResult,
  type TokenCountSource,
  type TokenizerProfile,
  type TokenizerRuntime,
} from '@main/chat/tokenizer-runtime';
import { createId } from '@main/db/ids';
import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type { MessageRow, ProjectRow, ProviderModelRow, SessionRow } from '@main/db/schema';
import type { JournalService, RecordJournalEntryInput } from '@main/observability/journal-service';
import {
  getProjectMemoryFilters,
  isProjectMemoryEnabled,
  type ProjectMemoryFilters,
} from '@main/projects/project-configuration';
import type { RetrievedFileContext } from '@main/chat/file-context-retriever';
import {
  type MemoryRetrievalBudget,
  type MemoryRetrievalDecision,
  type MemoryRerankerDebug,
  type MemoryRerankerSelection,
  type RetrievedMemoryContext,
} from '@main/chat/memory-context-retriever';
import type { MemoryExtractionPolicy } from '@main/memory/memory-extraction-policy';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import { ProviderError, providerErrorToUserFacing } from '@main/providers/provider-errors';
import type { ProviderChatMessage } from '@main/providers/types';
import { runProviderConversation } from '@main/runtime/conversation-runner';
import {
  ipcContracts,
  providerModelRerankerSettingsInputSchema,
  tokenizerProfileSchema,
  type ChatStreamEvent,
  type IpcRequest,
  type IpcResponse,
  type JsonValue,
  type UserFacingError,
} from '@shared/ipc';
import { chatContextAssemblyReportDtoSchema } from '@shared/ipc/contracts';
import { looksLikeRerankerModel } from '@shared/lib/model-classification';
import {
  memoryBudgetLevelMultiplier,
  memoryRelevantItemLimit,
  parseMemorySettings,
  type MemoryRetrievalBudgetLevel,
} from '@shared/memory-settings';
import { mapMessage } from './mappers';

const MEMORY_DERIVED_CONTENT_REDACTION = '[redacted:memory-derived-content]';

export type ChatRuntimeEventEmitter = (event: ChatStreamEvent) => void;
type ChatRuntimeContextMode = NonNullable<IpcRequest<'chatRuntime:sendMessage'>['contextMode']>;

export type ChatRuntimeService = {
  getContextState(
    input: IpcRequest<'chatRuntime:getContextState'>,
  ): Promise<IpcResponse<'chatRuntime:getContextState'>>;
  regenerateAssistantMessage(
    input: IpcRequest<'chatRuntime:regenerateAssistantMessage'>,
    emit: ChatRuntimeEventEmitter,
  ): Promise<IpcResponse<'chatRuntime:regenerateAssistantMessage'>>;
  rollbackToMessage(
    input: IpcRequest<'chatRuntime:rollbackToMessage'>,
    emit: ChatRuntimeEventEmitter,
  ): Promise<IpcResponse<'chatRuntime:rollbackToMessage'>>;
  sendMessage(
    input: IpcRequest<'chatRuntime:sendMessage'>,
    emit: ChatRuntimeEventEmitter,
  ): Promise<IpcResponse<'chatRuntime:sendMessage'>>;
};

export type ChatRuntimeContextDependencies = {
  readonly fileContextRetriever?: {
    readonly retrieve: (input: {
      readonly projectId: string;
      readonly sessionId: string;
      readonly query: string;
      readonly referencedFileIds?: readonly string[];
    }) => Promise<RetrievedFileContext>;
  };
  readonly memoryContextRetriever?: {
    readonly retrieve: (input: {
      readonly projectId: string;
      readonly sessionId: string;
      readonly query: string;
      readonly enabled: boolean;
      readonly selectedModelContextWindow: number | null;
      readonly budget: MemoryRetrievalBudget;
      readonly reranker?: MemoryRerankerSelection;
      readonly filters?: ProjectMemoryFilters;
      readonly referencedFileIds?: readonly string[];
    }) => Promise<RetrievedMemoryContext>;
  };
  readonly memoryExtractionPolicy?: MemoryExtractionPolicy;
  readonly tokenizerRuntime?: TokenizerRuntime;
  readonly traceMode?: ChatMessageTraceMode;
};

type AssistantResponsePlan = {
  readonly modelSelection: NonNullable<Awaited<ReturnType<typeof resolveRuntimeChatModel>>>;
  readonly contextBudget: ChatContextBudget;
  readonly generationSettings: RuntimeGenerationSettings;
  readonly memorySettings: ReturnType<typeof parseMemorySettings>;
  readonly memoryRetrievalBudget: MemoryRetrievalBudget;
};

type RuntimeGenerationSettings = {
  readonly frequencyPenalty?: number;
  readonly maxTokens?: number;
  readonly presencePenalty?: number;
  readonly reasoningEffort?: string;
  readonly repeatPenalty?: number;
  readonly temperature?: number;
  readonly topK?: number;
  readonly topP?: number;
};

type ChatRuntimeJournal = Pick<JournalService, 'record'> & Partial<Pick<JournalService, 'list'>>;

export function createChatRuntimeService(
  repositories: Repositories,
  adapterRegistry: ProviderAdapterRegistry,
  journal?: ChatRuntimeJournal,
  contextDependencies: ChatRuntimeContextDependencies = {},
): ChatRuntimeService {
  return {
    async getContextState(input) {
      const parsed = ipcContracts['chatRuntime:getContextState'].input.parse(input);
      const project = await repositories.projects.getProject(parsed.projectId);
      const session = await repositories.sessions.getSession(parsed.sessionId);

      if (!project || !session || session.project_id !== project.id) {
        throw new RangeError('Проект или сессия недоступны.');
      }

      const modelSelection = await resolveRuntimeChatModel({
        repositories,
        project,
        session,
      });

      if (!modelSelection) {
        throw new RangeError('Для проекта не выбрана модель чата.');
      }

      const recentMessages = await repositories.messages.listRecentMessages(session.id, 50);
      const tokenizerRuntime =
        contextDependencies.tokenizerRuntime ?? createEstimatedTokenizerRuntime();
      const tokenizerProfile = resolveTokenizerProfile(modelSelection.chatModel);
      const latestAssemblyReport = await loadLatestAssemblyReport(journal, {
        projectId: project.id,
        sessionId: session.id,
      });

      return buildChatContextState({
        modelSelection,
        project,
        session,
        recentMessages,
        tokenizerRuntime,
        tokenizerProfile,
        latestAssemblyReport,
      });
    },
    async regenerateAssistantMessage(input, emit) {
      const parsed = ipcContracts['chatRuntime:regenerateAssistantMessage'].input.parse(input);
      const project = await repositories.projects.getProject(parsed.projectId);
      const session = await repositories.sessions.getSession(parsed.sessionId);

      if (!project || !session || session.project_id !== project.id) {
        throw new RangeError('Проект или сессия недоступны.');
      }

      const assistantMessage = await repositories.messages.getMessage(parsed.assistantMessageId);

      if (
        assistantMessage === null ||
        assistantMessage.project_id !== project.id ||
        assistantMessage.session_id !== session.id
      ) {
        throw new RangeError('Сообщение ассистента недоступно.');
      }

      if (assistantMessage.role !== 'assistant' || assistantMessage.status === 'streaming') {
        throw new RangeError('Перегенерация доступна только для ответа ассистента.');
      }

      const userMessage = await repositories.messages.findNearestCompleteUserBefore({
        sessionId: session.id,
        orderIndex: assistantMessage.order_index,
      });

      if (userMessage === null) {
        throw new RangeError('Для перегенерации не найдено сообщение пользователя.');
      }

      const referencedFileIds = await resolveReferencedFileIds(
        repositories,
        project.id,
        parsed.referencedFileIds,
      );
      const responsePlan = await resolveAssistantResponsePlan({
        repositories,
        project,
        session,
        runtimeSettings: parsed.runtimeSettings,
      });

      await repositories.messages.deleteMessagesAfter({
        sessionId: session.id,
        messageId: userMessage.id,
      });

      return createAssistantResponse({
        repositories,
        adapterRegistry,
        ...(journal === undefined ? {} : { journal }),
        contextDependencies,
        project,
        session,
        userMessage,
        referencedFileIds,
        emit,
        responsePlan,
        ...(parsed.instructions === undefined || parsed.instructions.length === 0
          ? {}
          : { transientInstruction: parsed.instructions }),
      });
    },
    async rollbackToMessage(input, emit) {
      const parsed = ipcContracts['chatRuntime:rollbackToMessage'].input.parse(input);
      const project = await repositories.projects.getProject(parsed.projectId);
      const session = await repositories.sessions.getSession(parsed.sessionId);

      if (!project || !session || session.project_id !== project.id) {
        throw new RangeError('Проект или сессия недоступны.');
      }

      const targetMessage = await repositories.messages.getMessage(parsed.targetUserMessageId);

      if (
        targetMessage === null ||
        targetMessage.project_id !== project.id ||
        targetMessage.session_id !== session.id
      ) {
        throw new RangeError('Сообщение отката недоступно.');
      }

      if (targetMessage.role !== 'user' || targetMessage.status !== 'complete') {
        throw new RangeError('Откат возможен только к сообщению пользователя.');
      }

      const referencedFileIds = await resolveReferencedFileIds(
        repositories,
        project.id,
        parsed.referencedFileIds,
      );
      const responsePlan = await resolveAssistantResponsePlan({
        repositories,
        project,
        session,
      });
      const tokenizerRuntime =
        contextDependencies.tokenizerRuntime ?? createEstimatedTokenizerRuntime();
      const tokenizerProfile = resolveTokenizerProfile(responsePlan.modelSelection.chatModel);
      const tokenCount = await safeCountTextWithProfile(tokenizerRuntime, {
        text: parsed.content,
        profile: tokenizerProfile,
      });

      const updatedUserMessage = await repositories.messages.updateMessageContent({
        id: targetMessage.id,
        sessionId: session.id,
        content: parsed.content,
        tokenCount: tokenCount?.tokens ?? null,
      });

      if (updatedUserMessage === null) {
        throw new RangeError('Сообщение отката недоступно.');
      }

      await repositories.messages.deleteMessagesAfter({
        sessionId: session.id,
        messageId: updatedUserMessage.id,
      });

      return createAssistantResponse({
        repositories,
        adapterRegistry,
        ...(journal === undefined ? {} : { journal }),
        contextDependencies,
        project,
        session,
        userMessage: updatedUserMessage,
        referencedFileIds,
        emit,
        responsePlan,
      });
    },
    async sendMessage(input, emit) {
      const parsed = ipcContracts['chatRuntime:sendMessage'].input.parse(input);
      const project = await repositories.projects.getProject(parsed.projectId);
      const session = await repositories.sessions.getSession(parsed.sessionId);

      if (!project || !session || session.project_id !== project.id) {
        throw new RangeError('Проект или сессия недоступны.');
      }

      const referencedFileIds = await resolveReferencedFileIds(
        repositories,
        project.id,
        parsed.referencedFileIds,
      );
      const responsePlan = await resolveAssistantResponsePlan({
        repositories,
        project,
        session,
        runtimeSettings: parsed.runtimeSettings,
      });
      const tokenizerRuntime =
        contextDependencies.tokenizerRuntime ?? createEstimatedTokenizerRuntime();
      const tokenizerProfile = resolveTokenizerProfile(responsePlan.modelSelection.chatModel);
      const tokenCount = await safeCountTextWithProfile(tokenizerRuntime, {
        text: parsed.content,
        profile: tokenizerProfile,
      });

      const runId = createId();
      const userMessage = await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: parsed.content,
        status: 'complete',
        metadata: { runId },
        tokenCount: tokenCount?.tokens ?? null,
      });

      return createAssistantResponse({
        repositories,
        adapterRegistry,
        ...(journal === undefined ? {} : { journal }),
        contextDependencies,
        project,
        session,
        userMessage,
        referencedFileIds,
        emit,
        responsePlan,
        runId,
        contextMode: parsed.contextMode ?? 'session',
      });
    },
  };
}

async function createAssistantResponse(input: {
  readonly repositories: Repositories;
  readonly adapterRegistry: ProviderAdapterRegistry;
  readonly journal?: Pick<JournalService, 'record'>;
  readonly contextDependencies: ChatRuntimeContextDependencies;
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly userMessage: MessageRow;
  readonly referencedFileIds: readonly string[];
  readonly emit: ChatRuntimeEventEmitter;
  readonly contextMode?: ChatRuntimeContextMode;
  readonly responsePlan?: AssistantResponsePlan;
  readonly runId?: string;
  readonly transientInstruction?: string;
}): Promise<IpcResponse<'chatRuntime:sendMessage'>> {
  const {
    repositories,
    adapterRegistry,
    journal,
    contextDependencies,
    project,
    session,
    userMessage,
    referencedFileIds,
    emit,
  } = input;
  const contextMode = input.contextMode ?? 'session';
  const isStatelessContext = contextMode === 'stateless';
  const responsePlan =
    input.responsePlan ??
    (await resolveAssistantResponsePlan({
      repositories,
      project,
      session,
    }));
  const {
    contextBudget,
    generationSettings,
    memorySettings,
    memoryRetrievalBudget,
    modelSelection,
  } = responsePlan;
  const { provider, chatModel } = modelSelection;
  const runId = input.runId ?? createId();
  const assistantStreamingMessage = await repositories.messages.createStreamingAssistantMessage({
    projectId: project.id,
    sessionId: session.id,
    metadata: {
      runId,
      providerId: provider.id,
      providerKind: provider.kind,
      modelId: chatModel.id,
      modelName: chatModel.display_name,
      providerModelId: chatModel.provider_model_id,
    },
  });
  const assistantMessageId = assistantStreamingMessage.id;
  const traceRecorder = createMessageTraceRecorder({
    mode: contextDependencies.traceMode ?? 'production',
    projectId: project.id,
    sessionId: session.id,
    runId,
    assistantMessageId,
  });
  let memoryContext: RetrievedMemoryContext =
    createEmptyRuntimeMemoryContext(memoryRetrievalBudget);
  let providerRunnerInvoked = false;

  recordTraceEdges(traceRecorder);
  recordTraceUserInput(traceRecorder, userMessage);
  recordTraceModelSelection(traceRecorder, {
    contextBudget,
    modelSelection,
  });

  emit({
    type: 'started',
    runId,
    projectId: project.id,
    sessionId: session.id,
    userMessage: mapMessage(userMessage),
    assistantMessage: mapMessage(assistantStreamingMessage),
  });

  try {
    const adapter = adapterRegistry.get(provider.kind);
    const recentMessages = isStatelessContext
      ? [userMessage]
      : await repositories.messages.listRecentMessages(session.id, 50);
    let fileContext: RetrievedFileContext = { chunks: [], message: null };
    let fileContextAttempted = false;
    const projectMemoryEnabled = isProjectMemoryEnabled(project.settings_json);
    const memoryEnabled = isStatelessContext ? false : projectMemoryEnabled;
    const memoryFilters = getProjectMemoryFilters(project.settings_json);
    const rerankerSelection = await resolveProjectRerankerSelection(repositories, project);

    if (contextDependencies.fileContextRetriever !== undefined && !isStatelessContext) {
      try {
        fileContext = await contextDependencies.fileContextRetriever.retrieve({
          projectId: project.id,
          sessionId: session.id,
          query: userMessage.content,
          ...optionalReferencedFileIds(referencedFileIds),
        });
        fileContextAttempted = true;
        recordTraceFileRetrieval(traceRecorder, {
          status: 'success',
          fileContext,
          referencedFileIds,
        });
      } catch (error) {
        recordTraceFileRetrieval(traceRecorder, {
          status: 'error',
          error,
          referencedFileIds,
        });
        await recordJournalSafely(journal, {
          level: 'warn',
          source: 'qdrant',
          area: 'chat',
          event: 'chat.file_context.failed',
          message: 'File context retrieval failed; continuing without file context.',
          projectId: project.id,
          sessionId: session.id,
          runId,
          error: errorToJournalError(error),
        });
      }
    } else {
      recordTraceFileRetrieval(traceRecorder, {
        status: 'skipped',
        reason: isStatelessContext ? 'context-mode-stateless' : 'retriever-absent',
        referencedFileIds,
      });
    }

    if (contextDependencies.memoryContextRetriever !== undefined && !isStatelessContext) {
      try {
        memoryContext = await contextDependencies.memoryContextRetriever.retrieve({
          projectId: project.id,
          sessionId: session.id,
          query: userMessage.content,
          enabled: memoryEnabled,
          selectedModelContextWindow: chatModel.context_window,
          budget: memoryRetrievalBudget,
          ...(rerankerSelection === undefined ? {} : { reranker: rerankerSelection }),
          ...(memoryFilters === null ? {} : { filters: memoryFilters }),
          ...optionalReferencedFileIds(referencedFileIds),
        });
        recordTraceMemoryRetrieval(traceRecorder, {
          status: memoryEnabled ? 'success' : 'skipped',
          memoryContext,
          contextBudget,
          enabled: memoryEnabled,
          memoryFilters,
        });
        await recordJournalSafely(journal, {
          level: 'debug',
          source: 'qdrant',
          area: 'chat',
          event: 'chat.memory_context.retrieved',
          message: memoryEnabled
            ? 'Retrieved memory context for chat request.'
            : 'Memory context retrieval skipped because memory is disabled.',
          projectId: project.id,
          sessionId: session.id,
          runId,
          details: {
            enabled: memoryEnabled,
            pinnedCount: memoryContext.pinnedItems.length,
            relevantCount: memoryContext.relevantItems.length,
            summaryId: memoryContext.summary?.id ?? null,
            debugVersion: 1,
            ...(memoryFilters === null ? {} : { filters: memoryFilters }),
          },
          payload: buildMemoryContextJournalPayload(memoryContext, contextBudget),
        });
      } catch (error) {
        recordTraceMemoryRetrieval(traceRecorder, {
          status: 'error',
          enabled: memoryEnabled,
          memoryFilters,
          error,
        });
        await recordJournalSafely(journal, {
          level: 'warn',
          source: 'qdrant',
          area: 'chat',
          event: 'chat.memory_context.failed',
          message: 'Memory context retrieval failed; continuing without memory context.',
          projectId: project.id,
          sessionId: session.id,
          runId,
          error: errorToJournalError(error),
        });
      }
    } else {
      recordTraceMemoryRetrieval(traceRecorder, {
        status: 'skipped',
        enabled: memoryEnabled,
        memoryFilters,
        reason: isStatelessContext ? 'context-mode-stateless' : 'retriever-absent',
      });
    }

    const tokenizerRuntime =
      contextDependencies.tokenizerRuntime ?? createEstimatedTokenizerRuntime();
    const tokenizerProfile = resolveTokenizerProfile(chatModel);
    const assembly = await assembleChatContextWithReport({
      project,
      session,
      pinnedMemoryContextMessage: memoryContext.pinnedMessage,
      relevantMemoryContextMessage: memoryContext.relevantMessage,
      summaryContextMessage: memoryContext.summaryMessage,
      fileContextMessage: fileContext.message,
      recentMessages,
      selectedModelContextWindow: chatModel.context_window,
      tokenizerRuntime,
      tokenizerProfile,
    });
    let messages = assembly.messages;
    let assemblyReport = assembly.report;

    if (input.transientInstruction !== undefined) {
      const transientInstructionMessage = {
        role: 'user',
        content: `Инструкция для перегенерации ответа: ${input.transientInstruction}`,
      } as const satisfies ProviderChatMessage;

      messages = [...messages, transientInstructionMessage];
      assemblyReport = await appendTransientInstructionReport({
        report: assemblyReport,
        tokenizerRuntime,
        tokenizerProfile,
        messages,
        transientInstructionMessage,
      });
    }

    recordTraceContextAssembly(traceRecorder, {
      assemblyReport,
      modelSelection,
    });

    const providerSettings = mergeRuntimeGenerationSettings(
      decodeJson<JsonValue>(provider.settings_json),
      generationSettings,
    );

    if (fileContextAttempted) {
      await recordJournalSafely(journal, {
        level: 'debug',
        source: 'qdrant',
        area: 'chat',
        event: 'chat.file_context.retrieved',
        message: 'Retrieved indexed file chunks for chat context.',
        projectId: project.id,
        sessionId: session.id,
        runId,
        details: {
          chunkCount: fileContext.chunks.length,
          files: fileContext.chunks.map((chunk) => ({
            fileId: chunk.fileId,
            originalName: chunk.originalName,
            chunkIndex: chunk.chunkIndex,
            score: chunk.score,
          })),
        },
        payload: fileContext.chunks,
      });
    }

    await recordJournalSafely(journal, {
      level: 'debug',
      source: 'main',
      area: 'chat',
      event: 'chat.context_assembled',
      message: 'Assembled chat context for provider request.',
      projectId: project.id,
      sessionId: session.id,
      providerId: provider.id,
      runId,
      details: {
        modelId: chatModel.id,
        providerModelId: chatModel.provider_model_id,
        tokenizerSource: assemblyReport.source,
      },
      payload: assemblyReport,
    });

    const redactedProviderMessages = redactMemoryContextMessages(messages, memoryContext);
    const traceProviderMessages = redactFileContextMessages(redactedProviderMessages, fileContext);

    recordTraceProviderRequest(traceRecorder, {
      messages: traceProviderMessages,
      modelSelection,
      providerSettings,
      runId,
    });

    await recordJournalSafely(journal, {
      level: 'debug',
      source: 'provider',
      area: 'chat',
      event: 'provider.chat.request',
      message: 'Sending chat completion request to provider.',
      projectId: project.id,
      sessionId: session.id,
      providerId: provider.id,
      runId,
      details: {
        providerId: provider.id,
        providerKind: provider.kind,
        modelId: chatModel.id,
        modelName: chatModel.display_name,
        providerModelId: chatModel.provider_model_id,
        modelSource: modelSelection.source,
        runId,
      },
      payload: {
        providerId: provider.id,
        providerKind: provider.kind,
        modelId: chatModel.id,
        modelName: chatModel.display_name,
        providerModelId: chatModel.provider_model_id,
        model: chatModel.provider_model_id,
        runId,
        messages: redactedProviderMessages,
        settings: providerSettings,
      },
    });

    providerRunnerInvoked = true;
    const providerResult = await runProviderConversation({
      repositories,
      adapter,
      runId,
      userMessage,
      assistantMessage: assistantStreamingMessage,
      providerInput: {
        providerId: provider.id,
        model: chatModel.provider_model_id,
        messages,
        settings: providerSettings,
      },
      tokenizerRuntime,
      tokenizerProfile,
      emit,
      emitStarted: false,
      onProviderResponse: async ({ content }) => {
        await recordJournalSafely(journal, {
          level: 'debug',
          source: 'provider',
          area: 'chat',
          event: 'provider.chat.response',
          message: 'Received streamed chat completion response from provider.',
          projectId: project.id,
          sessionId: session.id,
          providerId: provider.id,
          runId,
          details: {
            providerId: provider.id,
            providerKind: provider.kind,
            modelId: chatModel.id,
            modelName: chatModel.display_name,
            providerModelId: chatModel.provider_model_id,
            modelSource: modelSelection.source,
            runId,
          },
          payload: {
            content: sanitizeMemoryDerivedProviderText(content, memoryContext),
          },
        });

        recordTraceProviderResponse(traceRecorder, {
          content,
          memoryContext,
          modelSelection,
          runId,
        });
      },
      onProviderError: async ({ partialContent, streamError }) => {
        recordTraceProviderError(traceRecorder, {
          error: streamError,
          partialContent,
          memoryContext,
          modelSelection,
          runId,
        });
        await persistTraceSafely(repositories, traceRecorder);

        await recordJournalSafely(journal, {
          level: 'error',
          source: 'provider',
          area: 'chat',
          event: 'provider.chat.failed',
          message: 'Provider chat completion failed.',
          projectId: project.id,
          sessionId: session.id,
          providerId: provider.id,
          runId,
          details: {
            providerId: provider.id,
            providerKind: provider.kind,
            modelId: chatModel.id,
            modelName: chatModel.display_name,
            providerModelId: chatModel.provider_model_id,
            modelSource: modelSelection.source,
            runId,
            ...(streamError instanceof ProviderError
              ? { providerError: providerErrorToJournalDetails(streamError, memoryContext) }
              : {}),
          },
          payload: {
            partialContent: sanitizeMemoryDerivedProviderText(partialContent, memoryContext),
          },
          error: errorToJournalError(streamError, memoryContext),
        });
      },
    });

    const memoryExtractionInput = {
      projectId: project.id,
      sessionId: session.id,
      runId,
      userMessageId: userMessage.id,
      assistantMessageId: providerResult.assistantMessage.id,
      memoryEnabled: memoryEnabled && memorySettings.automaticExtractionEnabled,
    };

    const memoryExtractionPolicy = isStatelessContext
      ? undefined
      : contextDependencies.memoryExtractionPolicy;

    recordTraceMemoryExtractionStart(traceRecorder, memoryExtractionPolicy, memoryExtractionInput);
    await persistTraceSafely(repositories, traceRecorder);

    void runMemoryExtractionPolicySafely(
      memoryExtractionPolicy,
      journal,
      memoryExtractionInput,
      { recorder: traceRecorder, repositories },
    );

    return providerResult;
  } catch (error) {
    if (providerRunnerInvoked) {
      throw error;
    }

    const userFacing: UserFacingError =
      error instanceof ProviderError
        ? providerErrorToUserFacing(error)
        : { code: 'unavailable', message: 'Не удалось получить ответ провайдера.' };
    const streamError = {
      code: userFacing.code,
      message: userFacing.message,
      ...(userFacing.fieldErrors
        ? {
            fieldErrors: userFacing.fieldErrors.map((fieldError) => ({
              path: fieldError.path,
              message: fieldError.message,
            })),
          }
        : {}),
    };

    await repositories.messages.updateMessage({
      id: assistantMessageId,
      content: '',
      status: 'error',
      metadata: { runId, error: streamError },
    });

    recordTraceProviderError(traceRecorder, {
      error,
      partialContent: '',
      memoryContext,
      modelSelection,
      runId,
    });
    await persistTraceSafely(repositories, traceRecorder);

    emit({
      type: 'failed',
      runId,
      projectId: project.id,
      sessionId: session.id,
      assistantMessageId,
      error: streamError,
    });

    await recordJournalSafely(journal, {
      level: 'error',
      source: 'provider',
      area: 'chat',
      event: 'provider.chat.failed',
      message: 'Provider chat completion failed.',
      projectId: project.id,
      sessionId: session.id,
      providerId: provider.id,
      runId,
      details: {
        providerId: provider.id,
        providerKind: provider.kind,
        modelId: chatModel.id,
        modelName: chatModel.display_name,
        providerModelId: chatModel.provider_model_id,
        modelSource: modelSelection.source,
        runId,
        ...(error instanceof ProviderError
          ? { providerError: providerErrorToJournalDetails(error, memoryContext) }
          : {}),
      },
      payload: {
        partialContent: '',
      },
      error: errorToJournalError(error, memoryContext),
    });

    throw error;
  }
}

async function resolveAssistantResponsePlan(input: {
  readonly repositories: Repositories;
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly runtimeSettings?: IpcRequest<'chatRuntime:sendMessage'>['runtimeSettings'];
}): Promise<AssistantResponsePlan> {
  const modelSelection = await resolveRuntimeChatModel({
    repositories: input.repositories,
    project: input.project,
    session: input.session,
    ...(input.runtimeSettings === undefined
      ? {}
      : {
          runtimeSettings: {
            providerId: input.runtimeSettings.providerId,
            chatModelId: input.runtimeSettings.chatModelId,
          },
        }),
  });

  if (!modelSelection) {
    throw new RangeError('Для проекта не выбрана модель чата.');
  }

  const contextBudget = createChatContextBudget({
    contextWindow: modelSelection.chatModel.context_window,
  });
  const memorySettings = parseMemorySettings(
    await input.repositories.appSettings.get('memorySettings'),
  );
  const memoryRetrievalBudget = createRuntimeMemoryRetrievalBudget(
    contextBudget,
    memorySettings.retrievalBudgetLevel,
  );

  return {
    modelSelection,
    contextBudget,
    generationSettings: {
      ...(input.runtimeSettings?.frequencyPenalty === undefined
        ? {}
        : { frequencyPenalty: input.runtimeSettings.frequencyPenalty }),
      ...(input.runtimeSettings?.maxTokens === undefined
        ? {}
        : { maxTokens: input.runtimeSettings.maxTokens }),
      ...(input.runtimeSettings?.presencePenalty === undefined
        ? {}
        : { presencePenalty: input.runtimeSettings.presencePenalty }),
      ...(input.runtimeSettings?.reasoningEffort === undefined
        ? {}
        : { reasoningEffort: input.runtimeSettings.reasoningEffort }),
      ...(input.runtimeSettings?.repeatPenalty === undefined
        ? {}
        : { repeatPenalty: input.runtimeSettings.repeatPenalty }),
      ...(input.runtimeSettings?.temperature === undefined
        ? {}
        : { temperature: input.runtimeSettings.temperature }),
      ...(input.runtimeSettings?.topK === undefined ? {} : { topK: input.runtimeSettings.topK }),
      ...(input.runtimeSettings?.topP === undefined ? {} : { topP: input.runtimeSettings.topP }),
    },
    memorySettings,
    memoryRetrievalBudget,
  };
}

function mergeRuntimeGenerationSettings(
  providerSettings: JsonValue,
  generationSettings: RuntimeGenerationSettings,
): JsonValue {
  if (!hasRuntimeGenerationSettings(generationSettings)) {
    return providerSettings;
  }

  const merged: Record<string, JsonValue> = isJsonObject(providerSettings)
    ? { ...providerSettings }
    : {};

  if (generationSettings.frequencyPenalty !== undefined) {
    merged.frequencyPenalty = generationSettings.frequencyPenalty;
  }

  if (generationSettings.maxTokens !== undefined) {
    merged.maxTokens = generationSettings.maxTokens;
  }

  if (generationSettings.presencePenalty !== undefined) {
    merged.presencePenalty = generationSettings.presencePenalty;
  }

  if (generationSettings.reasoningEffort !== undefined) {
    merged.reasoningEffort = generationSettings.reasoningEffort;
  }

  if (generationSettings.repeatPenalty !== undefined) {
    merged.repeatPenalty = generationSettings.repeatPenalty;
  }

  if (generationSettings.temperature !== undefined) {
    merged.temperature = generationSettings.temperature;
  }

  if (generationSettings.topK !== undefined) {
    merged.topK = generationSettings.topK;
  }

  if (generationSettings.topP !== undefined) {
    merged.topP = generationSettings.topP;
  }

  return merged;
}

function hasRuntimeGenerationSettings(generationSettings: RuntimeGenerationSettings): boolean {
  return (
    generationSettings.frequencyPenalty !== undefined ||
    generationSettings.maxTokens !== undefined ||
    generationSettings.presencePenalty !== undefined ||
    generationSettings.reasoningEffort !== undefined ||
    generationSettings.repeatPenalty !== undefined ||
    generationSettings.temperature !== undefined ||
    generationSettings.topK !== undefined ||
    generationSettings.topP !== undefined
  );
}

function isJsonObject(value: JsonValue): value is Record<string, JsonValue> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function resolveTokenizerProfile(chatModel: ProviderModelRow): TokenizerProfile {
  const profile = tokenizerProfileSchema
    .catch({ kind: 'estimated' })
    .parse(decodeJson<unknown>(chatModel.tokenizer_profile_json));

  if (profile.kind === 'estimated') {
    return profile;
  }

  return {
    kind: 'hf',
    tokenizerId: profile.tokenizerId,
    ...(profile.revision === undefined ? {} : { revision: profile.revision }),
    localOnly: profile.localOnly,
    trustRemoteCode: profile.trustRemoteCode,
    chatTemplate: profile.chatTemplate,
  };
}

async function loadLatestAssemblyReport(
  journal: ChatRuntimeJournal | undefined,
  input: {
    readonly projectId: string;
    readonly sessionId: string;
  },
): Promise<ChatContextAssemblyReport | null> {
  if (journal?.list === undefined) {
    return null;
  }

  try {
    const entries = await journal.list({
      projectId: input.projectId,
      sessionId: input.sessionId,
      areas: ['chat'],
      query: 'chat.context_assembled',
      limit: 20,
    });
    const payload = entries.find((entry) => entry.event === 'chat.context_assembled')?.payload;
    const parsed = chatContextAssemblyReportDtoSchema.safeParse(payload);

    return parsed.success ? (parsed.data as ChatContextAssemblyReport) : null;
  } catch {
    return null;
  }
}

async function appendTransientInstructionReport(input: {
  readonly report: ChatContextAssemblyReport;
  readonly tokenizerRuntime: TokenizerRuntime;
  readonly tokenizerProfile: TokenizerProfile;
  readonly messages: readonly ProviderChatMessage[];
  readonly transientInstructionMessage: ProviderChatMessage;
}): Promise<ChatContextAssemblyReport> {
  const transientCount = await countMessagesWithProfile(input.tokenizerRuntime, {
    messages: [input.transientInstructionMessage],
    profile: input.tokenizerProfile,
  });
  const totalCount = await countMessagesWithProfile(input.tokenizerRuntime, {
    messages: input.messages,
    profile: input.tokenizerProfile,
  });

  return {
    ...input.report,
    totalInputTokens: totalCount.tokens,
    source: totalCount.source,
    tokenizerProfile: totalCount.profile,
    tokenizer: totalCount.tokenizer,
    segments: [
      ...input.report.segments,
      {
        id: 'transientInstruction',
        label: 'Transient instruction',
        tokenCountBefore: transientCount.tokens,
        tokenCountAfter: transientCount.tokens,
        budget: null,
        source: isolatedSegmentSource(transientCount.source),
        included: true,
      },
    ],
    decisions: [
      ...input.report.decisions,
      {
        segmentId: 'transientInstruction',
        action: 'include',
        reason: 'included for this provider request',
      },
    ],
  };
}

function isolatedSegmentSource(source: TokenCountSource): TokenCountSource {
  return source === 'exact' ? 'estimatedFallback' : source;
}

function countMessagesWithProfile(
  tokenizerRuntime: TokenizerRuntime,
  input: {
    readonly messages: readonly ProviderChatMessage[];
    readonly profile: TokenizerProfile;
  },
): Promise<TokenCountResult> {
  return tokenizerRuntime.countMessages({
    messages: input.messages,
    profile: input.profile,
  });
}

async function safeCountTextWithProfile(
  tokenizerRuntime: TokenizerRuntime,
  input: {
    readonly text: string;
    readonly profile: TokenizerProfile;
  },
): Promise<TokenCountResult | null> {
  try {
    return await tokenizerRuntime.countText({
      text: input.text,
      profile: input.profile,
    });
  } catch {
    try {
      return await createEstimatedTokenizerRuntime().countText({
        text: input.text,
        profile: input.profile,
      });
    } catch {
      return null;
    }
  }
}

async function runMemoryExtractionPolicySafely(
  memoryExtractionPolicy: MemoryExtractionPolicy | undefined,
  journal: Pick<JournalService, 'record'> | undefined,
  input: Parameters<MemoryExtractionPolicy['afterAssistantCompletion']>[0],
  trace?: {
    readonly recorder: MessageTraceRecorder;
    readonly repositories: Pick<Repositories, 'messageTraces'>;
  },
): Promise<void> {
  if (memoryExtractionPolicy === undefined) {
    return;
  }

  try {
    const result = await memoryExtractionPolicy.afterAssistantCompletion(input);

    if (trace !== undefined) {
      recordTraceMemoryExtractionResult(trace.recorder, {
        memoryEnabled: input.memoryEnabled,
        result,
      });
      await persistTraceSafely(trace.repositories, trace.recorder);
    }
  } catch (error) {
    if (trace !== undefined) {
      recordTraceMemoryExtractionError(trace.recorder, {
        memoryEnabled: input.memoryEnabled,
        error,
      });
      await persistTraceSafely(trace.repositories, trace.recorder);
    }

    await recordJournalSafely(journal, {
      level: 'warn',
      source: 'job',
      area: 'chat',
      event: 'chat.memory_extraction_policy.failed',
      message: 'Memory extraction policy failed after chat completion.',
      projectId: input.projectId,
      sessionId: input.sessionId,
      runId: input.runId,
      details: {
        projectId: input.projectId,
        sessionId: input.sessionId,
        runId: input.runId,
        userMessageId: input.userMessageId,
        assistantMessageId: input.assistantMessageId,
        memoryEnabled: input.memoryEnabled,
      },
      error: errorToJournalError(error),
    });
  }
}

function createRuntimeMemoryRetrievalBudget(
  contextBudget: ChatContextBudget,
  retrievalBudgetLevel: MemoryRetrievalBudgetLevel,
): MemoryRetrievalBudget {
  const multiplier = memoryBudgetLevelMultiplier(retrievalBudgetLevel);

  return {
    pinnedMemoryTokens: Math.floor(contextBudget.reservations.pinnedMemory * multiplier),
    relevantMemoryTokens: Math.floor(contextBudget.reservations.relevantMemory * multiplier),
    summaryTokens: Math.floor(contextBudget.reservations.activeSummary * multiplier),
    maxPinnedItems: 12,
    maxRelevantItems: memoryRelevantItemLimit(retrievalBudgetLevel),
  };
}

async function resolveReferencedFileIds(
  repositories: Repositories,
  projectId: string,
  fileIds: readonly string[] | undefined,
): Promise<string[]> {
  const referencedFileIds = normalizeReferencedFileIds(fileIds);

  for (const fileId of referencedFileIds) {
    const file = await repositories.files.getFile(fileId);

    if (file === null || file.project_id !== projectId) {
      throw new RangeError('Файл недоступен.');
    }
  }

  return referencedFileIds;
}

function normalizeReferencedFileIds(fileIds: readonly string[] | undefined): string[] {
  const referencedFileIds: string[] = [];
  const seen = new Set<string>();

  for (const fileId of fileIds ?? []) {
    if (seen.has(fileId)) {
      continue;
    }

    referencedFileIds.push(fileId);
    seen.add(fileId);
  }

  return referencedFileIds;
}

function optionalReferencedFileIds(referencedFileIds: readonly string[]): {
  readonly referencedFileIds?: readonly string[];
} {
  return referencedFileIds.length === 0 ? {} : { referencedFileIds };
}

function createEmptyRuntimeMemoryContext(budget: MemoryRetrievalBudget): RetrievedMemoryContext {
  return {
    pinnedItems: [],
    relevantItems: [],
    summary: null,
    pinnedMessage: null,
    relevantMessage: null,
    summaryMessage: null,
    messages: [],
    debug: {
      budget,
      selected: [],
      dropped: [],
      reranker: { configured: false, applied: false },
    },
  };
}

async function resolveProjectRerankerSelection(
  repositories: Repositories,
  project: ProjectRow,
): Promise<MemoryRerankerSelection | undefined> {
  const rerankerModelId = project.reranker_model_id ?? null;

  if (rerankerModelId === null || project.provider_id === null) {
    return undefined;
  }

  const model = await repositories.providers.getModel(rerankerModelId);

  if (
    model === null ||
    model.provider_id !== project.provider_id ||
    !modelSupportsRuntimeRerankerSelection(model)
  ) {
    return undefined;
  }

  return {
    modelId: model.id,
    providerModelId: model.provider_model_id,
    contextWindow: model.context_window,
    ...resolveRerankerRuntimeSettings(model.settings_json),
  };
}

function resolveRerankerRuntimeSettings(
  value: ProviderModelRow['settings_json'],
): Pick<MemoryRerankerSelection, 'endpoint' | 'apiKey' | 'model'> | Record<string, never> {
  const decoded = decodeJson<unknown>(value);

  if (
    decoded === null ||
    typeof decoded !== 'object' ||
    Array.isArray(decoded) ||
    !('reranker' in decoded)
  ) {
    return {};
  }

  const parsed = providerModelRerankerSettingsInputSchema.safeParse(
    (decoded as { readonly reranker?: unknown }).reranker,
  );

  if (!parsed.success) {
    return {};
  }

  return {
    endpoint: parsed.data.endpoint,
    apiKey: parsed.data.apiKey,
    model: parsed.data.model,
  };
}

function modelSupportsRuntimeRerankerSelection(model: ProviderModelRow): boolean {
  return (
    model.model_type === 'reranker' ||
    (model.model_type === 'embedding' &&
      looksLikeRerankerModel(model.provider_model_id, model.display_name, model.name))
  );
}

function recordTraceEdges(recorder: MessageTraceRecorder): void {
  recorder.addEdge('userInput', 'modelSelection');
  recorder.addEdge('modelSelection', 'fileRetrieval');
  recorder.addEdge('fileRetrieval', 'memoryRetrieval');
  recorder.addEdge('memoryRetrieval', 'contextAssembly');
  recorder.addEdge('contextAssembly', 'providerRequest');
}

function recordTraceUserInput(recorder: MessageTraceRecorder, userMessage: MessageRow): void {
  recorder.recordNode({
    id: 'userInput',
    kind: 'userInput',
    title: 'User input',
    status: 'success',
    details: {
      messageId: userMessage.id,
      role: userMessage.role,
      status: userMessage.status,
      orderIndex: userMessage.order_index,
      tokenCount: userMessage.token_count,
      contentLength: userMessage.content.length,
    },
  });
}

function recordTraceModelSelection(
  recorder: MessageTraceRecorder,
  input: {
    readonly contextBudget: ChatContextBudget;
    readonly modelSelection: AssistantResponsePlan['modelSelection'];
  },
): void {
  const { chatModel, provider, source } = input.modelSelection;

  recorder.recordNode({
    id: 'modelSelection',
    kind: 'modelSelection',
    title: 'Model selection',
    status: 'success',
    details: {
      providerId: provider.id,
      providerKind: provider.kind,
      modelId: chatModel.id,
      modelName: chatModel.display_name,
      providerModelId: chatModel.provider_model_id,
      modelSource: source,
      contextWindow: chatModel.context_window,
      contextWindowSource: input.contextBudget.contextWindowSource,
    },
  });
}

function recordTraceFileRetrieval(
  recorder: MessageTraceRecorder,
  input:
    | {
        readonly status: 'success';
        readonly fileContext: RetrievedFileContext;
        readonly referencedFileIds: readonly string[];
      }
    | {
        readonly status: 'skipped';
        readonly reason: string;
        readonly referencedFileIds: readonly string[];
      }
    | {
        readonly status: 'error';
        readonly error: unknown;
        readonly referencedFileIds: readonly string[];
      },
): void {
  if (input.status === 'success') {
    const chunks = input.fileContext.chunks.map(toTraceFileChunkRef);

    recorder.recordNode({
      id: 'fileRetrieval',
      kind: 'fileRetrieval',
      title: 'File retrieval',
      status: 'success',
      details: {
        attempted: true,
        chunkCount: chunks.length,
        referencedFileIds: input.referencedFileIds,
      },
      payload: {
        chunks,
      },
    });
    return;
  }

  if (input.status === 'error') {
    recorder.recordNode({
      id: 'fileRetrieval',
      kind: 'fileRetrieval',
      title: 'File retrieval',
      status: 'error',
      details: {
        attempted: true,
        referencedFileIds: input.referencedFileIds,
        error: errorToJournalError(input.error),
      },
    });
    return;
  }

  recorder.recordNode({
    id: 'fileRetrieval',
    kind: 'fileRetrieval',
    title: 'File retrieval',
    status: 'skipped',
    details: {
      attempted: false,
      reason: input.reason,
      referencedFileIds: input.referencedFileIds,
    },
  });
}

function recordTraceMemoryRetrieval(
  recorder: MessageTraceRecorder,
  input:
    | {
        readonly status: 'success' | 'skipped';
        readonly memoryContext: RetrievedMemoryContext;
        readonly contextBudget: ChatContextBudget;
        readonly enabled: boolean;
        readonly memoryFilters: ProjectMemoryFilters | null;
      }
    | {
        readonly status: 'skipped';
        readonly enabled: boolean;
        readonly memoryFilters: ProjectMemoryFilters | null;
        readonly reason: string;
      }
    | {
        readonly status: 'error';
        readonly enabled: boolean;
        readonly memoryFilters: ProjectMemoryFilters | null;
        readonly error: unknown;
      },
): void {
  if ('memoryContext' in input) {
    recorder.recordNode({
      id: 'memoryRetrieval',
      kind: 'memoryRetrieval',
      title: 'Memory retrieval',
      status: input.status,
      details: {
        enabled: input.enabled,
        pinnedCount: input.memoryContext.pinnedItems.length,
        relevantCount: input.memoryContext.relevantItems.length,
        summaryId: input.memoryContext.summary?.id ?? null,
        selectedCount: input.memoryContext.debug.selected.length,
        droppedCount: input.memoryContext.debug.dropped.length,
        reranker: toSafeMemoryRerankerDebug(input.memoryContext.debug.reranker),
        ...(input.memoryFilters === null ? {} : { filters: input.memoryFilters }),
      },
      payload: buildMemoryContextJournalPayload(input.memoryContext, input.contextBudget),
    });
    return;
  }

  if (input.status === 'error') {
    recorder.recordNode({
      id: 'memoryRetrieval',
      kind: 'memoryRetrieval',
      title: 'Memory retrieval',
      status: 'error',
      details: {
        enabled: input.enabled,
        ...(input.memoryFilters === null ? {} : { filters: input.memoryFilters }),
        error: errorToJournalError(input.error),
      },
    });
    return;
  }

  recorder.recordNode({
    id: 'memoryRetrieval',
    kind: 'memoryRetrieval',
    title: 'Memory retrieval',
    status: 'skipped',
    details: {
      enabled: input.enabled,
      reason: input.reason,
      ...(input.memoryFilters === null ? {} : { filters: input.memoryFilters }),
    },
  });
}

function recordTraceContextAssembly(
  recorder: MessageTraceRecorder,
  input: {
    readonly assemblyReport: ChatContextAssemblyReport;
    readonly modelSelection: AssistantResponsePlan['modelSelection'];
  },
): void {
  recorder.recordNode({
    id: 'contextAssembly',
    kind: 'contextAssembly',
    title: 'Context assembly',
    status: 'success',
    details: {
      modelId: input.modelSelection.chatModel.id,
      providerModelId: input.modelSelection.chatModel.provider_model_id,
      totalInputTokens: input.assemblyReport.totalInputTokens,
      inputBudget: input.assemblyReport.inputBudget,
      tokenizerSource: input.assemblyReport.source,
      segmentCount: input.assemblyReport.segments.length,
      decisionCount: input.assemblyReport.decisions.length,
    },
    payload: input.assemblyReport,
  });
}

function recordTraceProviderRequest(
  recorder: MessageTraceRecorder,
  input: {
    readonly messages: readonly ProviderChatMessage[];
    readonly modelSelection: AssistantResponsePlan['modelSelection'];
    readonly providerSettings: JsonValue;
    readonly runId: string;
  },
): void {
  const { chatModel, provider, source } = input.modelSelection;

  recorder.recordNode({
    id: 'providerRequest',
    kind: 'providerRequest',
    title: 'Provider request',
    status: 'success',
    details: {
      providerId: provider.id,
      providerKind: provider.kind,
      modelId: chatModel.id,
      modelName: chatModel.display_name,
      providerModelId: chatModel.provider_model_id,
      modelSource: source,
      messageCount: input.messages.length,
      runId: input.runId,
    },
    payload: {
      providerId: provider.id,
      providerKind: provider.kind,
      modelId: chatModel.id,
      modelName: chatModel.display_name,
      providerModelId: chatModel.provider_model_id,
      model: chatModel.provider_model_id,
      runId: input.runId,
      messages: input.messages,
      settings: redactProviderSettingsForTrace(input.providerSettings),
    },
  });
}

function recordTraceProviderResponse(
  recorder: MessageTraceRecorder,
  input: {
    readonly content: string;
    readonly memoryContext: RetrievedMemoryContext;
    readonly modelSelection: AssistantResponsePlan['modelSelection'];
    readonly runId: string;
  },
): void {
  recorder.addEdge('providerRequest', 'providerResponse');
  recorder.recordNode({
    id: 'providerResponse',
    kind: 'providerResponse',
    title: 'Provider response',
    status: 'success',
    details: {
      providerId: input.modelSelection.provider.id,
      providerKind: input.modelSelection.provider.kind,
      modelId: input.modelSelection.chatModel.id,
      modelName: input.modelSelection.chatModel.display_name,
      providerModelId: input.modelSelection.chatModel.provider_model_id,
      modelSource: input.modelSelection.source,
      contentLength: input.content.length,
      runId: input.runId,
    },
    payload: {
      content: sanitizeMemoryDerivedProviderText(input.content, input.memoryContext),
    },
  });
}

function recordTraceProviderError(
  recorder: MessageTraceRecorder,
  input: {
    readonly error: unknown;
    readonly partialContent: string;
    readonly memoryContext: RetrievedMemoryContext;
    readonly modelSelection: AssistantResponsePlan['modelSelection'];
    readonly runId: string;
  },
): void {
  recorder.addEdge('providerRequest', 'providerError');
  recorder.recordNode({
    id: 'providerError',
    kind: 'providerError',
    title: 'Provider error',
    status: 'error',
    details: {
      ...errorToJournalError(input.error, input.memoryContext),
      providerId: input.modelSelection.provider.id,
      providerKind: input.modelSelection.provider.kind,
      modelId: input.modelSelection.chatModel.id,
      modelName: input.modelSelection.chatModel.display_name,
      providerModelId: input.modelSelection.chatModel.provider_model_id,
      modelSource: input.modelSelection.source,
      runId: input.runId,
    },
    payload: {
      partialContent: sanitizeMemoryDerivedProviderText(input.partialContent, input.memoryContext),
    },
  });
}

function recordTraceMemoryExtractionStart(
  recorder: MessageTraceRecorder,
  memoryExtractionPolicy: MemoryExtractionPolicy | undefined,
  input: Parameters<MemoryExtractionPolicy['afterAssistantCompletion']>[0],
): void {
  recorder.addEdge('providerResponse', 'memoryExtraction');

  if (memoryExtractionPolicy === undefined) {
    recorder.recordNode({
      id: 'memoryExtraction',
      kind: 'memoryExtraction',
      title: 'Memory extraction',
      status: 'skipped',
      details: {
        policyConfigured: false,
        memoryEnabled: input.memoryEnabled,
        reason: 'policy-absent',
      },
    });
    return;
  }

  recorder.recordNode({
    id: 'memoryExtraction',
    kind: 'memoryExtraction',
    title: 'Memory extraction',
    status: input.memoryEnabled ? 'pending' : 'skipped',
    details: {
      policyConfigured: true,
      memoryEnabled: input.memoryEnabled,
      reason: input.memoryEnabled ? 'policy-called' : 'memory-disabled',
    },
  });
}

function recordTraceMemoryExtractionResult(
  recorder: MessageTraceRecorder,
  input: {
    readonly memoryEnabled: boolean;
    readonly result: Awaited<ReturnType<MemoryExtractionPolicy['afterAssistantCompletion']>>;
  },
): void {
  recorder.recordNode({
    id: 'memoryExtraction',
    kind: 'memoryExtraction',
    title: 'Memory extraction',
    status: input.result.status === 'enqueued' ? 'success' : 'skipped',
    details: {
      policyConfigured: true,
      memoryEnabled: input.memoryEnabled,
      resultStatus: input.result.status,
      ...(input.result.status === 'enqueued'
        ? { jobId: input.result.jobId }
        : { reason: input.result.reason }),
    },
  });
}

function recordTraceMemoryExtractionError(
  recorder: MessageTraceRecorder,
  input: {
    readonly memoryEnabled: boolean;
    readonly error: unknown;
  },
): void {
  recorder.recordNode({
    id: 'memoryExtraction',
    kind: 'memoryExtraction',
    title: 'Memory extraction',
    status: 'error',
    details: {
      policyConfigured: true,
      memoryEnabled: input.memoryEnabled,
      error: errorToJournalError(input.error),
    },
  });
}

async function persistTraceSafely(
  repositories: Pick<Repositories, 'messageTraces'>,
  recorder: MessageTraceRecorder,
): Promise<void> {
  const graph = recorder.graph();

  if (graph === null) {
    return;
  }

  try {
    await repositories.messageTraces.upsertTrace({
      projectId: graph.projectId,
      sessionId: graph.sessionId,
      assistantMessageId: graph.assistantMessageId,
      runId: graph.runId,
      graph: traceGraphToJson(graph),
    });
  } catch {
    // Trace persistence is diagnostic-only and must never affect chat behavior.
  }
}

function toTraceFileChunkRef(chunk: RetrievedFileContext['chunks'][number]) {
  return {
    fileId: chunk.fileId,
    originalName: chunk.originalName,
    chunkIndex: chunk.chunkIndex,
    score: chunk.score,
  };
}

async function recordJournalSafely(
  journal: Pick<JournalService, 'record'> | undefined,
  input: RecordJournalEntryInput,
): Promise<void> {
  if (!journal) {
    return;
  }

  try {
    await journal.record(input);
  } catch {
    // Runtime instrumentation must never break chat behavior.
  }
}

function redactMemoryContextMessages(
  messages: readonly ProviderChatMessage[],
  memoryContext: RetrievedMemoryContext,
): ProviderChatMessage[] {
  const memoryMessageContents = [
    memoryContext.pinnedMessage?.content,
    memoryContext.relevantMessage?.content,
    memoryContext.summaryMessage?.content,
  ].filter((content): content is string => content !== undefined && content.length > 0);

  return messages.map((message) =>
    isMemoryContextMessage(message, memoryMessageContents)
      ? { ...message, content: '[redacted:memory-context]' }
      : message,
  );
}

function redactFileContextMessages(
  messages: readonly ProviderChatMessage[],
  fileContext: RetrievedFileContext,
): ProviderChatMessage[] {
  const fileContextContent = fileContext.message?.content;

  if (fileContextContent === undefined || fileContextContent.length === 0) {
    return [...messages];
  }

  return messages.map((message) =>
    isFileContextMessage(message, fileContextContent)
      ? { ...message, content: '[redacted:file-context]' }
      : message,
  );
}

function isMemoryContextMessage(
  message: ProviderChatMessage,
  memoryMessageContents: readonly string[],
): boolean {
  if (message.role !== 'system') {
    return false;
  }

  return memoryMessageContents.some(
    (content) => content === message.content || content.startsWith(message.content),
  );
}

function isFileContextMessage(message: ProviderChatMessage, fileContextContent: string): boolean {
  if (message.role !== 'system') {
    return false;
  }

  return fileContextContent === message.content || fileContextContent.startsWith(message.content);
}

function buildMemoryContextJournalPayload(
  memoryContext: RetrievedMemoryContext,
  contextBudget: ChatContextBudget,
) {
  return {
    memoryContext: {
      pinned: memoryContext.pinnedItems.map(toJournalMemoryRef),
      relevant: memoryContext.relevantItems.map(toJournalMemoryRef),
      summary:
        memoryContext.summary === null
          ? null
          : {
              id: memoryContext.summary.id,
              kind: memoryContext.summary.kind,
              status: memoryContext.summary.status,
            },
      selected: memoryContext.debug.selected.map(toSafeMemoryRetrievalDecision),
      dropped: memoryContext.debug.dropped.map(toSafeMemoryRetrievalDecision),
      reranker: toSafeMemoryRerankerDebug(memoryContext.debug.reranker),
      budget: {
        contextWindow: contextBudget.contextWindow,
        contextWindowSource: contextBudget.contextWindowSource,
        inputBudget: contextBudget.inputBudget,
        outputHeadroom: contextBudget.outputHeadroom,
        reservations: contextBudget.reservations,
      },
    },
  };
}

function toSafeMemoryRerankerDebug(entry: MemoryRerankerDebug): MemoryRerankerDebug {
  if (!entry.configured) {
    return { configured: false, applied: false };
  }

  if (!entry.applied) {
    return {
      configured: true,
      applied: false,
      modelId: entry.modelId,
      ...(entry.reason === undefined ? {} : { reason: entry.reason }),
    };
  }

  return {
    configured: true,
    applied: true,
    modelId: entry.modelId,
  };
}

function toSafeMemoryRetrievalDecision(entry: MemoryRetrievalDecision): MemoryRetrievalDecision {
  return {
    id: entry.id,
    scopeType: entry.scopeType,
    type: entry.type,
    sourceType: entry.sourceType,
    reason: entry.reason,
    tokenEstimate: entry.tokenEstimate,
    ...(entry.score === undefined ? {} : { score: entry.score }),
    ...(entry.truncated === undefined ? {} : { truncated: entry.truncated }),
  };
}

function sanitizeMemoryDerivedProviderText(
  content: string,
  memoryContext: RetrievedMemoryContext,
): string {
  if (!hasRetrievedMemoryContext(memoryContext)) {
    return content;
  }

  return content === '' ? '' : MEMORY_DERIVED_CONTENT_REDACTION;
}

function hasRetrievedMemoryContext(memoryContext: RetrievedMemoryContext): boolean {
  return (
    memoryContext.pinnedItems.length > 0 ||
    memoryContext.relevantItems.length > 0 ||
    memoryContext.summary !== null
  );
}

function toJournalMemoryRef(item: RetrievedMemoryContext['pinnedItems'][number]) {
  return {
    id: item.id,
    scopeType: item.scope_type,
    type: item.type,
    sourceType: item.source_type,
    sourceMessageId: item.source_message_id,
    sourceFileId: item.source_file_id,
    pinned: item.pinned,
    priority: item.priority,
    confidence: item.confidence,
  };
}

function providerErrorToJournalDetails(
  error: ProviderError,
  memoryContext?: RetrievedMemoryContext,
): Record<string, unknown> {
  const shouldRedact = memoryContext !== undefined && hasRetrievedMemoryContext(memoryContext);

  return {
    code: error.code,
    message: shouldRedact ? MEMORY_DERIVED_CONTENT_REDACTION : error.message,
    retryable: error.retryable,
    status: error.status,
    details:
      shouldRedact && error.details !== undefined
        ? MEMORY_DERIVED_CONTENT_REDACTION
        : error.details,
  };
}

function errorToJournalError(
  error: unknown,
  memoryContext?: RetrievedMemoryContext,
): Record<string, unknown> {
  if (error instanceof ProviderError) {
    return providerErrorToJournalDetails(error, memoryContext);
  }

  if (error instanceof Error) {
    return {
      name: error.name,
      message:
        memoryContext === undefined
          ? error.message
          : sanitizeMemoryDerivedProviderText(error.message, memoryContext),
    };
  }

  return {
    message:
      memoryContext === undefined
        ? String(error)
        : sanitizeMemoryDerivedProviderText(String(error), memoryContext),
  };
}
