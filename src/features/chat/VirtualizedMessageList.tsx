import type { JSX } from 'react';
import { useEffect, useMemo, useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { ChatMessage } from './chat-message-model';
import { ChatMessageItem } from './ChatMessageItem';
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
  onJumpHandled,
}: VirtualizedMessageListProps): JSX.Element {
  const parentRef = useRef<HTMLDivElement>(null);
  const initialScrollDoneRef = useRef(false);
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
  const firstVirtualIndex = virtualItems[0]?.index;
  const jumpIndex = useMemo(
    () => messages.findIndex((message) => message.id === jumpToMessageId),
    [jumpToMessageId, messages],
  );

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

    rowVirtualizer.scrollToIndex(messages.length - 1, { align: 'end' });
    initialScrollDoneRef.current = true;
  }, [jumpToMessageId, messages.length, rowVirtualizer]);

  useEffect(() => {
    if (jumpIndex === -1 || jumpToMessageId === null) {
      return;
    }

    rowVirtualizer.scrollToIndex(jumpIndex, { align: 'center' });
    onJumpHandled();
  }, [jumpIndex, jumpToMessageId, onJumpHandled, rowVirtualizer]);

  return (
    <div ref={parentRef} className={styles.messageList} data-testid="virtualized-message-list">
      <div
        className={styles.virtualMessageStack}
        data-testid="virtualized-message-spacer"
        style={{ height: rowVirtualizer.getTotalSize() }}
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
  readonly message: ChatMessage;
  readonly sessionId: string;
};

function ConnectedVirtualMessageItem({
  highlighted,
  message,
  sessionId,
}: ConnectedVirtualMessageItemProps): JSX.Element {
  const streaming = useChatUiStore(selectIsMessageStreaming(sessionId, message.id));

  return <ChatMessageItem highlighted={highlighted} message={message} streaming={streaming} />;
}
