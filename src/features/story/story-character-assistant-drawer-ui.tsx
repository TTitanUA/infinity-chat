import type { JSX } from 'react';
import { LoaderCircle, RefreshCcw } from 'lucide-react';
import { Button, IconButton } from '@shared/ui';
import {
  getAssistantProfileLabel,
  getMessageRoleLabel,
  parseEntityProfilePatchToolCall,
  type CharacterAssistantMessage,
  type EntityAssistantKind,
  type LoadStatus,
} from './story-character-assistant-drawer-model';
import styles from './StoryDraftAssistantDrawer.module.css';

type StoryCharacterAssistantMessageListProps = {
  readonly assistantKind: EntityAssistantKind;
  readonly clearRequested: boolean;
  readonly isRegenerating: boolean;
  readonly isSending: boolean;
  readonly latestAssistantMessageId: string | null;
  readonly loadStatus: LoadStatus;
  readonly messages: readonly CharacterAssistantMessage[];
  readonly onClearCancel: () => void;
  readonly onClearConfirm: () => void;
  readonly onRegenerate: (message: CharacterAssistantMessage) => void;
  readonly requestPending: boolean;
};

export function StoryCharacterAssistantMessageList({
  assistantKind,
  clearRequested,
  isRegenerating,
  isSending,
  latestAssistantMessageId,
  loadStatus,
  messages,
  onClearCancel,
  onClearConfirm,
  onRegenerate,
  requestPending,
}: StoryCharacterAssistantMessageListProps): JSX.Element {
  const isThinking = isSending || isRegenerating;

  return (
    <div className={styles.messageList} aria-live="polite">
      {loadStatus === 'loading' ? <p className={styles.emptyAssistant}>Загружаем...</p> : null}
      {loadStatus === 'error' ? (
        <p className={styles.emptyAssistant}>Не удалось открыть ассистента.</p>
      ) : null}
      {loadStatus === 'loaded' && messages.length === 0 && !isSending && !isRegenerating ? (
        <p className={styles.emptyAssistant}>История диалога пуста.</p>
      ) : null}
      {clearRequested ? (
        <article className={styles.clearConfirm}>
          <p>Очистить историю ассистента?</p>
          <div className={styles.clearActions}>
            <Button disabled={requestPending} onClick={onClearCancel} type="button" variant="ghost">
              Отмена
            </Button>
            <Button
              disabled={requestPending}
              onClick={onClearConfirm}
              type="button"
              variant="secondary"
            >
              Очистить
            </Button>
          </div>
        </article>
      ) : null}
      {messages.map((message) => (
        <article className={styles.chatMessage} data-role={message.role} key={message.id}>
          <strong>{getMessageRoleLabel(message.role)}</strong>
          <StoryCharacterAssistantMessageContent assistantKind={assistantKind} message={message} />
          {message.role === 'assistant' && latestAssistantMessageId === message.id ? (
            <div className={styles.messageActions}>
              <IconButton
                disabled={requestPending}
                label="Перегенерировать ответ"
                onClick={() => onRegenerate(message)}
              >
                <RefreshCcw size={15} aria-hidden="true" />
              </IconButton>
            </div>
          ) : null}
        </article>
      ))}
      {isThinking ? (
        <article className={styles.pendingMessage} role="status">
          <LoaderCircle size={16} aria-hidden="true" />
          <span>Ассистент думает...</span>
        </article>
      ) : null}
    </div>
  );
}

function StoryCharacterAssistantMessageContent({
  assistantKind,
  message,
}: {
  readonly assistantKind: EntityAssistantKind;
  readonly message: CharacterAssistantMessage;
}): JSX.Element {
  if (message.role === 'assistant') {
    const toolCall = parseEntityProfilePatchToolCall(assistantKind, message.content);

    if (toolCall !== null) {
      return (
        <div className={styles.toolProposal}>
          <p>{toolCall.summary}</p>
          <span>Предложены правки в профиле {getAssistantProfileLabel(assistantKind)}.</span>
        </div>
      );
    }
  }

  return <p>{message.content}</p>;
}
