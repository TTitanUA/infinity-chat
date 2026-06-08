import type { FormEventHandler, JSX } from 'react';
import { Bot, LoaderCircle, Send, SlidersHorizontal, X } from 'lucide-react';
import { ComposerBase, IconButton, StatusChip } from '@shared/ui';
import {
  getMessageRoleLabel,
  type LoadStatus,
  type ParametersAssistantMessage,
} from './story-parameters-assistant-drawer-model';
import { parseStoryParametersPatchToolCall } from './story-parameters-assistant-tools';
import styles from './StoryDraftAssistantDrawer.module.css';

type StoryParametersAssistantDrawerViewProps = {
  readonly assistantInput: string;
  readonly canSend: boolean;
  readonly isSending: boolean;
  readonly loadStatus: LoadStatus;
  readonly messages: readonly ParametersAssistantMessage[];
  readonly modelPill: {
    readonly ariaLabel: string;
    readonly modelLabel: string;
  };
  readonly onAssistantInputChange: (value: string) => void;
  readonly onClose: () => void;
  readonly onOpenSettings: () => void;
  readonly onSubmit: FormEventHandler<HTMLFormElement>;
  readonly runtimeError: string | null;
  readonly settingsOpen: boolean;
};

type StoryParametersAssistantMessageListProps = {
  readonly isSending: boolean;
  readonly loadStatus: LoadStatus;
  readonly messages: readonly ParametersAssistantMessage[];
};

export function StoryParametersAssistantDrawerView({
  assistantInput,
  canSend,
  isSending,
  loadStatus,
  messages,
  modelPill,
  onAssistantInputChange,
  onClose,
  onOpenSettings,
  onSubmit,
  runtimeError,
  settingsOpen,
}: StoryParametersAssistantDrawerViewProps): JSX.Element {
  return (
    <aside
      aria-label="AI ассистент"
      className={`${styles.drawer} ${styles.drawerCompact}`}
      role="complementary"
    >
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.kicker}>
            <Bot size={15} aria-hidden="true" />
            Story parameters
          </span>
          <h2>AI ассистент</h2>
        </div>
        <div className={styles.headerActions}>
          <IconButton label="Закрыть AI ассистент" onClick={onClose}>
            <X size={17} aria-hidden="true" />
          </IconButton>
        </div>
      </header>

      <StoryParametersAssistantMessageList
        isSending={isSending}
        loadStatus={loadStatus}
        messages={messages}
      />

      <form className={styles.composerForm} onSubmit={onSubmit}>
        {runtimeError ? (
          <StatusChip dotLabel={runtimeError} role="alert" tone="warning">
            {runtimeError}
          </StatusChip>
        ) : null}
        <ComposerBase
          aria-label="Сообщение ассистенту"
          className={styles.composerInput}
          disabled={loadStatus !== 'loaded' || isSending}
          onChange={(event) => onAssistantInputChange(event.target.value)}
          placeholder="Вытащи параметры из черновика"
          surfaceClassName={styles.composerSurface}
          trailingActionsClassName={styles.composerTrailingActions}
          value={assistantInput}
          leadingActions={
            <button
              aria-expanded={settingsOpen}
              aria-label={modelPill.ariaLabel}
              className={`${styles.modelPill} ${styles.modelPillInteractive}`}
              disabled={loadStatus !== 'loaded'}
              onClick={onOpenSettings}
              type="button"
            >
              <SlidersHorizontal size={15} aria-hidden="true" />
              <span>{modelPill.modelLabel}</span>
            </button>
          }
          trailingActions={
            <IconButton disabled={!canSend} label="Отправить" type="submit">
              <Send size={17} aria-hidden="true" />
            </IconButton>
          }
        />
      </form>
    </aside>
  );
}

export function StoryParametersAssistantMessageList({
  isSending,
  loadStatus,
  messages,
}: StoryParametersAssistantMessageListProps): JSX.Element {
  return (
    <div className={styles.messageList} aria-live="polite">
      {loadStatus === 'loading' ? <p className={styles.emptyAssistant}>Загружаем...</p> : null}
      {loadStatus === 'error' ? (
        <p className={styles.emptyAssistant}>Не удалось открыть ассистента.</p>
      ) : null}
      {loadStatus === 'loaded' && messages.length === 0 && !isSending ? (
        <p className={styles.emptyAssistant}>История диалога пуста.</p>
      ) : null}
      {messages.map((message) => (
        <article className={styles.chatMessage} data-role={message.role} key={message.id}>
          <strong>{getMessageRoleLabel(message.role)}</strong>
          <StoryParametersAssistantMessageContent message={message} />
        </article>
      ))}
      {isSending ? (
        <article className={styles.pendingMessage} role="status">
          <LoaderCircle size={16} aria-hidden="true" />
          <span>Ассистент думает...</span>
        </article>
      ) : null}
    </div>
  );
}

function StoryParametersAssistantMessageContent({
  message,
}: {
  readonly message: ParametersAssistantMessage;
}): JSX.Element {
  if (message.role === 'assistant') {
    const toolCall = parseStoryParametersPatchToolCall(message.content);

    if (toolCall !== null) {
      return (
        <div className={styles.toolProposal}>
          <p>{toolCall.summary}</p>
          <span>Предложены параметры истории.</span>
        </div>
      );
    }
  }

  return <p>{message.content}</p>;
}
