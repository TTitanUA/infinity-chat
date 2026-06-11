import { Bug, RefreshCw, RotateCcw, Route, Sparkles } from 'lucide-react';
import type { JSX } from 'react';
import { formatMessageTime, type ChatMessage } from '@features/chat/chat-message-model';
import { isMessageTraceUiEnabled } from '@features/chat/message-trace-ui';
import { Button, EmptyState, IconButton, StatusChip } from '@shared/ui';
import {
  getStoryChoicesFromMessage,
  type SceneLengthSignals,
  type StoryChoice,
} from '../story-session-model';
import { getStoryChoiceGroupPresentation } from './story-session-choice-lifecycle-model';
import {
  getSceneLengthPresentation,
  getStoryNarratorRetryPresentation,
  getStoryMessagePresentation,
  getStoryTranscriptEmptyState,
} from './story-session-play-model';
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
  readonly onRetryNarratorTurn: (message: ChatMessage) => void;
  readonly onSelectChoice: (choice: StoryChoice) => void;
  readonly retryPendingForMessageId: string | null;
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
  onRetryNarratorTurn,
  onSelectChoice,
  retryPendingForMessageId,
}: StorySessionTranscriptProps): JSX.Element {
  const emptyState = getStoryTranscriptEmptyState({ isLoading, isReadOnly });

  return (
    <div className={styles.transcript} aria-live="polite">
      {isLoading || messages.length === 0 ? (
        <EmptyState
          className={styles.empty}
          description={emptyState.description}
          title={emptyState.title}
        />
      ) : (
        messages.map((message, index) => (
          <StoryMessageItem
            choicePendingForMessageId={choicePendingForMessageId}
            hasLaterMessages={index < messages.length - 1}
            isReadOnly={isReadOnly}
            key={message.id}
            latestAssistantId={latestAssistantId}
            message={message}
            onGenerateChoices={onGenerateChoices}
            onOpenDebug={onOpenDebug}
            onOpenTrace={onOpenTrace}
            onRetryNarratorTurn={onRetryNarratorTurn}
            onSelectChoice={onSelectChoice}
            retryPendingForMessageId={retryPendingForMessageId}
          />
        ))
      )}
    </div>
  );
}

function StoryMessageItem({
  choicePendingForMessageId,
  hasLaterMessages,
  isReadOnly,
  latestAssistantId,
  message,
  onGenerateChoices,
  onOpenDebug,
  onOpenTrace,
  onRetryNarratorTurn,
  onSelectChoice,
  retryPendingForMessageId,
}: {
  readonly choicePendingForMessageId: string | null;
  readonly hasLaterMessages: boolean;
  readonly isReadOnly: boolean;
  readonly latestAssistantId: string | null;
  readonly message: ChatMessage;
  readonly onGenerateChoices: (message: ChatMessage) => void;
  readonly onOpenDebug: (message: ChatMessage) => void;
  readonly onOpenTrace: (message: ChatMessage) => void;
  readonly onRetryNarratorTurn: (message: ChatMessage) => void;
  readonly onSelectChoice: (choice: StoryChoice) => void;
  readonly retryPendingForMessageId: string | null;
}): JSX.Element {
  const isAssistant = message.role === 'assistant';
  const choices = getStoryChoicesFromMessage(message);
  const messagePresentation = getStoryMessagePresentation(message);
  const isChoicePending = choicePendingForMessageId === message.id;
  const canGenerateChoices =
    !hasLaterMessages &&
    !isReadOnly &&
    isAssistant &&
    message.status === 'complete' &&
    message.id === latestAssistantId;
  const retryPresentation = getStoryNarratorRetryPresentation({
    hasLaterMessages,
    isReadOnly,
    message,
    retryPendingForMessageId,
  });
  const showRetryAction =
    isAssistant && (retryPresentation.canRetry || retryPendingForMessageId === message.id);
  const choiceGroup =
    isAssistant && choices.length > 0
      ? getStoryChoiceGroupPresentation({
          choices,
          hasLaterMessages,
          isReadOnly,
          latestAssistantId,
          messageId: message.id,
          messageStatus: message.status,
        })
      : null;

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
        <span>{messagePresentation.roleLabel}</span>
        {messagePresentation.statusLabel ? (
          <span className={styles.messageStatus}>{messagePresentation.statusLabel}</span>
        ) : null}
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
          {showRetryAction ? (
            <Button
              aria-label={retryPresentation.ariaLabel}
              disabled={!retryPresentation.canRetry}
              onClick={() => {
                if (retryPresentation.canRetry) {
                  onRetryNarratorTurn(message);
                }
              }}
              variant="secondary"
            >
              <RotateCcw aria-hidden="true" size={16} />
              {retryPresentation.label}
            </Button>
          ) : null}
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

      {choiceGroup !== null ? (
        <section
          className={[
            styles.choicePanel,
            choiceGroup.isSelectable ? undefined : styles.choicePanelInactive,
          ]
            .filter(Boolean)
            .join(' ')}
          aria-label={choiceGroup.ariaLabel}
        >
          <h2 className={styles.choicePanelTitle}>{choiceGroup.title}</h2>
          <div className={styles.choiceList}>
            {choices.map((choice, index) => {
              const choicePresentation = choiceGroup.choices[index];

              return choicePresentation === undefined ? null : (
                <Button
                  aria-label={choicePresentation.ariaLabel}
                  className={styles.choiceButton}
                  disabled={!choicePresentation.isSelectable}
                  key={choice.id}
                  onClick={() => {
                    if (choicePresentation.isSelectable) {
                      onSelectChoice(choice);
                    }
                  }}
                  variant="ghost"
                >
                  <span className={styles.choiceLabel}>{choicePresentation.label}</span>
                  <span className={styles.choiceActionPreview}>
                    {choicePresentation.actionPreview}
                  </span>
                </Button>
              );
            })}
          </div>
        </section>
      ) : null}
    </article>
  );
}

export function StorySessionLengthIndicator({
  signals,
}: {
  readonly signals: SceneLengthSignals;
}): JSX.Element {
  const presentation = getSceneLengthPresentation(signals);

  return (
    <div className={styles.lengthBar} aria-label="Длина сцены">
      <StatusChip dotLabel={presentation.label} tone={presentation.tone}>
        {presentation.label}
      </StatusChip>
      {presentation.metrics.map((metric) => (
        <span className={styles.lengthMetric} key={metric}>
          {metric}
        </span>
      ))}
    </div>
  );
}
