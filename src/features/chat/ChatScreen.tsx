import type { JSX } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { ChatStreamEvent, IpcResponse, UserFacingError } from '@shared/ipc';
import { chatQueryKeys } from './chat-query-keys';
import { ChatComposer } from './ChatComposer';
import { ChatMessageList } from './ChatMessageList';
import type { ChatMessage } from './chat-message-model';
import { mergeChatStreamEvent, mergeMessage } from './chat-message-model';
import { useChatUiStore } from './state';
import styles from './ChatScreen.module.css';

type ChatScreenProps = {
  readonly projectId: string;
  readonly sessionId: string;
};

type MessageList = IpcResponse<'messages:listRecent'>;

export function ChatScreen({ projectId, sessionId }: ChatScreenProps): JSX.Element {
  return (
    <ChatScreenBody key={`${projectId}:${sessionId}`} projectId={projectId} sessionId={sessionId} />
  );
}

function ChatScreenBody({ projectId, sessionId }: ChatScreenProps): JSX.Element {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const clearDraft = useChatUiStore((state) => state.clearDraft);
  const clearMessageStreaming = useChatUiStore((state) => state.clearMessageStreaming);
  const markMessageStreaming = useChatUiStore((state) => state.markMessageStreaming);
  const [runtimeError, setRuntimeError] = useState<UserFacingError | null>(null);
  const queryKey = useMemo(() => chatQueryKeys.sessionMessages(sessionId), [sessionId]);

  const messagesQuery = useQuery({
    queryKey,
    queryFn: async () => {
      const history = await window.infinity.messages.listRecent({ sessionId, limit: 50 });
      const current = queryClient.getQueryData<MessageList>(queryKey) ?? [];
      const historyMessageIds = new Set(history.map((historyMessage) => historyMessage.id));
      const activeStreamingRows = getActiveStreamingRows({
        current,
        excludedMessageIds: historyMessageIds,
        projectId,
        sessionId,
      });

      clearCanonicalStreamingMarkers({ history, sessionId });

      return activeStreamingRows.reduce<MessageList>(
        (messages, streamingMessage) => mergeMessage(messages, streamingMessage),
        history,
      );
    },
  });

  const sendMutation = useMutation({
    mutationFn: (content: string) =>
      window.infinity.chatRuntime.sendMessage({
        projectId,
        sessionId,
        content,
      }),
    onError: (error) => {
      setRuntimeError(toUserFacingError(error, t('chat.sendError')));
    },
    onSuccess: (result) => {
      queryClient.setQueryData<MessageList>(queryKey, (current = []) =>
        mergeMessage(mergeMessage(current, result.userMessage), result.assistantMessage),
      );
      clearMessageStreaming(sessionId, result.assistantMessage.id);
    },
  });

  useEffect(() => {
    return window.infinity.chatRuntime.onStreamEvent((event: ChatStreamEvent) => {
      const current = queryClient.getQueryData<MessageList>(queryKey) ?? [];
      const result = mergeChatStreamEvent(current, event, { projectId, sessionId });

      if (result.messages !== current) {
        queryClient.setQueryData<MessageList>(queryKey, [...result.messages]);
      }

      if (result.startedStreamingMessageId) {
        markMessageStreaming(sessionId, result.startedStreamingMessageId);
      }

      if (result.completedStreamingMessageId) {
        clearMessageStreaming(sessionId, result.completedStreamingMessageId);
      }

      if (result.failedStreamingMessageId) {
        clearMessageStreaming(sessionId, result.failedStreamingMessageId);
      }

      if (event.type === 'failed' && event.projectId === projectId && event.sessionId === sessionId) {
        setRuntimeError(toStableUserFacingError(event.error));
      }
    });
  }, [clearMessageStreaming, markMessageStreaming, projectId, queryClient, queryKey, sessionId]);

  function handleSend(content: string): void {
    const trimmedContent = content.trim();

    if (!trimmedContent || sendMutation.isPending) {
      return;
    }

    setRuntimeError(null);
    clearDraft(sessionId);
    sendMutation.mutate(trimmedContent);
  }

  return (
    <section className={styles.screen} aria-labelledby="chat-screen-title">
      <h1 id="chat-screen-title" className={styles.screenTitle}>
        {t('routes.session.title')}
      </h1>
      <ChatMessageList
        error={runtimeError ?? toQueryError(messagesQuery.error, t('chat.historyLoadError'))}
        isLoading={messagesQuery.isLoading}
        messages={messagesQuery.data ?? []}
        sessionId={sessionId}
      />
      <ChatComposer disabled={sendMutation.isPending} onSend={handleSend} sessionId={sessionId} />
    </section>
  );
}

function toQueryError(error: unknown, fallback: string): UserFacingError | null {
  if (!error) {
    return null;
  }

  return toUserFacingError(error, fallback);
}

function toUserFacingError(error: unknown, fallback: string): UserFacingError {
  if (
    typeof error === 'object' &&
    error !== null &&
    'userFacing' in error &&
    typeof error.userFacing === 'object' &&
    error.userFacing !== null &&
    'message' in error.userFacing &&
    typeof error.userFacing.message === 'string'
  ) {
    return error.userFacing as UserFacingError;
  }

  return {
    code: 'internal',
    message: fallback,
  };
}

function toStableUserFacingError(
  error: Extract<ChatStreamEvent, { type: 'failed' }>['error'],
): UserFacingError {
  if (error.fieldErrors === undefined) {
    return {
      code: error.code,
      message: error.message,
    };
  }

  return {
    code: error.code,
    message: error.message,
    fieldErrors: error.fieldErrors,
  };
}

function getActiveStreamingRows({
  current,
  excludedMessageIds,
  projectId,
  sessionId,
}: {
  readonly current: readonly ChatMessage[];
  readonly excludedMessageIds: ReadonlySet<string>;
  readonly projectId: string;
  readonly sessionId: string;
}): ChatMessage[] {
  const streamingMessageIds =
    useChatUiStore.getState().streamingMessageIdsBySessionId[sessionId] ?? [];

  return current.filter(
    (message) =>
      message.projectId === projectId &&
      message.sessionId === sessionId &&
      message.status === 'streaming' &&
      !excludedMessageIds.has(message.id) &&
      streamingMessageIds.includes(message.id),
  );
}

function clearCanonicalStreamingMarkers({
  history,
  sessionId,
}: {
  readonly history: readonly ChatMessage[];
  readonly sessionId: string;
}): void {
  const { clearMessageStreaming } = useChatUiStore.getState();

  for (const message of history) {
    if (message.status !== 'streaming') {
      clearMessageStreaming(sessionId, message.id);
    }
  }
}
