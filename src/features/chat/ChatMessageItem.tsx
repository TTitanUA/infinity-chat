import type { JSX } from 'react';
import { Copy, Pencil, RefreshCcw, Route, Trash2, Undo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { IconButton } from '@shared/ui';
import { formatMessageTime, type ChatMessage } from './chat-message-model';
import { isMessageTraceUiEnabled } from './MessageTraceDialog';
import styles from './ChatScreen.module.css';

export type MessageActions = {
  readonly onDeleteAssistant: (message: ChatMessage) => void;
  readonly onEditMessage: (message: ChatMessage) => void;
  readonly onOpenTrace: (message: ChatMessage) => void;
  readonly onRegenerateAssistant: (message: ChatMessage) => void;
  readonly onRollbackToUser: (message: ChatMessage) => void;
};

type ChatMessageItemProps = {
  readonly message: ChatMessage;
  readonly actions: MessageActions;
  readonly streaming: boolean;
  readonly highlighted?: boolean;
};

export function ChatMessageItem({
  actions,
  highlighted = false,
  message,
  streaming,
}: ChatMessageItemProps): JSX.Element {
  const { t } = useTranslation();
  const time = formatMessageTime(message.createdAt);
  const label = message.role === 'user' ? t('chat.userLabel') : t('chat.assistantLabel');
  const isAssistant = message.role === 'assistant';
  const canShowTraceAction = isAssistant && isMessageTraceUiEnabled();
  const roleClassName = isAssistant ? styles.messageAssistant : styles.messageUser;

  function copyMessage(): void {
    const writeText = navigator.clipboard?.writeText;

    if (typeof writeText !== 'function') {
      return;
    }

    try {
      void Promise.resolve(writeText.call(navigator.clipboard, message.content)).catch(
        () => undefined,
      );
    } catch {
      // Clipboard can be unavailable or denied in hardened renderer contexts.
    }
  }

  return (
    <article
      className={`${styles.message} ${roleClassName} ${highlighted ? styles.messageHighlighted : ''}`}
      tabIndex={0}
      aria-label={`${label}, ${time}`}
    >
      <header className={styles.messageHeader}>
        <span className={isAssistant ? styles.assistantDot : styles.userDot} aria-hidden="true" />
        <strong>{label}</strong>
        {time ? <time dateTime={message.createdAt}>{time}</time> : null}
        {streaming ? <span className={styles.streamingLabel}>{t('chat.streaming')}</span> : null}
      </header>
      <div className={styles.messageContent}>{message.content}</div>
      <div className={styles.messageActions}>
        {canShowTraceAction ? (
          <IconButton
            disabled={streaming}
            label={t('chat.traceMessage')}
            onClick={() => actions.onOpenTrace(message)}
          >
            <Route size={16} aria-hidden="true" />
          </IconButton>
        ) : null}
        <IconButton label={t('chat.copyMessage')} onClick={copyMessage}>
          <Copy size={16} aria-hidden="true" />
        </IconButton>
        {isAssistant ? (
          <>
            <IconButton
              disabled={streaming}
              label={t('chat.regenerateAssistant')}
              onClick={() => actions.onRegenerateAssistant(message)}
            >
              <RefreshCcw size={16} aria-hidden="true" />
            </IconButton>
            <IconButton
              disabled={streaming}
              label={t('chat.editMessage')}
              onClick={() => actions.onEditMessage(message)}
            >
              <Pencil size={16} aria-hidden="true" />
            </IconButton>
            <IconButton
              disabled={streaming}
              label={t('chat.deleteAssistant')}
              onClick={() => actions.onDeleteAssistant(message)}
              tone="danger"
            >
              <Trash2 size={16} aria-hidden="true" />
            </IconButton>
          </>
        ) : (
          <>
            <IconButton
              disabled={streaming}
              label={t('chat.editMessage')}
              onClick={() => actions.onEditMessage(message)}
            >
              <Pencil size={16} aria-hidden="true" />
            </IconButton>
            <IconButton
              disabled={streaming}
              label={t('chat.rollbackToMessage')}
              onClick={() => actions.onRollbackToUser(message)}
            >
              <Undo2 size={16} aria-hidden="true" />
            </IconButton>
          </>
        )}
      </div>
    </article>
  );
}
