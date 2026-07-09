import { Bug, Hourglass, Pencil, RefreshCw, RotateCcw, Route, Sparkles } from 'lucide-react';
import { useCallback, useLayoutEffect, useRef, type JSX } from 'react';
import { formatMessageTime, type ChatMessage } from '@features/chat/chat-message-model';
import { isMessageTraceUiEnabled } from '@features/chat/message-trace-ui';
import { Button, EmptyState, IconButton, StatusChip } from '@shared/ui';
import {
  getStoryChoicesFromMessage,
  isStoryAmbientTurnMessage,
  type SceneLengthSignals,
  type StoryChoice,
} from '../story-session-model';
import { getStoryChoiceGroupPresentation } from './story-session-choice-lifecycle-model';
import {
  getSceneLengthPresentation,
  getStoryChoiceGenerationActionPresentation,
  getStoryNarratorRegeneratePresentation,
  getStoryNarratorRetryPresentation,
  getStoryMessagePresentation,
  getStoryTranscriptEmptyState,
} from './story-session-play-model';
import styles from '../StorySessionScreen.module.css';

const STORY_TRANSCRIPT_STICK_THRESHOLD_PX = 96;
// Fix 4 (00plans/story-fixes-plan.md): подтягиваем старые страницы, когда пользователь доскроллил
// почти до верха. Порог с запасом, чтобы догрузка начиналась ДО того, как упрёшься в самый верх.
const STORY_TRANSCRIPT_LOAD_OLDER_THRESHOLD_PX = 240;

type StorySessionTranscriptProps = {
  readonly canLoadOlder?: boolean;
  readonly choicePendingForMessageId: string | null;
  readonly editPendingForMessageId?: string | null;
  readonly isLoading: boolean;
  readonly isLoadingOlder?: boolean;
  readonly isReadOnly: boolean;
  readonly isTurnBusy?: boolean;
  readonly latestAssistantId: string | null;
  readonly latestUserId?: string | null;
  readonly messages: readonly ChatMessage[];
  readonly onLoadOlder?: () => void;
  readonly onEditUserTurn?: (message: ChatMessage) => void;
  readonly onGenerateChoices: (message: ChatMessage) => void;
  readonly onOpenDebug: (message: ChatMessage) => void;
  readonly onOpenTrace: (message: ChatMessage) => void;
  readonly onRegenerateNarratorTurn: (message: ChatMessage) => void;
  readonly onRetryNarratorTurn: (message: ChatMessage) => void;
  readonly onSelectChoice: (choice: StoryChoice) => void;
  readonly regeneratePendingForMessageId: string | null;
  readonly retryPendingForMessageId: string | null;
};

