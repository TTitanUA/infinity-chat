import { CheckCircle2, RefreshCw, Save, X } from 'lucide-react';
import type { JSX } from 'react';
import { useState } from 'react';
import {
  Badge,
  Button,
  EmptyState,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
  StatusChip,
} from '@shared/ui';
import {
  formatSceneCheckpointRangeLabel,
  formatSceneCheckpointStatusLabel,
  type StorySceneCheckpoint,
} from './story-scene-checkpoint-model';
import styles from './StorySessionScreen.module.css';

export type SceneCheckpointReviewAction = 'approve' | 'exclude' | 'regenerate' | 'update';

export function StorySceneCheckpointDialog({
  checkpoints,
  error,
  isLoading,
  isRefreshing,
  onApprove,
  onClose,
  onExclude,
  onRegenerate,
  onUpdate,
  reviewError,
  reviewPendingAction,
  reviewPendingCheckpointId,
}: {
  readonly checkpoints: readonly StorySceneCheckpoint[];
  readonly error: string | null;
  readonly isLoading: boolean;
  readonly isRefreshing: boolean;
  readonly onApprove: (checkpointId: string) => void;
  readonly onClose: () => void;
  readonly onExclude: (checkpointId: string) => void;
  readonly onRegenerate: (checkpointId: string, instructions: string) => void;
  readonly onUpdate: (checkpointId: string, content: string) => void;
  readonly reviewError: string | null;
  readonly reviewPendingAction: SceneCheckpointReviewAction | null;
  readonly reviewPendingCheckpointId: string | null;
}): JSX.Element {
  const titleId = 'story-scene-checkpoints-title';
  const [draftById, setDraftById] = useState<Record<string, string>>({});
  const [instructionsById, setInstructionsById] = useState<Record<string, string>>({});
  const isAnyReviewPending = reviewPendingCheckpointId !== null;

  return (
    <ModalBackdrop>
      <ModalDialog labelledBy={titleId}>
        <ModalHeader
          closeLabel="Закрыть"
          onClose={onClose}
          title="Сводки сцены"
          titleId={titleId}
        />
        <ModalBody>
          <div className={styles.sceneCheckpoints}>
            {error ? (
              <StatusChip dotLabel={error} role="alert" tone="warning">
                {error}
              </StatusChip>
            ) : null}
            {error ? null : isLoading ? (
              <EmptyState title="Загрузка сводок" />
            ) : checkpoints.length === 0 ? (
              <EmptyState
                description="Закрытые фрагменты сцены пока не сжаты. Сводки появятся после нескольких ходов."
                title="Сводок пока нет"
              />
            ) : (
              <div className={styles.sceneCheckpointList}>
                {checkpoints.map((checkpoint) => {
                  const isPending = reviewPendingCheckpointId === checkpoint.id;
                  const isUpdating = isPending && reviewPendingAction === 'update';
                  const isApproving = isPending && reviewPendingAction === 'approve';
                  const isExcluding = isPending && reviewPendingAction === 'exclude';
                  const isRegenerating = isPending && reviewPendingAction === 'regenerate';
                  const draft = draftById[checkpoint.id] ?? checkpoint.content;
                  const instructions = instructionsById[checkpoint.id] ?? '';
                  const isDraftChanged = draft.trim() !== checkpoint.content.trim();
                  const isExcluded = checkpoint.metadata.excludedFromCompletion;

                  return (
                    <section className={styles.sceneCheckpointItem} key={checkpoint.id}>
                      <div className={styles.sceneCheckpointHeader}>
                        <div className={styles.sceneCheckpointTitleBlock}>
                          <h3 className={styles.sceneCheckpointTitle}>
                            {formatSceneCheckpointRangeLabel(checkpoint)}
                          </h3>
                          <span className={styles.sceneCheckpointId}>{checkpoint.id}</span>
                        </div>
                        <div className={styles.sceneCheckpointBadges}>
                          <StatusChip
                            dotLabel={formatSceneCheckpointStatusLabel(
                              checkpoint.metadata.reviewStatus,
                            )}
                            tone={isExcluded ? 'warning' : 'info'}
                          >
                            {formatSceneCheckpointStatusLabel(checkpoint.metadata.reviewStatus)}
                          </StatusChip>
                          <Badge
                            tone={checkpoint.metadata.source === 'completion' ? 'success' : 'info'}
                          >
                            {checkpoint.metadata.source === 'completion' ? 'финал' : 'фон'}
                          </Badge>
                        </div>
                      </div>

                      <label className={styles.sceneCheckpointField}>
                        <span>Текст сводки</span>
                        <textarea
                          aria-label={`Текст сводки ${formatSceneCheckpointRangeLabel(checkpoint)}`}
                          onChange={(event) =>
                            setDraftById((current) => ({
                              ...current,
                              [checkpoint.id]: event.target.value,
                            }))
                          }
                          value={draft}
                        />
                      </label>

                      <label className={styles.sceneCheckpointField}>
                        <span>Указания для перегенерации</span>
                        <textarea
                          aria-label={`Указания для перегенерации ${formatSceneCheckpointRangeLabel(
                            checkpoint,
                          )}`}
                          onChange={(event) =>
                            setInstructionsById((current) => ({
                              ...current,
                              [checkpoint.id]: event.target.value,
                            }))
                          }
                          value={instructions}
                        />
                      </label>

                      <div className={styles.sceneCheckpointActions}>
                        <Button
                          disabled={
                            isAnyReviewPending || !isDraftChanged || draft.trim().length === 0
                          }
                          onClick={() => onUpdate(checkpoint.id, draft)}
                          variant="secondary"
                        >
                          <Save aria-hidden="true" size={16} />
                          {isUpdating ? 'Сохраняю...' : 'Сохранить'}
                        </Button>
                        <Button
                          disabled={isAnyReviewPending || isExcluded}
                          onClick={() => onApprove(checkpoint.id)}
                          variant="secondary"
                        >
                          <CheckCircle2 aria-hidden="true" size={16} />
                          {isApproving ? 'Принимаю...' : 'Принять'}
                        </Button>
                        <Button
                          disabled={isAnyReviewPending}
                          onClick={() => onRegenerate(checkpoint.id, instructions)}
                          variant="secondary"
                        >
                          <RefreshCw aria-hidden="true" size={16} />
                          {isRegenerating ? 'Запускаю...' : 'Перегенерировать'}
                        </Button>
                        <Button
                          disabled={isAnyReviewPending || isExcluded}
                          onClick={() => onExclude(checkpoint.id)}
                          variant="ghost"
                        >
                          <X aria-hidden="true" size={16} />
                          {isExcluding ? 'Исключаю...' : 'Исключить'}
                        </Button>
                      </div>
                    </section>
                  );
                })}
              </div>
            )}
            {reviewError ? (
              <StatusChip
                className={styles.sceneCheckpointError}
                dotLabel={reviewError}
                role="alert"
                tone="warning"
              >
                {reviewError}
              </StatusChip>
            ) : null}
          </div>
        </ModalBody>
        <ModalFooter>
          {isRefreshing && !isLoading ? (
            <span className={styles.sceneCheckpointRefresh}>Обновляю...</span>
          ) : null}
          <Button onClick={onClose} variant="secondary">
            <X aria-hidden="true" size={16} />
            Закрыть
          </Button>
        </ModalFooter>
      </ModalDialog>
    </ModalBackdrop>
  );
}
