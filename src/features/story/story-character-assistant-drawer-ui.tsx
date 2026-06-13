import type { FormEventHandler, JSX } from 'react';
import { Bot, LoaderCircle, RefreshCcw, Send, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { Button, ComposerBase, IconButton, StatusChip } from '@shared/ui';
import {
  getAssistantProfileLabel,
  getMessageRoleLabel,
  parseEntityAgentPatchToolCall,
  parseEntityProfilePatchToolCall,
  type CharacterAssistantMessage,
  type EntityAssistantKind,
  type LoadStatus,
} from './story-character-assistant-drawer-model';
import styles from './StoryDraftAssistantDrawer.module.css';

export type ProfileProposalMessageStatus = 'available' | 'empty';

type StoryCharacterAssistantDrawerViewProps = {
  readonly assistantInput: string;
  readonly assistantKind: EntityAssistantKind;
  readonly assistantKicker: string;
  readonly assistantSessionReady: boolean;
  readonly canSend: boolean;
  readonly clearRequested: boolean;
  readonly isRegenerating: boolean;
  readonly isSending: boolean;
  readonly latestAssistantMessageId: string | null;
  readonly loadStatus: LoadStatus;
  readonly messages: readonly CharacterAssistantMessage[];
  readonly modelPill: {
    readonly ariaLabel: string;
    readonly modelLabel: string;
  };
  readonly onAssistantInputChange: (value: string) => void;
  readonly onClearCancel: () => void;
  readonly onClearConfirm: () => void;
  readonly onClose: () => void;
  readonly onOpenSettings: () => void;
  readonly onRegenerate: (message: CharacterAssistantMessage) => void;
  readonly onRequestClear: () => void;
  readonly onSubmit: FormEventHandler<HTMLFormElement>;
  readonly proposalMessageStatuses: Readonly<Record<string, ProfileProposalMessageStatus>>;
  readonly requestPending: boolean;
  readonly runtimeError: string | null;
  readonly settingsOpen: boolean;
};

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
  readonly proposalMessageStatuses: Readonly<Record<string, ProfileProposalMessageStatus>>;
  readonly requestPending: boolean;
};

export function StoryCharacterAssistantDrawerView({
  assistantInput,
  assistantKind,
  assistantKicker,
  assistantSessionReady,
  canSend,
  clearRequested,
  isRegenerating,
  isSending,
  latestAssistantMessageId,
  loadStatus,
  messages,
  modelPill,
  onAssistantInputChange,
  onClearCancel,
  onClearConfirm,
  onClose,
  onOpenSettings,
  onRegenerate,
  onRequestClear,
  onSubmit,
  proposalMessageStatuses,
  requestPending,
  runtimeError,
  settingsOpen,
}: StoryCharacterAssistantDrawerViewProps): JSX.Element {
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
            {assistantKicker}
          </span>
          <h2>AI ассистент</h2>
        </div>
        <div className={styles.headerActions}>
          <IconButton
            disabled={loadStatus !== 'loaded' || !assistantSessionReady || requestPending}
            label="Очистить чат ассистента"
            onClick={onRequestClear}
          >
            <Trash2 size={17} aria-hidden="true" />
          </IconButton>
          <IconButton label="Закрыть AI ассистент" onClick={onClose}>
            <X size={17} aria-hidden="true" />
          </IconButton>
        </div>
      </header>

      <StoryCharacterAssistantMessageList
        assistantKind={assistantKind}
        clearRequested={clearRequested}
        isRegenerating={isRegenerating}
        isSending={isSending}
        latestAssistantMessageId={latestAssistantMessageId}
        loadStatus={loadStatus}
        messages={messages}
        onClearCancel={onClearCancel}
        onClearConfirm={onClearConfirm}
        onRegenerate={onRegenerate}
        proposalMessageStatuses={proposalMessageStatuses}
        requestPending={requestPending}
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
          disabled={loadStatus !== 'loaded' || requestPending}
          onChange={(event) => onAssistantInputChange(event.target.value)}
          placeholder="Сообщение ассистенту"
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
  proposalMessageStatuses,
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
          <StoryCharacterAssistantMessageContent
            assistantKind={assistantKind}
            message={message}
            {...(proposalMessageStatuses[message.id] === undefined
              ? {}
              : { proposalStatus: proposalMessageStatuses[message.id] })}
          />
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
  proposalStatus,
}: {
  readonly assistantKind: EntityAssistantKind;
  readonly message: CharacterAssistantMessage;
  readonly proposalStatus?: ProfileProposalMessageStatus;
}): JSX.Element {
  if (message.role === 'assistant') {
    const toolCall = parseEntityProfilePatchToolCall(assistantKind, message.content);

    if (toolCall !== null) {
      return (
        <div className={styles.toolProposal}>
          <p>{toolCall.summary}</p>
          {proposalStatus === 'empty' ? (
            <span>Применимых изменений в текущей карточке нет.</span>
          ) : (
            <span>Предложены правки в профиле {getAssistantProfileLabel(assistantKind)}.</span>
          )}
        </div>
      );
    }

    const agentToolCall = parseEntityAgentPatchToolCall(assistantKind, message.content);

    if (agentToolCall !== null) {
      return (
        <div className={styles.toolProposal}>
          <p>{agentToolCall.summary}</p>
          {proposalStatus === 'empty' ? (
            <span>Применимых изменений в текущем агенте нет.</span>
          ) : (
            <span>Предложены правки агента персонажа.</span>
          )}
        </div>
      );
    }
  }

  return <p>{message.content}</p>;
}