export function StorySessionTranscript({
  canLoadOlder = false,
  choicePendingForMessageId,
  editPendingForMessageId = null,
  isLoading,
  isLoadingOlder = false,
  isReadOnly,
  isTurnBusy = false,
  latestAssistantId,
  latestUserId = null,
  messages,
  onLoadOlder = () => undefined,
  onEditUserTurn = () => undefined,
  onGenerateChoices,
  onOpenDebug,
  onOpenTrace,
  onRegenerateNarratorTurn,
  onRetryNarratorTurn,
  onSelectChoice,
  regeneratePendingForMessageId,
  retryPendingForMessageId,
}: StorySessionTranscriptProps): JSX.Element {
  const emptyState = getStoryTranscriptEmptyState({ isLoading, isReadOnly });
  const scrollerRef = useRef<HTMLDivElement>(null);
  const shouldStickToBottomRef = useRef(true);
  // Fix 4: якорь позиции при догрузке старых страниц. Список не виртуализирован, поэтому вставка
  // сообщений СВЕРХУ сдвигает вьюпорт — запоминаем высоту/скролл до подгрузки и восстанавливаем после.
  const olderLoadAnchorRef = useRef<{ scrollHeight: number; scrollTop: number } | null>(null);
  const lastMessage = messages.at(-1);
  const transcriptSignature =
    isLoading || lastMessage === undefined
      ? ''
      : `${messages.length}:${lastMessage.id}:${lastMessage.status}:${lastMessage.content}`;

  const handleScroll = useCallback((): void => {
    const element = scrollerRef.current;

    if (element === null) {
      return;
    }

    const distanceToBottom = element.scrollHeight - element.clientHeight - element.scrollTop;
    shouldStickToBottomRef.current = distanceToBottom <= STORY_TRANSCRIPT_STICK_THRESHOLD_PX;

    // Fix 4: у верха — подтягиваем более раннюю страницу. Якорь ставим один раз до подгрузки;
    // fetchNextPage в React Query дедупит параллельные вызовы, поэтому доп. защиты не нужно.
    if (
      canLoadOlder &&
      !isLoadingOlder &&
      olderLoadAnchorRef.current === null &&
      element.scrollTop <= STORY_TRANSCRIPT_LOAD_OLDER_THRESHOLD_PX
    ) {
      olderLoadAnchorRef.current = {
        scrollHeight: element.scrollHeight,
        scrollTop: element.scrollTop,
      };
      onLoadOlder();
    }
  }, [canLoadOlder, isLoadingOlder, onLoadOlder]);

  // Fix 4: после вставки старой страницы восстанавливаем визуальную позицию (scrollTop += прирост
  // высоты сверху). Срабатывает только когда якорь выставлен догрузкой — обычный аппенд снизу его
  // не трогает (там работает стик-к-низу ниже).
  useLayoutEffect(() => {
    const anchor = olderLoadAnchorRef.current;

    if (anchor === null) {
      return;
    }

    olderLoadAnchorRef.current = null;
    const element = scrollerRef.current;

    if (element === null) {
      return;
    }

    const delta = element.scrollHeight - anchor.scrollHeight;

    if (delta > 0) {
      element.scrollTop = anchor.scrollTop + delta;
    }
  }, [messages.length]);

  useLayoutEffect(() => {
    if (transcriptSignature === '' || !shouldStickToBottomRef.current) {
      return;
    }

    const element = scrollerRef.current;

    if (element === null) {
      return;
    }

    const top = Math.max(element.scrollHeight - element.clientHeight, 0);

    if (typeof element.scrollTo === 'function') {
      element.scrollTo({ top, behavior: 'auto' });
    } else {
      element.scrollTop = top;
    }
  }, [transcriptSignature]);

  return (
    <div
      className={styles.transcript}
      aria-live="polite"
      data-testid="story-session-transcript"
      onScroll={handleScroll}
      ref={scrollerRef}
    >
      {isLoading || messages.length === 0 ? (
        <EmptyState
          className={styles.empty}
          description={emptyState.description}
          title={emptyState.title}
        />
      ) : (
        <>
          {isLoadingOlder ? (
            <div className={styles.loadingOlder} role="status">
              <RefreshCw aria-hidden="true" className={styles.messageActionSpinner} size={14} />
              Загружаю ранние ходы…
            </div>
          ) : null}
          {messages.map((message, index) =>
          // B4/А1: ambient-ход — синтетическое user-сообщение с пустым вводом. Вместо пузыря «Ход
          // игрока» показываем тонкий разделитель «время идёт»; следующая за ним проза нарратора
          // (НПС двигают сцену сами) рендерится обычным ассистент-сообщением.
          isStoryAmbientTurnMessage(message) ? (
            <StoryAmbientTurnDivider createdAt={message.createdAt} key={message.id} />
          ) : (
            <StoryMessageItem
              choicePendingForMessageId={choicePendingForMessageId}
              editPendingForMessageId={editPendingForMessageId}
              hasLaterMessages={index < messages.length - 1}
              isReadOnly={isReadOnly}
              isTurnBusy={isTurnBusy}
              key={message.id}
              latestAssistantId={latestAssistantId}
              latestUserId={latestUserId}
              message={message}
              onEditUserTurn={onEditUserTurn}
              onGenerateChoices={onGenerateChoices}
              onOpenDebug={onOpenDebug}
              onOpenTrace={onOpenTrace}
              onRegenerateNarratorTurn={onRegenerateNarratorTurn}
              onRetryNarratorTurn={onRetryNarratorTurn}
              onSelectChoice={onSelectChoice}
              regeneratePendingForMessageId={regeneratePendingForMessageId}
              retryPendingForMessageId={retryPendingForMessageId}
            />
          ),
          )}
        </>
      )}
    </div>
  );
}

