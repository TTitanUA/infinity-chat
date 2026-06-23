import type { FormEventHandler, JSX, ReactNode } from 'react';
import { Bot, LoaderCircle, RefreshCcw, Send, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { Button, ComposerBase, IconButton, StatusChip } from '@shared/ui';
import {
  getMessageRoleLabel,
  type LoadStatus,
  type SceneAssistantMessage,
} from './story-scene-assistant-drawer-model';
import { stripAssistantToolCallJson } from './story-assistant-tool-prose';
import { parseSceneProfilePatchToolCall } from './story-scene-assistant-tools';
import styles from './StoryDraftAssistantDrawer.module.css';

// Сводка предложения из ответа ассистента: возвращает строку-резюме tool-call'а или null, если в
// сообщении нет правки. По умолчанию — сценический парсер; персонажный дровер передаёт свой.
export type AssistantToolSummaryResolver = (content: string) => string | null;

// Проза ответа без JSON tool-call'а (реплика в режиме «от лица персонажа» и т.п.): возвращает текст
// с вырезанным tool-call'ом или пустую строку, если ничего кроме правки не было.
export type AssistantToolProseResolver = (content: string) => string;

const defaultToolSummaryOf: AssistantToolSummaryResolver = (content) =>
  parseSceneProfilePatchToolCall(content)?.summary ?? null;

const defaultToolProseOf: AssistantToolProseResolver = (content) =>
  stripAssistantToolCallJson(content, (candidate) => parseSceneProfilePatchToolCall(candidate) !== null);

type StorySceneAssistantDrawerViewProps = {
  readonly assistantInput: string;
  readonly assistantSessionReady: boolean;
  readonly canSend: boolean;
  readonly clearRequested: boolean;
  readonly headerExtra?: ReactNode;
  readonly isRegenerating: boolean;
  readonly isSending: boolean;
  readonly latestAssistantMessageId: string | null;
  readonly loadStatus: LoadStatus;
  readonly messages: readonly SceneAssistantMessage[];
  readonly modelPill: {
    readonly ariaLabel: string;
    readonly modelLabel: string;
  };
  readonly onAssistantInputChange: (value: string) => void;
  readonly onClearCancel: () => void;
  readonly onClearConfirm: () => void;
  readonly onClose: () => void;
  readonly onOpenSettings: () => void;
  readonly onRegenerate: (message: SceneAssistantMessage) => void;
  readonly onRequestClear: () => void;
  readonly onSubmit: FormEventHandler<HTMLFormElement>;
  readonly requestPending: boolean;
  readonly runtimeError: string | null;
  readonly settingsOpen: boolean;
  readonly title?: string;
  readonly toolProseOf?: AssistantToolProseResolver;
  readonly toolSummaryOf?: AssistantToolSummaryResolver;
};

type StorySceneAssistantMessageListProps = {
  readonly clearRequested: boolean;
  readonly isRegenerating: boolean;
  readonly isSending: boolean;
  readonly latestAssistantMessageId: string | null;
  readonly loadStatus: LoadStatus;
  readonly messages: readonly SceneAssistantMessage[];
  readonly onClearCancel: () => void;
  readonly onClearConfirm: () => void;
  readonly onRegenerate: (message: SceneAssistantMessage) => void;
  readonly requestPending: boolean;
  readonly toolProseOf?: AssistantToolProseResolver;
  readonly toolSummaryOf?: AssistantToolSummaryResolver;
};

export function StorySceneAssistantDrawerView({
  assistantInput,
  assistantSessionReady,
  canSend,
  clearRequested,
  headerExtra,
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
  requestPending,
  runtimeError,
  settingsOpen,
  title = 'AI ассистент сцены',
  toolProseOf = defaultToolProseOf,
  toolSummaryOf = defaultToolSummaryOf,
}: StorySceneAssistantDrawerViewProps): JSX.Element {
  return (
    <aside aria-label={title} className={`${styles.drawer} ${styles.drawerCompact}`} role="complementary">
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.kicker}>
            <Bot size={15} aria-hidden="true" />
            Story scene
          </span>
          <h2>AI ассистент</h2>
        </div>
        <div className={styles.headerActions}>
          {headerExtra}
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

      <StorySceneAssistantMessageList
        clearRequested={clearRequested}
        isRegenerating={isRegenerating}
        isSending={isSending}
        latestAssistantMessageId={latestAssistantMessageId}
        loadStatus={loadStatus}
        messages={messages}
        onClearCancel={onClearCancel}
        onClearConfirm={onClearConfirm}
        onRegenerate={onRegenerate}
        requestPending={requestPending}
        toolProseOf={toolProseOf}
        toolSummaryOf={toolSummaryOf}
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
              title="Настройки модели ассистента"
              type="button"
            >
              <SlidersHorizontal size={14} aria-hidden="true" />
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

export function StorySceneAssistantMessageList({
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
  toolProseOf = defaultToolProseOf,
  toolSummaryOf = defaultToolSummaryOf,
}: StorySceneAssistantMessageListProps): JSX.Element {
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
          <StorySceneAssistantMessageContent
            message={message}
            toolProseOf={toolProseOf}
            toolSummaryOf={toolSummaryOf}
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

function StorySceneAssistantMessageContent({
  message,
  toolProseOf,
  toolSummaryOf,
}: {
  readonly message: SceneAssistantMessage;
  readonly toolProseOf: AssistantToolProseResolver;
  readonly toolSummaryOf: AssistantToolSummaryResolver;
}): JSX.Element {
  if (message.role === 'assistant') {
    const summary = toolSummaryOf(message.content);

    if (summary !== null) {
      // Прозу ответа (реплику в роли) показываем, скрываем только JSON tool-call'а.
      const prose = toolProseOf(message.content);

      return (
        <>
          {prose.length > 0 ? <p>{prose}</p> : null}
          <div className={styles.toolProposal}>
            <p>{summary}</p>
            <span>Предложены правки.</span>
          </div>
        </>
      );
    }
  }

  return <p>{message.content}</p>;
}
