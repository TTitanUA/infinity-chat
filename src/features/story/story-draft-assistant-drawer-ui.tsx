import type { JSX } from 'react';
import { LoaderCircle, RefreshCcw } from 'lucide-react';
import { Button, IconButton } from '@shared/ui';
import { StoryDraftAssistantQuickActions } from './StoryDraftAssistantQuickActions';
import type { DraftQuickAction } from './story-draft-assistant-quick-actions-model';
import {
  getMessageRoleLabel,
  type DraftAssistantMessage,
  type DraftQuickActionId,
} from './story-draft-assistant-drawer-model';
import { parseDraftPatchToolCall } from './story-draft-assistant-tools';
import styles from './StoryDraftAssistantDrawer.module.css';

export type StoryDraftAssistantLoadStatus = 'error' | 'loaded' | 'loading';

type StoryDraftAssistantMessageListProps = {
  readonly assistantSessionReady: boolean;
  readonly clearRequested: boolean;
  readonly isRegenerating: boolean;
  readonly isSending: boolean;
  readonly latestAssistantMessageId: string | null;
  readonly loadStatus: StoryDraftAssistantLoadStatus;
  readonly messages: readonly DraftAssistantMessage[];
  readonly onClearCancel: () => void;
  readonly onClearConfirm: () => void;
  readonly onQuickActionRun: (action: DraftQuickAction) => void;
  readonly onRegenerate: (message: DraftAssistantMessage) => void;
  readonly quickActionRunning: DraftQuickActionId | null;
  readonly requestPending: boolean;
};

export function StoryDraftAssistantMessageList({
  assistantSessionReady,
  clearRequested,
  isRegenerating,
  isSending,
  latestAssistantMessageId,
  loadStatus,
  messages,
  onClearCancel,
  onClearConfirm,
  onQuickActionRun,
  onRegenerate,
  quickActionRunning,
  requestPending,
}: StoryDraftAssistantMessageListProps): JSX.Element {
  const quickActionsDisabled = loadStatus !== 'loaded' || !assistantSessionReady || requestPending;
  const isThinking = isSending || isRegenerating || quickActionRunning !== null;

  return (
    <div className={styles.messageList} aria-live="polite">
      <StoryDraftAssistantQuickActions disabled={quickActionsDisabled} onRun={onQuickActionRun} />
      {loadStatus === 'loading' ? <p className={styles.emptyAssistant}>Загружаем...</p> : null}
      {loadStatus === 'error' ? (
        <p className={styles.emptyAssistant}>Не удалось открыть ассистента.</p>
      ) : null}
      {loadStatus === 'loaded' && messages.length === 0 && !requestPending ? (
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
          <StoryDraftAssistantMessageContent message={message} />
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

function StoryDraftAssistantMessageContent({
  message,
}: {
  readonly message: DraftAssistantMessage;
}): JSX.Element {
  if (message.role === 'assistant') {
    const toolCall = parseDraftPatchToolCall(message.content);

    if (toolCall !== null) {
      return (
        <div className={styles.toolProposal}>
          <p>{toolCall.summary}</p>
          <span>Предложены правки в канвасе.</span>
        </div>
      );
    }
  }

  return <p>{message.content}</p>;
}
