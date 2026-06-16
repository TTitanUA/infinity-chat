import type { JSX } from 'react';
import { formatTokenCount } from '@features/chat/chat-context-state-model';
import type { IpcResponse } from '@shared/ipc';
import { ModalBackdrop, ModalBody, ModalDialog, ModalHeader, StatusChip } from '@shared/ui';
import styles from '../StorySessionScreen.module.css';

export type StorySceneModel = IpcResponse<'models:getProviderSelections'>['selectedModels'][number];

export function StorySceneModelDialog({
  currentModelId,
  isSaving,
  models,
  onClose,
  onSelect,
}: {
  readonly currentModelId: string | null;
  readonly isSaving: boolean;
  readonly models: readonly StorySceneModel[];
  readonly onClose: () => void;
  readonly onSelect: (modelId: string) => void;
}): JSX.Element {
  const titleId = 'story-scene-model-title';
  const chatModels = models.filter((model) => model.modelType === 'chat');

  return (
    <ModalBackdrop>
      <ModalDialog className={styles.modelDialog} labelledBy={titleId}>
        <ModalHeader
          closeLabel="Закрыть"
          onClose={onClose}
          title="Модель проекта"
          titleId={titleId}
        />
        <ModalBody className={styles.modelBody}>
          <p className={styles.directionHint}>
            Модель меняется на уровне проекта и применяется к следующим ходам сцены.
          </p>
          {chatModels.length === 0 ? (
            <p className={styles.modelEmpty}>
              У провайдера проекта нет доступных моделей чата. Добавьте их в настройках провайдера.
            </p>
          ) : (
            <div className={styles.modelList}>
              {chatModels.map((model) => {
                const isCurrent = model.id === currentModelId;

                return (
                  <button
                    aria-label={model.displayName}
                    className={styles.modelOption}
                    data-current={isCurrent}
                    disabled={isSaving || isCurrent}
                    key={model.id}
                    onClick={() => onSelect(model.id)}
                    type="button"
                  >
                    <span className={styles.modelOptionText}>
                      <span className={styles.modelOptionTitle}>{model.displayName}</span>
                      <span className={styles.modelOptionMeta}>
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
