import type { JSX } from 'react';
import { Copy, ThumbsDown, ThumbsUp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { IpcResponse } from '@shared/ipc';
import { IconButton } from '@shared/ui';
import { formatMessageTime } from './chat-message-model';
import styles from './ChatScreen.module.css';

type ChatMessageItemProps = {
  readonly message: IpcResponse<'messages:listRecent'>[number];
  readonly streaming: boolean;
};

export function ChatMessageItem({ message, streaming }: ChatMessageItemProps): JSX.Element {
  const { t } = useTranslation();
  const time = formatMessageTime(message.createdAt);
  const label = message.role === 'user' ? t('chat.userLabel') : t('chat.assistantLabel');
  const isAssistant = message.role === 'assistant';

  function copyMessage(): void {
    void navigator.clipboard?.writeText(message.content);
  }

  return (
    <article className={styles.message} tabIndex={0} aria-label={`${label}, ${time}`}>
      <header className={styles.messageHeader}>
        <span className={isAssistant ? styles.assistantDot : styles.userDot} aria-hidden="true" />
        <strong>{label}</strong>
        {time ? <time dateTime={message.createdAt}>{time}</time> : null}
        {streaming ? <span className={styles.streamingLabel}>{t('chat.streaming')}</span> : null}
      </header>
      <div className={styles.messageContent}>{message.content}</div>
      <div className={styles.messageActions}>
        <IconButton label={t('chat.copyMessage')} onClick={copyMessage}>
          <Copy size={16} aria-hidden="true" />
        </IconButton>
        {isAssistant ? (
          <>
            <IconButton label={t('chat.positiveFeedback')}>
              <ThumbsUp size={16} aria-hidden="true" />
            </IconButton>
            <IconButton label={t('chat.negativeFeedback')}>
              <ThumbsDown size={16} aria-hidden="true" />
            </IconButton>
          </>
        ) : null}
      </div>
    </article>
  );
}
