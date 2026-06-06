import { Bug, RefreshCw, Route, Sparkles } from 'lucide-react';
import type { JSX } from 'react';
import { formatMessageTime, type ChatMessage } from '@features/chat/chat-message-model';
import { isMessageTraceUiEnabled } from '@features/chat/message-trace-ui';
import { Button, EmptyState, IconButton, StatusChip } from '@shared/ui';
import {
  getStoryChoicesFromMessage,
  type SceneLengthSignals,
  type StoryChoice,
} from '../story-session-model';
import styles from '../StorySessionScreen.module.css';

type StorySessionTranscriptProps = {
  readonly choicePendingForMessageId: string | null;
  readonly isLoading: boolean;
  readonly isReadOnly: boolean;
  readonly latestAssistantId: string | null;
  readonly messages: readonly ChatMessage[];
  readonly onGenerateChoices: (message: ChatMessage) => void;
  readonly onOpenDebug: (message: ChatMessage) => void;
  readonly onOpenTrace: (message: ChatMessage) => void;
  readonly onSelectChoice: (choice: StoryChoice) => void;
};

export function StorySessionTranscript({
  choicePendingForMessageId,
  isLoading,
  isReadOnly,
  latestAssistantId,
  messages,
  onGenerateChoices,
  onOpenDebug,
  onOpenTrace,
  onSelectChoice,
}: StorySessionTranscriptProps): JSX.Element {
  return (
    <div className={styles.transcript} aria-live="polite">
      {isLoading ? (
        <EmptyState className={styles.empty} title="Загрузка сцены" />
      ) : messages.length === 0 ? (
        <EmptyState className={styles.empty} title="Сцена готова" />
      ) : (
        messages.map((message) => (
          <StoryMessageItem
            choicePendingForMessageId={choicePendingForMessageId}
            isReadOnly={isReadOnly}
            key={message.id}
            latestAssistantId={latestAssistantId}
            message={message}
            onGenerateChoices={onGenerateChoices}
            onOpenDebug={onOpenDebug}
            onOpenTrace={onOpenTrace}
            onSelectChoice={onSelectChoice}
          />
        ))
      )}
    </div>
  );
}

function StoryMessageItem({
  choicePendingForMessageId,
  isReadOnly,
  latestAssistantId,
  message,
  onGenerateChoices,
  onOpenDebug,
  onOpenTrace,
  onSelectChoice,
}: {
  readonly choicePendingForMessageId: string | null;
  readonly isReadOnly: boolean;
  readonly latestAssistantId: string | null;
  readonly message: ChatMessage;
  readonly onGenerateChoices: (message: ChatMessage) => void;
  readonly onOpenDebug: (message: ChatMessage) => void;
  readonly onOpenTrace: (message: ChatMessage) => void;
  readonly onSelectChoice: (choice: StoryChoice) => void;
}): JSX.Element {
  const isAssistant = message.role === 'assistant';
  const choices = getStoryChoicesFromMessage(message);
  const isChoicePending = choicePendingForMessageId === message.id;
  const canGenerateChoices =
    !isReadOnly && isAssistant && message.status === 'complete' && message.id === latestAssistantId;

  return (
    <article
      className={[
        styles.message,
        isAssistant ? styles.messageAssistant : styles.messageUser,
        message.status === 'error' ? styles.messageError : undefined,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div className={styles.messageHeader}>
        <span>{isAssistant ? 'Нарратор' : 'Игрок'}</span>
        <span>{formatMessageTime(message.createdAt)}</span>
      </div>
      <div className={styles.messageContent}>{message.content}</div>

      {isAssistant ? (
        <div className={styles.messageActions}>
          {isMessageTraceUiEnabled() ? (
            <IconButton label="Открыть трейс ответа" onClick={() => onOpenTrace(message)}>
              <Route aria-hidden="true" size={16} />
            </IconButton>
          ) : null}
          <IconButton label="Детали хода" onClick={() => onOpenDebug(message)}>
            <Bug aria-hidden="true" size={16} />
          </IconButton>
          {canGenerateChoices ? (
            <Button
              disabled={isChoicePending}
              onClick={() => onGenerateChoices(message)}
              variant="secondary"
            >
              {choices.length > 0 ? (
                <RefreshCw aria-hidden="true" size={16} />
              ) : (
                <Sparkles aria-hidden="true" size={16} />
              )}
              {choices.length > 0 ? 'Обновить варианты' : 'Сгенерировать варианты'}
            </Button>
          ) : null}
        </div>
      ) : null}

      {isAssistant && choices.length > 0 ? (
        <div className={styles.choicePanel}>
          <div className={styles.choiceList}>
            {choices.map((choice) => (
              <Button
                className={styles.choiceButton}
                disabled={isReadOnly}
                key={choice.id}
                onClick={() => onSelectChoice(choice)}
                variant="ghost"
              >
                {choice.label}
              </Button>
            ))}
          </div>
        </div>
      ) : null}
    </article>
  );
}

export function StorySessionLengthIndicator({
  signals,
}: {
  readonly signals: SceneLengthSignals;
}): JSX.Element {
  const tone =
    signals.status === 'wrap' ? 'warning' : signals.status === 'watch' ? 'info' : 'success';
  const label =
    signals.status === 'wrap'
      ? 'Пора подвязывать'
      : signals.status === 'watch'
        ? 'Близко к цели'
        : 'В пределах сцены';

  return (
    <div className={styles.lengthBar} aria-label="Длина сцены">
      <StatusChip dotLabel={label} tone={tone}>
        {label}
      </StatusChip>
      <span className={styles.lengthMetric}>Ходов: {signals.userTurnCount}</span>
      <span className={styles.lengthMetric}>Слов: {signals.assistantWordCount}</span>
      <span className={styles.lengthMetric}>Дельт: {signals.stateDeltaCount}</span>
    </div>
  );
}
