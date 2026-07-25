import { Hourglass, LoaderCircle, Send, Square } from 'lucide-react';
import {
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type JSX,
  type KeyboardEvent,
} from 'react';
import { Button, ComposerBase, IconButton } from '@shared/ui';
import styles from '../StorySessionScreen.module.css';
import { getSceneComposerPlaceholder, type ScenePlayerRoleDraft } from './story-scene-player-role';
import {
  applyStoryMention,
  detectStoryMentionQuery,
  filterStoryMentionNames,
  type StoryMentionQuery,
} from './story-scene-mention-model';

type StorySessionComposerProps = {
  readonly advanceHintLabel?: string | null;
  readonly canAdvanceScene?: boolean;
  readonly draft: string;
  readonly errorMessage: string | null;
  readonly isAdvancing?: boolean;
  readonly isCancelling?: boolean;
  // Посекционный сбор завершения (00plans/story-completion-gathering-plan.md): фаза 'completing' —
  // ходы и правки сцены заблокированы сервером. Композер задизейблен так же, как isReadOnly, но с
  // отдельным баннером и кнопкой на экран завершения (вместо «Сцена завершена»).
  readonly isCompleting?: boolean;
  readonly isFinalizing?: boolean;
  readonly isReadOnly: boolean;
  readonly isSending: boolean;
  readonly mentionNames?: readonly string[];
  readonly onAdvanceScene?: () => void;
  readonly onCancel?: () => void;
  readonly onDraftChange: (draft: string) => void;
  readonly onOpenCompletionReview?: () => void;
  readonly onSubmit: () => void;
  readonly playerRole: ScenePlayerRoleDraft;
};

