import { assembleChatContextV0 } from '@main/chat';
import { createId } from '@main/db/ids';
import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import { ProviderError, providerErrorToUserFacing } from '@main/providers/provider-errors';
import {
  ipcContracts,
  type ChatStreamEvent,
  type IpcRequest,
  type IpcResponse,
  type JsonValue,
  type UserFacingError,
} from '@shared/ipc';
import { mapMessage } from './mappers';

export type ChatRuntimeEventEmitter = (event: ChatStreamEvent) => void;

export type ChatRuntimeService = {
  sendMessage(
    input: IpcRequest<'chatRuntime:sendMessage'>,
    emit: ChatRuntimeEventEmitter,
  ): Promise<IpcResponse<'chatRuntime:sendMessage'>>;
};

export function createChatRuntimeService(
  repositories: Repositories,
  adapterRegistry: ProviderAdapterRegistry,
): ChatRuntimeService {
  function isDbTrue(value: unknown): boolean {
    return value === true || value === 1;
  }

  return {
    async sendMessage(input, emit) {
      const parsed = ipcContracts['chatRuntime:sendMessage'].input.parse(input);
      const project = await repositories.projects.getProject(parsed.projectId);
      const session = await repositories.sessions.getSession(parsed.sessionId);

      if (!project || !session || session.project_id !== project.id) {
        throw new RangeError('Проект или сессия недоступны.');
      }

      if (!project.provider_id || !project.chat_model_id) {
        throw new RangeError('Для проекта не выбрана модель чата.');
      }

      const provider = await repositories.providers.getProvider(project.provider_id);
      const models = await repositories.providers.listModels(provider?.id ?? '');
      const chatModel = models.find((model) => model.id === project.chat_model_id);

      if (
        !provider ||
        !isDbTrue(provider.enabled) ||
        !chatModel ||
        chatModel.model_type !== 'chat'
      ) {
        throw new RangeError('Выбранная модель чата недоступна.');
      }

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
            modelName: chatModel.name,
          },
        },
      );
      const assistantMessageId = assistantStreamingMessage.id;
      let content = '';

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
        const messages = assembleChatContextV0({
          project,
          session,
          recentMessages,
        });

        for await (const event of adapter.streamChat({
          providerId: provider.id,
          model: chatModel.name,
          messages,
          settings: decodeJson<JsonValue>(provider.settings_json),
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

        throw error;
      }
    },
  };
}
