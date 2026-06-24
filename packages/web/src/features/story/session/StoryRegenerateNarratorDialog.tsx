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

export function StoryRegenerateNarratorDialog({
  error,
  isSaving,
  onClose,
  onSubmit,
}: {
  readonly error: string | null;
  readonly isSaving: boolean;
  readonly onClose: () => void;
  readonly onSubmit: (instructions: string) => void;
}): JSX.Element {
  const [instructions, setInstructions] = useState('');
  const titleId = 'story-regenerate-narrator-title';

  return (
    <ModalBackdrop>
      <ModalDialog labelledBy={titleId}>
        <ModalHeader
          closeLabel="Закрыть"
          onClose={onClose}
          title="Перегенерировать ответ"
          titleId={titleId}
        />
        <ModalBody>
          <div className={styles.roleForm}>
            <label className={styles.roleField}>
              <span>Указания (необязательно)</span>
              <textarea
                aria-label="Указания"
                disabled={isSaving}
                onChange={(event) => setInstructions(event.currentTarget.value)}
                placeholder="Можно оставить пустым — тогда ход просто перегенерируется заново."
                rows={5}
                value={instructions}
              />
            </label>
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
            disabled={isSaving}
            onClick={() => onSubmit(instructions.trim())}
            variant="primary"
          >
            <RefreshCw
              aria-hidden="true"
              className={isSaving ? styles.messageActionSpinner : undefined}
              size={16}
            />
            {isSaving ? 'Перегенерирую...' : 'Перегенерировать'}
          </Button>
        </ModalFooter>
      </ModalDialog>
    </ModalBackdrop>
  );
}
