import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';
import type { IpcResponse } from '@shared/ipc';
import { ModalBackdrop, ModalBody, ModalDialog, ModalHeader, StatusChip } from '@shared/ui';
import { formatTokenCount } from './chat-context-state-model';
import styles from './ChatScreen.module.css';

type SessionModelDialogProps = {
  readonly currentModelId: string | null;
  readonly isSaving: boolean;
  readonly models: Readonly<IpcResponse<'providers:listModels'>>;
  readonly onClose: () => void;
  readonly onSelect: (modelId: string) => void;
};

export function SessionModelDialog({
  currentModelId,
  isSaving,
  models,
  onClose,
  onSelect,
}: SessionModelDialogProps): JSX.Element {
  const { t } = useTranslation();
  const chatModels = models.filter((model) => model.modelType === 'chat');

  return (
    <ModalBackdrop>
      <ModalDialog className={styles.sessionModelDialog} labelledBy="session-model-title">
        <ModalHeader
          closeLabel={t('common.cancel')}
          onClose={onClose}
          title={t('chat.sessionModelTitle')}
          titleId="session-model-title"
        />
        <ModalBody className={styles.sessionModelBody}>
          {chatModels.length === 0 ? (
            <p className={styles.sessionModelEmpty}>
              У выбранного провайдера нет доступных моделей чата.
            </p>
          ) : (
            <div className={styles.sessionModelList}>
              {chatModels.map((model) => {
                const isCurrent = model.id === currentModelId;

                return (
                  <button
                    aria-label={model.displayName}
                    className={styles.sessionModelOption}
                    disabled={isSaving || isCurrent}
                    key={model.id}
                    onClick={() => onSelect(model.id)}
                    type="button"
                  >
                    <span className={styles.sessionModelOptionText}>
                      <span className={styles.sessionModelOptionTitle}>{model.displayName}</span>
                      <span className={styles.sessionModelOptionMeta}>
                        {formatTokenCount(model.contextWindow ?? 0)} токенов
                      </span>
                    </span>
                    {isCurrent ? (
                      <StatusChip dotLabel="Текущая" tone="success">
                        Текущая
                      </StatusChip>
                    ) : null}
                  </button>
                );
              })}
            </div>
          )}
        </ModalBody>
      </ModalDialog>
    </ModalBackdrop>
  );
}
