import type { InfiniteData } from '@tanstack/react-query';
import type { IpcResponse } from '@shared/ipc';
import { mergeMessage, sortMessagesForDisplay, type ChatMessage } from './chat-message-model';

export type MessagePage = IpcResponse<'messages:listPage'>;
export type MessagePagesData = InfiniteData<MessagePage, number | undefined>;

export function flattenMessagePages(data: MessagePagesData | undefined): ChatMessage[] {
  const messages = data?.pages.flatMap((page) => page.messages) ?? [];
  const byId = new Map<string, ChatMessage>();

  for (const message of messages) {
    byId.set(message.id, message);
  }

  return sortMessagesForDisplay([...byId.values()]);
}

export function applyRollbackToMessagePages(
  data: MessagePagesData | undefined,
  input: {
    readonly targetUserMessageId: string;
    readonly content: string;
  },
): MessagePagesData | undefined {
  if (!data) {
    return data;
  }

  const messages = flattenMessagePages(data);
  const targetMessage = messages.find((message) => message.id === input.targetUserMessageId);

  if (!targetMessage) {
    return data;
  }

  const rolledBackMessages = messages
    .filter((message) => message.orderIndex <= targetMessage.orderIndex)
    .map((message) =>
      message.id === input.targetUserMessageId ? { ...message, content: input.content } : message,
    );

  return seedMessageWindow({
    messages: rolledBackMessages,
    pageInfo: {
      oldestOrderIndex: rolledBackMessages[0]?.orderIndex ?? null,
      newestOrderIndex: rolledBackMessages.at(-1)?.orderIndex ?? null,
      hasMoreBefore: data.pages.some((page) => page.pageInfo.hasMoreBefore),
      hasMoreAfter: false,
    },
  });
}

export function upsertMessageIntoPages(
  data: MessagePagesData | undefined,
  nextMessage: ChatMessage,
): MessagePagesData {
  if (!data || data.pages.length === 0) {
    return seedMessageWindow({
      messages: [nextMessage],
      pageInfo: {
        oldestOrderIndex: nextMessage.orderIndex,
        newestOrderIndex: nextMessage.orderIndex,
        hasMoreBefore: false,
        hasMoreAfter: false,
      },
    });
  }

  const existingMessageFound = data.pages.some((page) =>
    page.messages.some((message) => message.id === nextMessage.id),
  );

  if (existingMessageFound) {
    return {
      pageParams: data.pageParams,
      pages: data.pages.map((page) => {
        if (!page.messages.some((message) => message.id === nextMessage.id)) {
          return page;
        }

        const messages = mergeMessage(page.messages, nextMessage);

        return {
          ...page,
          messages,
          pageInfo: {
            ...page.pageInfo,
            oldestOrderIndex: messages[0]?.orderIndex ?? null,
            newestOrderIndex: messages.at(-1)?.orderIndex ?? null,
          },
        };
      }),
    };
  }

  const latestPage = data.pages[0];

  if (!latestPage) {
    return seedMessageWindow({
      messages: [nextMessage],
      pageInfo: {
        oldestOrderIndex: nextMessage.orderIndex,
        newestOrderIndex: nextMessage.orderIndex,
        hasMoreBefore: false,
        hasMoreAfter: false,
      },
    });
  }

  return {
    pageParams: data.pageParams,
    pages: [
      {
        ...latestPage,
        messages: mergeMessage(latestPage.messages, nextMessage),
        pageInfo: {
          ...latestPage.pageInfo,
          newestOrderIndex: Math.max(
            latestPage.pageInfo.newestOrderIndex ?? nextMessage.orderIndex,
            nextMessage.orderIndex,
          ),
        },
      },
      ...data.pages.slice(1),
    ],
  };
}

export function seedMessageWindow(page: MessagePage): MessagePagesData {
  return {
    pageParams: [undefined],
    pages: [page],
  };
}
