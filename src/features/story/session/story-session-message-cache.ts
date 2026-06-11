import {
  flattenMessagePages,
  seedMessageWindow,
  upsertMessageIntoPages,
  type MessagePagesData,
} from '@features/chat/chat-message-pages';
import type { ChatMessage } from '@features/chat/chat-message-model';
import type { IpcResponse } from '@shared/ipc';

type StoryRuntimeTurnResult = Pick<
  IpcResponse<'storyRuntime:sendTurn'>,
  'assistantMessage' | 'userMessage'
>;

export function upsertStoryRuntimeTurnMessages(
  current: MessagePagesData | undefined,
  result: StoryRuntimeTurnResult,
): MessagePagesData {
  return upsertMessageIntoPages(
    upsertMessageIntoPages(current, result.userMessage),
    result.assistantMessage,
  );
}

export function replaceStoryRuntimeTurnBranch(
  current: MessagePagesData | undefined,
  result: StoryRuntimeTurnResult,
): MessagePagesData {
  const keptMessages = flattenMessagePages(current).filter(
    (message) => message.orderIndex < result.userMessage.orderIndex,
  );
  const messages = [...keptMessages, result.userMessage, result.assistantMessage];

  return seedMessageWindow({
    messages,
    pageInfo: {
      oldestOrderIndex: messages[0]?.orderIndex ?? null,
      newestOrderIndex: messages.at(-1)?.orderIndex ?? null,
      hasMoreBefore: current?.pages.some((page) => page.pageInfo.hasMoreBefore) ?? false,
      hasMoreAfter: false,
    },
  });
}

export function upsertStoryRuntimeAssistantMessage(
  current: MessagePagesData | undefined,
  assistantMessage: ChatMessage,
): MessagePagesData {
  return upsertMessageIntoPages(current, assistantMessage);
}

export function upsertExistingStoryRuntimeMessage(
  current: MessagePagesData | undefined,
  nextMessage: ChatMessage,
): MessagePagesData | undefined {
  return current?.pages.some((page) =>
    page.messages.some((message) => message.id === nextMessage.id),
  )
    ? upsertMessageIntoPages(current, nextMessage)
    : current;
}