export function StorySessionComposer({
  advanceHintLabel = null,
  canAdvanceScene = false,
  draft,
  errorMessage,
  isAdvancing = false,
  isCancelling = false,
  isCompleting = false,
  isFinalizing = false,
  isReadOnly,
  isSending,
  mentionNames = [],
  onAdvanceScene,
  onCancel,
  onDraftChange,
  onOpenCompletionReview,
  onSubmit,
  playerRole,
}: StorySessionComposerProps): JSX.Element {
  // Ход в полёте — обычный (isSending) ИЛИ ambient (isAdvancing): блокируем ввод и обе кнопки.
  const isBusy = isSending || isAdvancing;
  const isDisabled = isReadOnly || isCompleting;
  const isSubmitDisabled = isDisabled || isBusy || draft.trim().length === 0;
  // «Переждать» доступно, когда в сцене есть НПС-актёры (canAdvanceScene) и никакой ход не идёт.
  const showAdvance =
    canAdvanceScene && !isDisabled && onAdvanceScene !== undefined && !isBusy;
  // Пока проза генерируется — «Отправить» превращается в «Стоп» (полный откат хода на сервере).
  // На фазе фонового извлечения (проза уже готова) «Стоп» убираем — ход дожимается, не прерываем.
  const showStop = isSending && !isFinalizing && onCancel !== undefined;

  const fieldRef = useRef<HTMLDivElement | null>(null);
  const lastMentionKeyRef = useRef<string | null>(null);
  const pendingCaretRef = useRef<number | null>(null);
  const [mention, setMention] = useState<StoryMentionQuery | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const mentionMatches = mention === null ? [] : filterStoryMentionNames(mentionNames, mention.query);
  const isMentionOpen = mention !== null && mentionMatches.length > 0;
  const safeActiveIndex = Math.min(activeIndex, Math.max(mentionMatches.length - 1, 0));

  // После вставки имени (значение обновил родитель → сменился draft) возвращаем фокус и каретку
  // в конец вставки. Ставим только через ref, без setState в эффекте.
  useLayoutEffect(() => {
    const caret = pendingCaretRef.current;

    if (caret === null) {
      return;
    }

    pendingCaretRef.current = null;
    const textarea = fieldRef.current?.querySelector('textarea');

    if (textarea) {
      textarea.focus();
      textarea.setSelectionRange(caret, caret);
    }
  }, [draft]);

  function refreshMention(textarea: HTMLTextAreaElement): void {
    if (mentionNames.length === 0) {
      return;
    }

    const next = detectStoryMentionQuery(
      textarea.value,
      textarea.selectionStart ?? textarea.value.length,
    );
    const nextKey = next === null ? null : `${next.start}:${next.query}`;

    // Подсветку сбрасываем только когда сам токен сменился — чтобы стрелки ↑/↓ не «прыгали».
    if (nextKey !== lastMentionKeyRef.current) {
      lastMentionKeyRef.current = nextKey;
      setActiveIndex(0);
    }

    setMention(next);
  }

  function acceptMention(name: string): void {
    if (mention === null) {
      return;
    }

    const caret = mention.start + 1 + mention.query.length;
    const result = applyStoryMention(draft, mention.start, caret, name);

    lastMentionKeyRef.current = null;
    pendingCaretRef.current = result.caret;
    setMention(null);
    onDraftChange(result.value);
  }

  function handleChange(event: ChangeEvent<HTMLTextAreaElement>): void {
    onDraftChange(event.currentTarget.value);
    refreshMention(event.currentTarget);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (isMentionOpen) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setActiveIndex((index) => (index + 1) % mentionMatches.length);
        return;
      }

      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setActiveIndex(
          (index) => (index - 1 + mentionMatches.length) % mentionMatches.length,
        );
        return;
      }

      if (event.key === 'Escape') {
        event.preventDefault();
        setMention(null);
        lastMentionKeyRef.current = null;
        return;
      }

      // Ctrl/⌘+Enter всё ещё отправляет ход даже при открытом меню.
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        onSubmit();
        return;
      }

      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        acceptMention(mentionMatches[safeActiveIndex] ?? mentionMatches[0]!);
        return;
      }
    }

    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      onSubmit();
    }
  }

  return (
    <div className={styles.composer}>
      {errorMessage ? <p className={styles.runtimeError}>{errorMessage}</p> : null}
      {isCompleting ? (
        <div className={styles.composerCompleting} role="status">
          <span className={styles.composerCompletingLabel}>
            <LoaderCircle
              aria-hidden="true"
              className={styles.composerFinalizingSpinner}
              size={15}
            />
            Идёт сбор итогов сцены
          </span>
          {onOpenCompletionReview ? (
            <Button onClick={onOpenCompletionReview} variant="secondary">
              Открыть экран завершения
            </Button>
          ) : null}
        </div>
      ) : null}
      {isFinalizing ? (
        <p className={styles.composerFinalizing} role="status">
          <LoaderCircle aria-hidden="true" className={styles.composerFinalizingSpinner} size={15} />
          Обновляю состояние сцены…
        </p>
      ) : null}
      {isAdvancing ? (
        <p className={styles.composerFinalizing} role="status">
          <LoaderCircle aria-hidden="true" className={styles.composerFinalizingSpinner} size={15} />
          Сцена движется сама…
        </p>
      ) : null}
      <div className={styles.composerField} ref={fieldRef}>
        {isMentionOpen ? (
          <ul aria-label="Персонажи сцены" className={styles.mentionMenu} role="listbox">
            {mentionMatches.map((name, index) => (
              <li key={name} role="presentation">
                <button
                  aria-selected={index === safeActiveIndex}
                  className={styles.mentionOption}
                  data-active={index === safeActiveIndex}
                  onClick={() => acceptMention(name)}
                  onMouseDown={(event) => event.preventDefault()}
                  role="option"
                  type="button"
                >
                  {name}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <ComposerBase
          aria-label="Действие игрока"
          disabled={isDisabled || isBusy}
          onChange={handleChange}
          onClick={(event) => refreshMention(event.currentTarget)}
          onKeyDown={handleKeyDown}
          onKeyUp={(event) => refreshMention(event.currentTarget)}
          placeholder={
            isReadOnly
              ? 'Сцена завершена'
              : isCompleting
                ? 'Идёт сбор итогов сцены'
                : getSceneComposerPlaceholder(playerRole)
          }
          surfaceClassName={styles.composerSurface}
          trailingActions={
            showStop ? (
              <IconButton
                className={styles.composerActions}
                disabled={isCancelling}
                label="Остановить генерацию"
                onClick={onCancel}
              >
                <Square aria-hidden="true" size={18} />
              </IconButton>
            ) : isFinalizing || isAdvancing ? (
              <span aria-hidden="true" className={styles.composerActions}>
                <LoaderCircle className={styles.composerFinalizingSpinner} size={18} />
              </span>
            ) : (
              <span className={styles.composerActions}>
                {showAdvance ? (
                  <IconButton
                    className={advanceHintLabel ? styles.advanceHinted : undefined}
                    disabled={isBusy}
                    label={
                      advanceHintLabel
                        ? `«${advanceHintLabel}» рвётся высказаться — переждать (сцена движется сама)`
                        : 'Переждать — сцена движется сама (НПС действуют по своей повестке)'
                    }
                    onClick={onAdvanceScene}
                  >
                    <Hourglass aria-hidden="true" size={18} />
                  </IconButton>
                ) : null}
                <IconButton
                  disabled={isSubmitDisabled}
                  label="Отправить действие"
                  onClick={onSubmit}
                >
                  <Send aria-hidden="true" size={18} />
                </IconButton>
              </span>
            )
          }
          value={draft}
        />
      </div>
    </div>
  );
}
