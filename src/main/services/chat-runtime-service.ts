import { assembleChatContextWithReport, type ChatContextAssemblyReport } from '@main/chat';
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
import {
  ipcContracts,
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
};

type AssistantResponsePlan = {
  readonly modelSelection: NonNullable<Awaited<ReturnType<typeof resolveRuntimeChatModel>>>;
  readonly contextBudget: ChatContextBudget;
  readonly memorySettings: ReturnType<typeof parseMemorySettings>;
  readonly memoryRetrievalBudget: MemoryRetrievalBudget;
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
  const responsePlan =
    input.responsePlan ??
    (await resolveAssistantResponsePlan({
      repositories,
      project,
      session,
    }));
  const { contextBudget, memorySettings, memoryRetrievalBudget, modelSelection } = responsePlan;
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
  let content = '';
  let memoryContext: RetrievedMemoryContext =
    createEmptyRuntimeMemoryContext(memoryRetrievalBudget);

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
    const recentMessages = await repositories.messages.listRecentMessages(session.id, 50);
    let fileContext: RetrievedFileContext = { chunks: [], message: null };
    let fileContextAttempted = false;
    const memoryEnabled = isProjectMemoryEnabled(project.settings_json);
    const memoryFilters = getProjectMemoryFilters(project.settings_json);
    const rerankerSelection = await resolveProjectRerankerSelection(repositories, project);

    if (contextDependencies.fileContextRetriever !== undefined) {
      try {
        fileContext = await contextDependencies.fileContextRetriever.retrieve({
          projectId: project.id,
          sessionId: session.id,
          query: userMessage.content,
          ...optionalReferencedFileIds(referencedFileIds),
        });
        fileContextAttempted = true;
      } catch (error) {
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
    }

    if (contextDependencies.memoryContextRetriever !== undefined) {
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

    const providerSettings = decodeJson<JsonValue>(provider.settings_json);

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
        messages: redactMemoryContextMessages(messages, memoryContext),
        settings: providerSettings,
      },
    });

    for await (const event of adapter.streamChat({
      providerId: provider.id,
      model: chatModel.provider_model_id,
      messages,
      settings: providerSettings,
      signal: new AbortController().signal,
    })) {
      if (event.type === 'delta') {
        content += event.delta;
        emit({
          type: 'delta',
          runId,
          projectId: project.id,
          sessionId: session.id,
          assistantMessageId,
          delta: event.delta,
          content,
        });
      }
    }

    const assistantTokenCount = await safeCountTextWithProfile(tokenizerRuntime, {
      text: content,
      profile: tokenizerProfile,
    });
    const assistantMessage = await repositories.messages.updateMessage({
      id: assistantMessageId,
      content,
      status: 'complete',
      tokenCount: assistantTokenCount?.tokens ?? null,
    });

    emit({
      type: 'completed',
      runId,
      projectId: project.id,
      sessionId: session.id,
      assistantMessage: mapMessage(assistantMessage),
    });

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

    void runMemoryExtractionPolicySafely(contextDependencies.memoryExtractionPolicy, journal, {
      projectId: project.id,
      sessionId: session.id,
      runId,
      userMessageId: userMessage.id,
      assistantMessageId: assistantMessage.id,
      memoryEnabled: memoryEnabled && memorySettings.automaticExtractionEnabled,
    });

    return {
      runId,
      userMessage: mapMessage(userMessage),
      assistantMessage: mapMessage(assistantMessage),
    };
  } catch (error) {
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
      content,
      status: 'error',
      metadata: { runId, error: streamError },
    });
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
        partialContent: sanitizeMemoryDerivedProviderText(content, memoryContext),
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
}): Promise<AssistantResponsePlan> {
  const modelSelection = await resolveRuntimeChatModel(input);

  if (!modelSelection) {
    throw new RangeError('Для проекта не выбрана модель чата.');
  }

  const contextBudget = createChatContextBudget({
    contextWindow: modelSelection.chatModel.context_window,
  });
  const memorySettings = parseMemorySettings(await input.repositories.appSettings.get('memorySettings'));
  const memoryRetrievalBudget = createRuntimeMemoryRetrievalBudget(
    contextBudget,
    memorySettings.retrievalBudgetLevel,
  );

  return {
    modelSelection,
    contextBudget,
    memorySettings,
    memoryRetrievalBudget,
  };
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
): Promise<void> {
  if (memoryExtractionPolicy === undefined) {
    return;
  }

  try {
    await memoryExtractionPolicy.afterAssistantCompletion(input);
  } catch (error) {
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
  };
}

function modelSupportsRuntimeRerankerSelection(model: ProviderModelRow): boolean {
  return (
    model.model_type === 'reranker' ||
    (model.model_type === 'embedding' &&
      looksLikeRerankerModel(model.provider_model_id, model.display_name, model.name))
  );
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
