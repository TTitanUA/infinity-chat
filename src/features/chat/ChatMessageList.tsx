import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';
import type { IpcResponse, UserFacingError } from '@shared/ipc';
import { StatusChip } from '@shared/ui';
import { sortMessagesForDisplay } from './chat-message-model';
import type { MessageActions } from './ChatMessageItem';
import { VirtualizedMessageList } from './VirtualizedMessageList';
import styles from './ChatScreen.module.css';

type ChatMessageListProps = {
  readonly messages: readonly IpcResponse<'messages:listRecent'>[number][];
  readonly isLoading: boolean;
  readonly error: UserFacingError | null;
  readonly sessionId: string;
  readonly canLoadOlder: boolean;
  readonly highlightedMessageId: string | null;
  readonly jumpToMessageId: string | null;
  readonly loadingOlder: boolean;
  readonly messageActions: MessageActions;
  readonly onJumpHandled: () => void;
  readonly onLoadOlder: () => void;
};

export function ChatMessageList({
  messages,
  isLoading,
  error,
  sessionId,
  canLoadOlder,
  highlightedMessageId,
  jumpToMessageId,
  loadingOlder,
  messageActions,
  onJumpHandled,
  onLoadOlder,
}: ChatMessageListProps): JSX.Element {
  const { t } = useTranslation();
  const sortedMessages = sortMessagesForDisplay(messages);

  if (isLoading && sortedMessages.length === 0) {
    return (
      <div className={styles.quietState} role="status">
        {t('chat.loadingHistory')}
      </div>
    );
  }

  if (error && sortedMessages.length === 0) {
    return (
      <div className={styles.quietState}>
        <StatusChip dotLabel={error.message} tone="warning">
          {error.message}
        </StatusChip>
      </div>
    );
  }

  if (sortedMessages.length === 0) {
    return (
      <div className={styles.emptyState}>
        <h1>{t('chat.emptyTitle')}</h1>
        <p>{t('chat.emptyDescription')}</p>
      </div>
    );
  }

  return (
    <>
      <VirtualizedMessageList
        canLoadOlder={canLoadOlder}
        highlightedMessageId={highlightedMessageId}
        jumpToMessageId={jumpToMessageId}
        loadingOlder={loadingOlder}
        messageActions={messageActions}
        messages={sortedMessages}
        onJumpHandled={onJumpHandled}
        onLoadOlder={onLoadOlder}
        sessionId={sessionId}
      />
      {error ? (
        <div className={styles.inlineMessageStatus}>
          <StatusChip dotLabel={error.message} tone="warning">
            {error.message}
          </StatusChip>
        </div>
      ) : null}
    </>
  );
}
