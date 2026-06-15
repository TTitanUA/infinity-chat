import { CheckCircle2 } from 'lucide-react';
import type { JSX } from 'react';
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
import {
  sceneTempoOptions,
  type SceneDirectionFormDraft,
  type SceneTempo,
} from './story-scene-direction';

export function StorySceneDirectionDialog({
  direction,
  error,
  isSaving,
  onCancel,
  onDirectionChange,
  onSave,
}: {
  readonly direction: SceneDirectionFormDraft;
  readonly error: string | null;
  readonly isSaving: boolean;
  readonly onCancel: () => void;
  readonly onDirectionChange: (patch: Partial<SceneDirectionFormDraft>) => void;
  readonly onSave: () => void;
}): JSX.Element {
  const titleId = 'story-scene-direction-title';

  return (
    <ModalBackdrop>
      <ModalDialog labelledBy={titleId}>
        <ModalHeader
          closeLabel="Закрыть"
          onClose={onCancel}
          title="Тон и темп сцены"
          titleId={titleId}
        />
        <ModalBody>
          <div className={styles.roleForm}>
            <p className={styles.directionHint}>
              Постоянная авторская режиссура: нарратор учитывает её каждый ход. Разовую правку
              удобнее задавать через <code>(OOC: ...)</code> в действии.
            </p>
            <label className={styles.roleField}>
              <span>Темп</span>
              <select
                aria-label="Темп сцены"
                onChange={(event) =>
                  onDirectionChange({ tempo: event.currentTarget.value as SceneTempo })
                }
                value={direction.tempo}
              >
                {sceneTempoOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className={styles.roleField}>
              <span>Тон (теги через запятую)</span>
              <input
                aria-label="Тон сцены"
                onChange={(event) => onDirectionChange({ toneTagsText: event.currentTarget.value })}
                placeholder="например: тёплый, напряжённый, ироничный"
                value={direction.toneTagsText}
              />
            </label>
            <label className={styles.roleField}>
              <span>Авторская заметка</span>
              <textarea
                aria-label="Заметка о тоне и темпе"
                onChange={(event) => onDirectionChange({ notes: event.currentTarget.value })}
                placeholder="Держи подтекст, не торопи развязку, больше внутренних реакций."
                rows={4}
                value={direction.notes}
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
          <Button disabled={isSaving} onClick={onCancel} variant="ghost">
            Отмена
          </Button>
          <Button disabled={isSaving} onClick={onSave} variant="primary">
            <CheckCircle2 aria-hidden="true" size={16} />
            {isSaving ? 'Сохраняю...' : 'Сохранить тон и темп'}
          </Button>
        </ModalFooter>
      </ModalDialog>
    </ModalBackdrop>
  );
}
