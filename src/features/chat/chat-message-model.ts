import type { ChatStreamEvent, IpcResponse } from '@shared/ipc';

export type ChatMessage = IpcResponse<'messages:listRecent'>[number];

type ChatStreamScope = {
  readonly projectId: string;
  readonly sessionId: string;
};

type MergeChatStreamEventResult = {
  readonly messages: readonly ChatMessage[];
  readonly completedStreamingMessageId?: string;
  readonly failedStreamingMessageId?: string | null;
  readonly startedStreamingMessageId?: string;
};

export function sortMessagesForDisplay(messages: readonly ChatMessage[]): ChatMessage[] {
  return [...messages].sort((left, right) => {
    const orderDifference = left.orderIndex - right.orderIndex;

    if (orderDifference !== 0) {
      return orderDifference;
    }

    return left.createdAt.localeCompare(right.createdAt);
  });
}

export function mergeMessage(
  messages: readonly ChatMessage[],
  nextMessage: ChatMessage,
): ChatMessage[] {
  const nextMessages = messages.some((message) => message.id === nextMessage.id)
    ? messages.map((message) => (message.id === nextMessage.id ? nextMessage : message))
    : [...messages, nextMessage];

  return sortMessagesForDisplay(nextMessages);
}

export function mergeChatStreamEvent(
  messages: readonly ChatMessage[],
  event: ChatStreamEvent,
  scope: ChatStreamScope,
): MergeChatStreamEventResult {
  if (event.projectId !== scope.projectId || event.sessionId !== scope.sessionId) {
    return { messages };
  }

  if (event.type === 'started') {
    return {
      messages: mergeMessage(mergeMessage(messages, event.userMessage), event.assistantMessage),
      startedStreamingMessageId: event.assistantMessage.id,
    };
  }

  if (event.type === 'delta') {
    const assistantMessage = messages.find((message) => message.id === event.assistantMessageId);

    if (!assistantMessage) {
      return { messages };
    }

    return {
      messages: sortMessagesForDisplay(
        messages.map((message) =>
          message.id === event.assistantMessageId
            ? { ...message, content: event.content, status: 'streaming' }
            : message,
        ),
      ),
    };
  }

  if (event.type === 'completed') {
    return {
      messages: mergeMessage(messages, event.assistantMessage),
      completedStreamingMessageId: event.assistantMessage.id,
    };
  }

  if (!event.assistantMessageId) {
    return {
      messages,
      failedStreamingMessageId: event.assistantMessageId,
    };
  }

  const assistantMessage = messages.find((message) => message.id === event.assistantMessageId);

  if (!assistantMessage) {
    return {
      messages,
      failedStreamingMessageId: event.assistantMessageId,
    };
  }

  return {
    messages: sortMessagesForDisplay(
      messages.map((message) =>
        message.id === event.assistantMessageId ? { ...message, status: 'error' } : message,
      ),
    ),
    failedStreamingMessageId: event.assistantMessageId,
  };
}

export function formatMessageTime(timestamp: string): string {
  const date = new Date(timestamp);

  if (Number.isNaN(date.getTime())) {
    return '';
  }

  return new Intl.DateTimeFormat('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Kiev',
  }).format(date);
}
