import type { JSX } from 'react';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { ChatMessage } from './chat-message-model';
import { ChatMessageItem, type MessageActions } from './ChatMessageItem';
import { selectIsMessageStreaming, useChatUiStore } from './state';
import styles from './ChatScreen.module.css';

type VirtualizedMessageListProps = {
  readonly highlightedMessageId: string | null;
  readonly messages: readonly ChatMessage[];
  readonly onLoadOlder: () => void;
  readonly canLoadOlder: boolean;
  readonly loadingOlder: boolean;
  readonly sessionId: string;
  readonly jumpToMessageId: string | null;
  readonly messageActions: MessageActions;
  readonly onJumpHandled: () => void;
};

export function VirtualizedMessageList({
  highlightedMessageId,
  messages,
  onLoadOlder,
  canLoadOlder,
  loadingOlder,
  sessionId,
  jumpToMessageId,
  messageActions,
  onJumpHandled,
}: VirtualizedMessageListProps): JSX.Element {
  const parentRef = useRef<HTMLDivElement>(null);
  const initialScrollDoneRef = useRef(false);
  const previousLastMessageSignatureRef = useRef<string | null>(null);
  const shouldStickToBottomRef = useRef(true);
  // TanStack Virtual intentionally returns imperative methods; keep the compiler opt-out local.
  // eslint-disable-next-line react-hooks/incompatible-library
  const rowVirtualizer = useVirtualizer({
    count: messages.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 132,
    getItemKey: (index) => messages[index]?.id ?? index,
    initialRect: { width: 800, height: 640 },
    measureElement: (element) =>
      element.getBoundingClientRect().height || element.scrollHeight || 132,
    observeElementRect: (instance, callback) => {
      const element = instance.scrollElement;

      if (!element || !('getBoundingClientRect' in element)) {
        return undefined;
      }

      const reportRect = (): void => {
        const rect = element.getBoundingClientRect();

        callback({
          width: rect.width || 800,
          height: rect.height || 640,
        });
      };
      const elementWindow = element.ownerDocument.defaultView;
      const observer =
        elementWindow?.ResizeObserver === undefined
          ? null
          : new elementWindow.ResizeObserver(reportRect);

      reportRect();
      observer?.observe(element, { box: 'border-box' });

      return () => observer?.disconnect();
    },
    overscan: 8,
  });
  const virtualItems = rowVirtualizer.getVirtualItems();
  const totalSize = rowVirtualizer.getTotalSize();
  const firstVirtualIndex = virtualItems[0]?.index;
  const jumpIndex = useMemo(
    () => messages.findIndex((message) => message.id === jumpToMessageId),
    [jumpToMessageId, messages],
  );
  const lastMessageSignature = useMemo(() => {
    const lastMessage = messages.at(-1);

    if (!lastMessage) {
      return null;
    }

    return `${lastMessage.id}:${lastMessage.status}:${lastMessage.content}`;
  }, [messages]);
  const scrollToBottom = useCallback((): void => {
    if (messages.length === 0) {
      return;
    }

    const element = parentRef.current;

    if (!element) {
      rowVirtualizer.scrollToIndex(messages.length - 1, { align: 'end' });
      return;
    }

    scrollElementTo(element, getBottomScrollTop(element, totalSize));
    shouldStickToBottomRef.current = true;
  }, [messages.length, rowVirtualizer, totalSize]);
  const updateStickToBottom = useCallback((): void => {
    const element = parentRef.current;

    if (!element) {
      shouldStickToBottomRef.current = true;
      return;
    }

    shouldStickToBottomRef.current = isNearBottom(element, totalSize);
  }, [totalSize]);

  useEffect(() => {
    if (
      firstVirtualIndex !== undefined &&
      firstVirtualIndex <= 3 &&
      canLoadOlder &&
      !loadingOlder
    ) {
      onLoadOlder();
    }
  }, [canLoadOlder, firstVirtualIndex, loadingOlder, onLoadOlder]);

  useEffect(() => {
    if (initialScrollDoneRef.current || messages.length === 0 || jumpToMessageId !== null) {
      return;
    }

    scrollToBottom();
    previousLastMessageSignatureRef.current = lastMessageSignature;
    initialScrollDoneRef.current = true;
  }, [jumpToMessageId, lastMessageSignature, messages.length, scrollToBottom]);

  useEffect(() => {
    if (
      !initialScrollDoneRef.current ||
      jumpToMessageId !== null ||
      lastMessageSignature === null
    ) {
      return;
    }

    const previousLastMessageSignature = previousLastMessageSignatureRef.current;
    previousLastMessageSignatureRef.current = lastMessageSignature;

    if (
      previousLastMessageSignature === null ||
      previousLastMessageSignature === lastMessageSignature ||
      !shouldStickToBottomRef.current
    ) {
      return;
    }

    scrollToBottom();
  }, [jumpToMessageId, lastMessageSignature, scrollToBottom]);

  useEffect(() => {
    if (jumpIndex === -1 || jumpToMessageId === null) {
      return;
    }

    shouldStickToBottomRef.current = false;
    rowVirtualizer.scrollToIndex(jumpIndex, { align: 'center' });
    onJumpHandled();
  }, [jumpIndex, jumpToMessageId, onJumpHandled, rowVirtualizer]);

  return (
    <div
      ref={parentRef}
      className={styles.messageList}
      data-testid="virtualized-message-list"
      onScroll={updateStickToBottom}
    >
      <div
        className={styles.virtualMessageStack}
        data-testid="virtualized-message-spacer"
        style={{ height: totalSize }}
      >
        {virtualItems.map((virtualRow) => {
          const message = messages[virtualRow.index];

          if (!message) {
            return null;
          }

          return (
            <div
              key={virtualRow.key}
              ref={rowVirtualizer.measureElement}
              className={styles.virtualMessageRow}
              data-index={virtualRow.index}
              style={{ transform: `translateY(${virtualRow.start}px)` }}
            >
              <ConnectedVirtualMessageItem
                highlighted={message.id === highlightedMessageId}
                messageActions={messageActions}
                message={message}
                sessionId={sessionId}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

type ConnectedVirtualMessageItemProps = {
  readonly highlighted: boolean;
  readonly messageActions: MessageActions;
  readonly message: ChatMessage;
  readonly sessionId: string;
};

function ConnectedVirtualMessageItem({
  highlighted,
  messageActions,
  message,
  sessionId,
}: ConnectedVirtualMessageItemProps): JSX.Element {
  const hasLocalStreamingMarker = useChatUiStore(selectIsMessageStreaming(sessionId, message.id));
  const streaming = message.status === 'streaming' || hasLocalStreamingMarker;

  return (
    <ChatMessageItem
      actions={messageActions}
      highlighted={highlighted}
      message={message}
      streaming={streaming}
    />
  );
}

function getBottomScrollTop(element: HTMLElement, virtualTotalSize: number): number {
  const viewportHeight = element.clientHeight || element.getBoundingClientRect().height || 640;
  const scrollableHeight = Math.max(element.scrollHeight, virtualTotalSize);

  return Math.max(scrollableHeight - viewportHeight, 0);
}

function scrollElementTo(element: HTMLElement, top: number): void {
  if (typeof element.scrollTo === 'function') {
    element.scrollTo({
      top,
      behavior: 'auto',
    });
    return;
  }

  element.scrollTop = top;
}

function isNearBottom(element: HTMLElement, virtualTotalSize: number): boolean {
  const viewportHeight = element.clientHeight || element.getBoundingClientRect().height || 640;
  const scrollableHeight = Math.max(element.scrollHeight, virtualTotalSize);
  const distanceToBottom = scrollableHeight - viewportHeight - element.scrollTop;

  return distanceToBottom <= 96;
}