function StoryMessageItem({
  choicePendingForMessageId,
  editPendingForMessageId,
  hasLaterMessages,
  isReadOnly,
  isTurnBusy,
  latestAssistantId,
  latestUserId,
  message,
  onEditUserTurn,
  onGenerateChoices,
  onOpenDebug,
  onOpenTrace,
  onRegenerateNarratorTurn,
  onRetryNarratorTurn,
  onSelectChoice,
  regeneratePendingForMessageId,
  retryPendingForMessageId,
}: {
  readonly choicePendingForMessageId: string | null;
  readonly editPendingForMessageId: string | null;
  readonly hasLaterMessages: boolean;
  readonly isReadOnly: boolean;
  readonly isTurnBusy: boolean;
  readonly latestAssistantId: string | null;
  readonly latestUserId: string | null;
  readonly message: ChatMessage;
  readonly onEditUserTurn: (message: ChatMessage) => void;
  readonly onGenerateChoices: (message: ChatMessage) => void;
  readonly onOpenDebug: (message: ChatMessage) => void;
  readonly onOpenTrace: (message: ChatMessage) => void;
  readonly onRegenerateNarratorTurn: (message: ChatMessage) => void;
  readonly onRetryNarratorTurn: (message: ChatMessage) => void;
  readonly onSelectChoice: (choice: StoryChoice) => void;
  readonly regeneratePendingForMessageId: string | null;
  readonly retryPendingForMessageId: string | null;
}): JSX.Element {
  const isAssistant = message.role === 'assistant';
  // Править можно только последний ход игрока: rollbackToMessage перепишет его и перегенерирует
  // ответ. Кнопка скрыта в read-only сцене и заблокирована, пока идёт любой ход.
  const canEditUserTurn =
    !isAssistant && !isReadOnly && message.role === 'user' && message.id === latestUserId;
  const isEditPending = editPendingForMessageId === message.id;
  const choices = getStoryChoicesFromMessage(message);
  const messagePresentation = getStoryMessagePresentation(message);
  const isChoicePending = choicePendingForMessageId === message.id;
  const canGenerateChoices =
    !hasLaterMessages &&
    !isReadOnly &&
    isAssistant &&
    message.status === 'complete' &&
    message.id === latestAssistantId &&
    regeneratePendingForMessageId === null;
  const retryPresentation = getStoryNarratorRetryPresentation({
    hasLaterMessages,
    isReadOnly,
    message,
    retryPendingForMessageId,
  });
  const showRetryAction =
    isAssistant && (retryPresentation.canRetry || retryPendingForMessageId === message.id);
  const regeneratePresentation = getStoryNarratorRegeneratePresentation({
    hasLaterMessages,
    isReadOnly,
    latestAssistantId,
    message,
    regeneratePendingForMessageId,
  });
  const showRegenerateAction =
    isAssistant &&
    (regeneratePresentation.canRegenerate || regeneratePendingForMessageId === message.id);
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
  const choiceActionPresentation = getStoryChoiceGenerationActionPresentation({
    hasChoices: choices.length > 0,
    isPending: isChoicePending,
  });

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
      <div
        className={[
          styles.messageContent,
          messagePresentation.isPendingPlaceholder ? styles.messageContentPending : undefined,
        ]
          .filter(Boolean)
          .join(' ')}
      >
        {messagePresentation.content}
      </div>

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
          {showRegenerateAction ? (
            <Button
              aria-label={regeneratePresentation.ariaLabel}
              disabled={!regeneratePresentation.canRegenerate}
              onClick={() => {
                if (regeneratePresentation.canRegenerate) {
                  onRegenerateNarratorTurn(message);
                }
              }}
              variant="secondary"
            >
              <RefreshCw
                aria-hidden="true"
                className={
                  regeneratePendingForMessageId === message.id
                    ? styles.messageActionSpinner
                    : undefined
                }
                size={16}
              />
              {regeneratePresentation.label}
            </Button>
          ) : null}
          {canGenerateChoices ? (
            <Button
              disabled={isChoicePending}
              onClick={() => onGenerateChoices(message)}
              variant="secondary"
            >
              {choiceActionPresentation.icon === 'refresh' ? (
                <RefreshCw
                  aria-hidden="true"
                  className={
                    choiceActionPresentation.isPending
                      ? styles.messageActionSpinner
                      : undefined
                  }
                  size={16}
                />
              ) : (
                <Sparkles aria-hidden="true" size={16} />
              )}
              {choiceActionPresentation.label}
            </Button>
          ) : null}
        </div>
      ) : null}

      {canEditUserTurn ? (
        <div className={styles.messageActions}>
          <Button
            aria-label="Изменить ход и перегенерировать"
            disabled={isTurnBusy}
            onClick={() => onEditUserTurn(message)}
            variant="secondary"
          >
            <Pencil
              aria-hidden="true"
              className={isEditPending ? styles.messageActionSpinner : undefined}
              size={16}
            />
            {isEditPending ? 'Перегенерирую...' : 'Изменить ход'}
          </Button>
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

// B4/А1: разделитель ambient-хода — тонкая центрированная строка «время идёт» вместо реплики игрока.
function StoryAmbientTurnDivider({ createdAt }: { readonly createdAt: string }): JSX.Element {
  return (
    <div aria-label="Сцена движется сама" className={styles.ambientDivider} role="separator">
      <span className={styles.ambientDividerLabel}>
        <Hourglass aria-hidden="true" size={13} />
        время идёт
      </span>
      <span className={styles.ambientDividerTime}>{formatMessageTime(createdAt)}</span>
    </div>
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
