import { useEffect } from 'react';
import type { QueryClient, QueryKey } from '@tanstack/react-query';
import {
  flattenMessagePages,
  seedMessageWindow,
  type MessagePagesData,
} from '@features/chat/chat-message-pages';
import { mergeChatStreamEvent } from '@features/chat/chat-message-model';
import type { StoryStreamEvent } from '@shared/ipc';

export function useStorySessionStreamMessages(input: {
  readonly onFinalEvent: (event: StoryStreamEvent) => void;
  readonly projectId: string;
  readonly queryClient: QueryClient;
  readonly queryKey: QueryKey;
  readonly sessionId: string;
}): void {
  const { onFinalEvent, projectId, queryClient, queryKey, sessionId } = input;

  useEffect(() => {
    return window.infinity.storyRuntime.onStreamEvent((event: StoryStreamEvent) => {
      const current = queryClient.getQueryData<MessagePagesData>(queryKey);
      const currentMessages = flattenMessagePages(current);
      const result = mergeChatStreamEvent(currentMessages, event, { projectId, sessionId });

      if (result.messages === currentMessages) {
        return;
      }

      queryClient.setQueryData<MessagePagesData>(
        queryKey,
        seedMessageWindow({
          messages: [...result.messages],
          pageInfo: {
            oldestOrderIndex: result.messages[0]?.orderIndex ?? null,
            newestOrderIndex: result.messages.at(-1)?.orderIndex ?? null,
            hasMoreBefore: current?.pages.some((page) => page.pageInfo.hasMoreBefore) ?? false,
            hasMoreAfter: current?.pages.some((page) => page.pageInfo.hasMoreAfter) ?? false,
          },
        }),
      );

      if (event.type === 'completed' || event.type === 'failed') {
        onFinalEvent(event);
      }
    });
  }, [onFinalEvent, projectId, queryClient, queryKey, sessionId]);
}
