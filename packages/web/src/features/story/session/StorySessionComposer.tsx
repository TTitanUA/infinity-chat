import { LoaderCircle, Send, Square } from 'lucide-react';
import type { JSX, KeyboardEvent } from 'react';
import { ComposerBase, IconButton } from '@shared/ui';
import styles from '../StorySessionScreen.module.css';
import { getSceneComposerPlaceholder, type ScenePlayerRoleDraft } from './story-scene-player-role';

type StorySessionComposerProps = {
  readonly draft: string;
  readonly errorMessage: string | null;
  readonly isCancelling?: boolean;
  readonly isFinalizing?: boolean;
  readonly isReadOnly: boolean;
  readonly isSending: boolean;
  readonly onCancel?: () => void;
  readonly onDraftChange: (draft: string) => void;
  readonly onSubmit: () => void;
  readonly playerRole: ScenePlayerRoleDraft;
};

export function StorySessionComposer({
  draft,
  errorMessage,
  isCancelling = false,
  isFinalizing = false,
  isReadOnly,
  isSending,
  onCancel,
  onDraftChange,
  onSubmit,
  playerRole,
}: StorySessionComposerProps): JSX.Element {
  const isSubmitDisabled = isReadOnly || isSending || draft.trim().length === 0;
  // Пока проза генерируется — «Отправить» превращается в «Стоп» (полный откат хода на сервере).
  // На фазе фонового извлечения (проза уже готова) «Стоп» убираем — ход дожимается, не прерываем.
  const showStop = isSending && !isFinalizing && onCancel !== undefined;

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      onSubmit();
    }
  }

  return (
    <div className={styles.composer}>
      {errorMessage ? <p className={styles.runtimeError}>{errorMessage}</p> : null}
      {isFinalizing ? (
        <p className={styles.composerFinalizing} role="status">
          <LoaderCircle aria-hidden="true" className={styles.composerFinalizingSpinner} size={15} />
          Обновляю состояние сцены…
        </p>
      ) : null}
      <ComposerBase
        aria-label="Действие игрока"
        disabled={isReadOnly || isSending}
        onChange={(event) => onDraftChange(event.currentTarget.value)}
        onKeyDown={handleKeyDown}
        placeholder={isReadOnly ? 'Сцена завершена' : getSceneComposerPlaceholder(playerRole)}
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
          ) : isFinalizing ? (
            <span aria-hidden="true" className={styles.composerActions}>
              <LoaderCircle className={styles.composerFinalizingSpinner} size={18} />
            </span>
          ) : (
            <IconButton
              className={styles.composerActions}
              disabled={isSubmitDisabled}
              label="Отправить действие"
              onClick={onSubmit}
            >
              <Send aria-hidden="true" size={18} />
            </IconButton>
          )
        }
        value={draft}
      />
    </div>
  );
}
