import { RotateCcw } from 'lucide-react';
import type { JSX } from 'react';
import {
  Button,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
} from '@shared/ui';
import styles from '../StorySessionScreen.module.css';

// Confirm-модалка отката живой сцены к подготовке (00plans/story-scene-reset-redesign-plan.md):
// перечисляет, что будет удалено, и предупреждает о необратимости. Сам RPC и чистка кэшей — в
// контейнере (StorySessionScreen), сюда приходят только статус выполнения и ошибка.
export function StorySessionResetSceneDialog({
  error,
  isResetting,
  onCancel,
  onConfirm,
}: {
  readonly error: string | null;
  readonly isResetting: boolean;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}): JSX.Element {
  const titleId = 'story-session-reset-scene-title';

  return (
    <ModalBackdrop>
      <ModalDialog labelledBy={titleId}>
        <ModalHeader
          closeLabel="Закрыть"
          onClose={onCancel}
          title="Откатить сцену к подготовке?"
          titleId={titleId}
        />
        <ModalBody>
          <p>
            Все ходы сцены будут удалены: сообщения, память сцены, сводки, состояние и применённая
            по ходам психика. Подготовка сцены сохранится, но её нужно будет заново подтвердить.
            Действие необратимо.
          </p>
          {error ? (
            <p className={styles.runtimeError} role="alert">
              {error}
            </p>
          ) : null}
        </ModalBody>
        <ModalFooter>
          <Button disabled={isResetting} onClick={onCancel} variant="ghost">
            Отмена
          </Button>
          <Button disabled={isResetting} onClick={onConfirm} variant="primary">
            <RotateCcw aria-hidden="true" size={16} />
            {isResetting ? 'Откатываю...' : 'Откатить'}
          </Button>
        </ModalFooter>
      </ModalDialog>
    </ModalBackdrop>
  );
}
