import {
  createEstimatedTokenizerRuntime,
  type TokenCountResult,
  type TokenizerProfile,
  type TokenizerRuntime,
} from '@main/chat/tokenizer-runtime';
import { decodeJson } from '@main/db/json';
import type { MessageRow } from '@main/db/schema';
import { ProviderError, providerErrorToUserFacing } from '@main/providers/provider-errors';
import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import type { IpcResponse, JsonValue, UserFacingErrorCode } from '@shared/ipc';
import { mapMessage } from '../services/mappers';

type ConversationMessageDto = IpcResponse<'messages:append'>;
type ConversationUserFacingError = {
  readonly code: UserFacingErrorCode;
  readonly message: string;
  readonly fieldErrors?: { readonly path: string; readonly message: string }[];
};
type ReadonlyUserFacingError = {
  readonly code: UserFacingErrorCode;
  readonly message: string;
  readonly fieldErrors?: readonly { readonly path: string; readonly message: string }[];
};

export type CompletedContentValidationError = ReadonlyUserFacingError;

export class ConversationContentValidationError extends Error {
  readonly userFacing: CompletedContentValidationError;

  constructor(userFacing: CompletedContentValidationError) {
    super(userFacing.message);
    this.name = 'ConversationContentValidationError';
    this.userFacing = userFacing;
  }
}

export type ConversationStreamEvent =
  | {
      readonly type: 'started';
      readonly runId: string;
      readonly projectId: string;
      readonly sessionId: string;
      readonly userMessage: ConversationMessageDto;
      readonly assistantMessage: ConversationMessageDto;
    }
  | {
      readonly type: 'delta';
      readonly runId: string;
      readonly projectId: string;
      readonly sessionId: string;
      readonly assistantMessageId: string;
      readonly delta: string;
      readonly content: string;
    }
  | {
      readonly type: 'completed';
      readonly runId: string;
      readonly projectId: string;
      readonly sessionId: string;
      readonly assistantMessage: ConversationMessageDto;
    }
  | {
      readonly type: 'failed';
      readonly runId: string;
      readonly projectId: string;
      readonly sessionId: string;
      readonly assistantMessageId: string | null;
      readonly error: ConversationUserFacingError;
    };

type ConversationRunnerMessagesRepository = {
  readonly updateMessage: (input: {
    readonly id: string;
    readonly content?: string;
    readonly status?: MessageRow['status'];
    readonly metadata?: unknown;
    readonly tokenCount?: number | null;
  }) => Promise<MessageRow>;
};

type ProviderConversationInput = {
  readonly providerId: string;
  readonly model: string;
  readonly messages: readonly ProviderChatMessage[];
  readonly settings: JsonValue;
};

type ProviderErrorHookInput = {
  readonly error: ConversationUserFacingError;
  readonly partialContent: string;
  readonly streamError: unknown;
};

export type RunProviderConversationInput = {
  readonly repositories: {
    readonly messages: ConversationRunnerMessagesRepository;
  };
  readonly adapter: ProviderAdapter;
  readonly runId: string;
  readonly userMessage: MessageRow;
  readonly assistantMessage: MessageRow;
  readonly providerInput: ProviderConversationInput;
  readonly tokenizerRuntime: TokenizerRuntime;
  readonly tokenizerProfile: TokenizerProfile;
  readonly emit: (event: ConversationStreamEvent) => void;
  // Сигнал отмены: прокидывается в streamChat → fetch к модели. При обрыве стрим прозы прерывается;
  // вызывающий код решает, как откатить (история истории — полный откат хода).
  readonly signal?: AbortSignal;
  readonly emitStarted?: boolean;
  readonly onProviderResponse?: (input: {
    readonly content: string;
    readonly assistantMessage: MessageRow;
  }) => Promise<void> | void;
  readonly onProviderError?: (input: ProviderErrorHookInput) => Promise<void> | void;
  readonly validateCompletedContent?: (
    content: string,
  ) => CompletedContentValidationError | null | undefined;
};

