import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';
import type { IpcResponse, UserFacingError } from '@shared/ipc';
import { StatusChip } from '@shared/ui';
import { sortMessagesForDisplay } from './chat-message-model';
import { ChatMessageItem } from './ChatMessageItem';
import { selectIsMessageStreaming, useChatUiStore } from './state';
import styles from './ChatScreen.module.css';

type ChatMessageListProps = {
  readonly messages: readonly IpcResponse<'messages:listRecent'>[number][];
  readonly isLoading: boolean;
  readonly error: UserFacingError | null;
  readonly sessionId: string;
};

export function ChatMessageList({
  messages,
  isLoading,
  error,
  sessionId,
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
    <div className={styles.messageList} aria-live="polite">
      <div className={styles.messageStack}>
        {sortedMessages.map((message) => (
          <ConnectedMessageItem key={message.id} message={message} sessionId={sessionId} />
        ))}
        {error ? (
          <StatusChip dotLabel={error.message} tone="warning">
            {error.message}
          </StatusChip>
        ) : null}
      </div>
    </div>
  );
}

type ConnectedMessageItemProps = {
  readonly message: IpcResponse<'messages:listRecent'>[number];
  readonly sessionId: string;
};

function ConnectedMessageItem({ message, sessionId }: ConnectedMessageItemProps): JSX.Element {
  const streaming = useChatUiStore(selectIsMessageStreaming(sessionId, message.id));

  return <ChatMessageItem message={message} streaming={streaming} />;
}
