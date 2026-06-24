import { RefreshCw } from 'lucide-react';
import { useState, type JSX } from 'react';
import {
  Button,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
  StatusChip,
} from '@shared/ui';
import styles from '../StorySessionScreen.module.css';

/**
 * Правка последнего хода игрока с перегенерацией ответа на его основе (через
 * storyRuntime:rollbackToMessage): меняем текст хода, удаляем всё после него и заново гоняем
 * нарратора. Нужно прежде всего для исправления опечаток в действии игрока.
 */
export function StoryEditTurnDialog({
  error,
  initialContent,
  isSaving,
  onClose,
  onSubmit,
}: {
  readonly error: string | null;
  readonly initialContent: string;
  readonly isSaving: boolean;
  readonly onClose: () => void;
  readonly onSubmit: (content: string) => void;
}): JSX.Element {
  const [content, setContent] = useState(initialContent);
  const trimmed = content.trim();
  const titleId = 'story-edit-turn-title';

  return (
    <ModalBackdrop>
      <ModalDialog labelledBy={titleId}>
        <ModalHeader
          closeLabel="Закрыть"
          onClose={onClose}
          title="Изменить ход и перегенерировать"
          titleId={titleId}
        />
        <ModalBody>
          <div className={styles.roleForm}>
            <label className={styles.roleField}>
              <span>Действие игрока</span>
              <textarea
                aria-label="Действие игрока"
                disabled={isSaving}
                onChange={(event) => setContent(event.currentTarget.value)}
                rows={5}
                value={content}
              />
            </label>
            <p className={styles.directionHint}>
              Ответ нарратора и всё после этого хода будут перегенерированы заново.
            </p>
            {error ? (
              <StatusChip dotLabel={error} role="alert" tone="warning">
                {error}
              </StatusChip>
            ) : null}
          </div>
        </ModalBody>
        <ModalFooter>
          <Button disabled={isSaving} onClick={onClose} variant="ghost">
            Отмена
          </Button>
          <Button
            disabled={isSaving || trimmed.length === 0}
            onClick={() => onSubmit(trimmed)}
            variant="primary"
          >
            <RefreshCw
              aria-hidden="true"
              className={isSaving ? styles.messageActionSpinner : undefined}
              size={16}
            />
            {isSaving ? 'Перегенерирую...' : 'Сохранить и перегенерировать'}
          </Button>
        </ModalFooter>
      </ModalDialog>
    </ModalBackdrop>
  );
}
