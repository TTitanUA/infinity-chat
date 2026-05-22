import { assembleChatContextV0 } from '@main/chat';
import { createId } from '@main/db/ids';
import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type { ProviderModelRow, ProviderRow } from '@main/db/schema';
import type { JournalService, RecordJournalEntryInput } from '@main/observability/journal-service';
import {
  getProjectMemoryFilters,
  isProjectMemoryEnabled,
  type ProjectMemoryFilters,
} from '@main/projects/project-configuration';
import type { RetrievedFileContext } from '@main/chat/file-context-retriever';
import type { RetrievedMemoryContext } from '@main/chat/memory-context-retriever';
import type { MemoryExtractionPolicy } from '@main/memory/memory-extraction-policy';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import { ProviderError, providerErrorToUserFacing } from '@main/providers/provider-errors';
import type { ProviderChatMessage } from '@main/providers/types';
import {
  ipcContracts,
  type ChatStreamEvent,
  type IpcRequest,
  type IpcResponse,
  type JsonValue,
  type UserFacingError,
} from '@shared/ipc';
import { mapMessage } from './mappers';

const DEFAULT_MODELS_KEY = 'defaultModels';
const MEMORY_DERIVED_CONTENT_REDACTION = '[redacted:memory-derived-content]';

export type ChatRuntimeEventEmitter = (event: ChatStreamEvent) => void;

export type ChatRuntimeService = {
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
    }) => Promise<RetrievedFileContext>;
  };
  readonly memoryContextRetriever?: {
    readonly retrieve: (input: {
      readonly projectId: string;
      readonly sessionId: string;
      readonly query: string;
      readonly enabled: boolean;
      readonly filters?: ProjectMemoryFilters;
    }) => Promise<RetrievedMemoryContext>;
  };
  readonly memoryExtractionPolicy?: MemoryExtractionPolicy;
};

export function createChatRuntimeService(
  repositories: Repositories,
  adapterRegistry: ProviderAdapterRegistry,
  journal?: Pick<JournalService, 'record'>,
  contextDependencies: ChatRuntimeContextDependencies = {},
): ChatRuntimeService {
  return {
    async sendMessage(input, emit) {
      const parsed = ipcContracts['chatRuntime:sendMessage'].input.parse(input);
      const project = await repositories.projects.getProject(parsed.projectId);
      const session = await repositories.sessions.getSession(parsed.sessionId);

      if (!project || !session || session.project_id !== project.id) {
        throw new RangeError('Проект или сессия недоступны.');
      }

      const modelSelection = await resolveRuntimeChatModel(repositories, {
        chatModelId: project.chat_model_id,
        providerId: project.provider_id,
      });

      if (!modelSelection) {
        throw new RangeError('Для проекта не выбрана модель чата.');
      }

      const { provider, chatModel } = modelSelection;

      const runId = createId();
      const userMessage = await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: parsed.content,
        status: 'complete',
        metadata: { runId },
      });
      const assistantStreamingMessage = await repositories.messages.createStreamingAssistantMessage(
        {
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
        },
      );
      const assistantMessageId = assistantStreamingMessage.id;
      let content = '';
      let memoryContext: RetrievedMemoryContext = {
        pinnedItems: [],
        relevantItems: [],
        summary: null,
        pinnedMessage: null,
        relevantMessage: null,
        summaryMessage: null,
        messages: [],
        debug: {
          budget: {
            pinnedMemoryTokens: 1200,
            relevantMemoryTokens: 280,
            summaryTokens: 1500,
            maxPinnedItems: 12,
            maxRelevantItems: 6,
          },
          selected: [],
          dropped: [],
          reranker: { configured: false, applied: false },
        },
      };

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

        if (contextDependencies.fileContextRetriever !== undefined) {
          try {
            fileContext = await contextDependencies.fileContextRetriever.retrieve({
              projectId: project.id,
              sessionId: session.id,
              query: parsed.content,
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
              query: parsed.content,
              enabled: memoryEnabled,
              ...(memoryFilters === null ? {} : { filters: memoryFilters }),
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
              payload: buildMemoryContextJournalPayload(memoryContext),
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

        const messages = assembleChatContextV0({
          project,
          session,
          pinnedMemoryContextMessage: memoryContext.pinnedMessage,
          relevantMemoryContextMessage: memoryContext.relevantMessage,
          summaryContextMessage: memoryContext.summaryMessage,
          fileContextMessage: fileContext.message,
          recentMessages,
        });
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

        const assistantMessage = await repositories.messages.updateMessage({
          id: assistantMessageId,
          content,
          status: 'complete',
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
          memoryEnabled,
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
    },
  };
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

type RuntimeChatModelSelection = {
  readonly provider: ProviderRow;
  readonly chatModel: ProviderModelRow;
};

async function resolveRuntimeChatModel(
  repositories: Repositories,
  projectSelection: {
    readonly providerId: string | null;
    readonly chatModelId: string | null;
  },
): Promise<RuntimeChatModelSelection | null> {
  if (projectSelection.providerId !== null || projectSelection.chatModelId !== null) {
    if (projectSelection.providerId === null || projectSelection.chatModelId === null) {
      throw new RangeError('Для проекта не выбрана модель чата.');
    }

    return getAvailableChatModelOrThrow(
      repositories,
      projectSelection.providerId,
      projectSelection.chatModelId,
    );
  }

  const appSelection = await repositories.appSettings.get<unknown>(DEFAULT_MODELS_KEY);

  if (appSelection === null) {
    return null;
  }

  const parsed = ipcContracts['models:getDefaultSelection'].output.parse(appSelection);

  if (parsed.providerId === null || parsed.chatModelId === null) {
    return null;
  }

  return getAvailableDefaultChatModel(repositories, parsed.providerId, parsed.chatModelId);
}

async function getAvailableChatModelOrThrow(
  repositories: Repositories,
  providerId: string,
  chatModelId: string,
): Promise<RuntimeChatModelSelection> {
  const selection = await getAvailableDefaultChatModel(repositories, providerId, chatModelId);

  if (selection === null) {
    throw new RangeError('Выбранная модель чата недоступна.');
  }

  return selection;
}

async function getAvailableDefaultChatModel(
  repositories: Repositories,
  providerId: string,
  chatModelId: string,
): Promise<RuntimeChatModelSelection | null> {
  const provider = await repositories.providers.getProvider(providerId);
  const models = await repositories.providers.listModels(provider?.id ?? '');
  const chatModel = models.find((model) => model.id === chatModelId);

  if (!provider || !isDbTrue(provider.enabled) || !chatModel || chatModel.model_type !== 'chat') {
    return null;
  }

  return { provider, chatModel };
}

function isDbTrue(value: unknown): boolean {
  return value === true || value === 1;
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
  const memoryMessages = new Set(
    [
      memoryContext.pinnedMessage,
      memoryContext.relevantMessage,
      memoryContext.summaryMessage,
    ].filter((message): message is ProviderChatMessage => message !== null),
  );

  return messages.map((message) =>
    memoryMessages.has(message) ? { ...message, content: '[redacted:memory-context]' } : message,
  );
}

function buildMemoryContextJournalPayload(memoryContext: RetrievedMemoryContext) {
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
    },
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
