import { CheckCircle2 } from 'lucide-react';
import type { JSX } from 'react';
import { storyParameterToneValues } from '@shared/story-parameters-vocabulary';
import {
  STORY_SCENE_MAX_REACTORS_MAX,
  STORY_SCENE_MAX_REACTORS_MIN,
} from '@shared/story-settings';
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
import { StorySceneToneCombobox } from './StorySceneToneCombobox';
import {
  parseSceneToneTags,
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
              <span>Живость массовки (сколько НПС отвечают за ход)</span>
              <input
                aria-label="Живость массовки: максимум реагирующих НПС за ход"
                max={STORY_SCENE_MAX_REACTORS_MAX}
                min={STORY_SCENE_MAX_REACTORS_MIN}
                onChange={(event) => {
                  const next = Number.parseInt(event.currentTarget.value, 10);

                  if (Number.isFinite(next)) {
                    onDirectionChange({
                      maxReactors: Math.min(
                        Math.max(next, STORY_SCENE_MAX_REACTORS_MIN),
                        STORY_SCENE_MAX_REACTORS_MAX,
                      ),
                    });
                  }
                }}
                step={1}
                type="number"
                value={direction.maxReactors}
              />
            </label>
            <div className={styles.roleField}>
              <span id="story-scene-direction-tone">Тон</span>
              <StorySceneToneCombobox
                ariaLabel="Тон сцены"
                disabled={isSaving}
                onChange={(tags) => onDirectionChange({ toneTagsText: tags.join(', ') })}
                options={storyParameterToneValues}
                value={parseSceneToneTags(direction.toneTagsText)}
              />
            </div>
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