export type RunProviderConversationResult = {
  readonly runId: string;
  readonly userMessage: ConversationMessageDto;
  readonly assistantMessage: ConversationMessageDto;
};

export async function runProviderConversation(
  input: RunProviderConversationInput,
): Promise<RunProviderConversationResult> {
  const {
    adapter,
    assistantMessage: assistantStreamingMessage,
    emit,
    providerInput,
    repositories,
    runId,
    tokenizerProfile,
    tokenizerRuntime,
    userMessage,
  } = input;
  const projectId = assistantStreamingMessage.project_id;
  const sessionId = assistantStreamingMessage.session_id;
  const assistantMessageId = assistantStreamingMessage.id;
  let content = '';

  if (input.emitStarted !== false) {
    emit({
      type: 'started',
      runId,
      projectId,
      sessionId,
      userMessage: mapMessage(userMessage),
      assistantMessage: mapMessage(assistantStreamingMessage),
    });
  }

  try {
    for await (const event of adapter.streamChat({
      ...providerInput,
      signal: input.signal ?? new AbortController().signal,
    })) {
      if (event.type !== 'delta') {
        continue;
      }

      content += event.delta;
      emit({
        type: 'delta',
        runId,
        projectId,
        sessionId,
        assistantMessageId,
        delta: event.delta,
        content,
      });
    }

    const validationError = input.validateCompletedContent?.(content);
    if (validationError !== null && validationError !== undefined) {
      throw new ConversationContentValidationError(validationError);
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
      projectId,
      sessionId,
      assistantMessage: mapMessage(assistantMessage),
    });

    await callHookSafely(input.onProviderResponse, { content, assistantMessage });

    return {
      runId,
      userMessage: mapMessage(userMessage),
      assistantMessage: mapMessage(assistantMessage),
    };
  } catch (error) {
    // Отмена хода (signal оборван): это не ошибка модели — не помечаем сообщение failed и не шлём
    // 'failed'. Вызывающий код (история истории) сам откатит недописанный ход.
    if (input.signal?.aborted === true) {
      throw error;
    }

    const streamError = conversationErrorToStreamError(error);

    await repositories.messages.updateMessage({
      id: assistantMessageId,
      content,
      status: 'error',
      metadata: {
        ...readMessageMetadata(assistantStreamingMessage),
        runId,
        error: streamError,
      },
    });

    await callHookSafely(input.onProviderError, {
      error: streamError,
      partialContent: content,
      streamError: error,
    });

    emit({
      type: 'failed',
      runId,
      projectId,
      sessionId,
      assistantMessageId,
      error: streamError,
    });

    throw error;
  }
}

async function callHookSafely<T>(
  hook: ((input: T) => Promise<void> | void) | undefined,
  input: T,
): Promise<void> {
  try {
    await hook?.(input);
  } catch {
    // Runner hooks are compatibility/instrumentation hooks and must not change stream lifecycle.
  }
}

function readMessageMetadata(message: MessageRow): Record<string, unknown> {
  const metadata = decodeJson<unknown>(message.metadata_json);

  if (!isRecord(metadata)) {
    return {};
  }

  return metadata;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function conversationErrorToStreamError(error: unknown): ConversationUserFacingError {
  const userFacing: ReadonlyUserFacingError =
    error instanceof ConversationContentValidationError
      ? error.userFacing
      : error instanceof ProviderError
        ? providerErrorToUserFacing(error)
        : { code: 'unavailable', message: 'Не удалось получить ответ провайдера.' };

  return {
    code: userFacing.code,
    message: userFacing.message,
    ...(userFacing.fieldErrors === undefined
      ? {}
      : {
          fieldErrors: userFacing.fieldErrors.map((fieldError) => ({
            path: fieldError.path,
            message: fieldError.message,
          })),
        }),
  };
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
