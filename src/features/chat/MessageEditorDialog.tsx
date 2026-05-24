import type { JSX } from 'react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Button,
  FormActions,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
} from '@shared/ui';
import styles from './ChatScreen.module.css';

type MessageEditorDialogProps = {
  readonly initialContent: string;
  readonly isSaving: boolean;
  readonly onClose: () => void;
  readonly onSave: (content: string) => void;
  readonly title: string;
};

export function MessageEditorDialog({
  initialContent,
  isSaving,
  onClose,
  onSave,
  title,
}: MessageEditorDialogProps): JSX.Element {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(initialContent);
  const trimmedDraft = draft.trim();

  return (
    <ModalBackdrop>
      <ModalDialog className={styles.messageEditorDialog} labelledBy="message-editor-title">
        <ModalHeader
          closeLabel={t('chat.messageEditorClose')}
          onClose={onClose}
          title={title}
          titleId="message-editor-title"
        />
        <ModalBody className={styles.messageEditorBody}>
          <label className={styles.messageEditorField}>
            <span>{t('chat.messageEditorLabel')}</span>
            <textarea
              className={styles.messageEditorTextarea}
              onChange={(event) => setDraft(event.target.value)}
              value={draft}
            />
          </label>
        </ModalBody>
        <ModalFooter>
          <FormActions>
            <Button disabled={isSaving} onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button
              disabled={isSaving || trimmedDraft.length === 0}
              onClick={() => onSave(trimmedDraft)}
              variant="primary"
            >
              {t('chat.messageEditorSave')}
            </Button>
          </FormActions>
        </ModalFooter>
      </ModalDialog>
    </ModalBackdrop>
  );
}
