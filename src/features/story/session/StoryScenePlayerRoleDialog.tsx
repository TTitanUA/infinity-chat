import { CheckCircle2 } from 'lucide-react';
import type { JSX } from 'react';
import type { IpcResponse } from '@shared/ipc';
import { formatStoryEntityRef } from '@shared/story-entity-refs';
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
  sceneRoleModeOptions,
  type ScenePlayerRoleDraft,
  type ScenePlayerRoleMode,
} from './story-scene-player-role';

export function StoryScenePlayerRoleDialog({
  characters,
  error,
  isSaving,
  onCancel,
  onCharacterChange,
  onModeChange,
  onRoleChange,
  onSave,
  role,
}: {
  readonly characters: readonly IpcResponse<'storyCodex:listEntities'>[number][];
  readonly error: string | null;
  readonly isSaving: boolean;
  readonly onCancel: () => void;
  readonly onCharacterChange: (characterId: string) => void;
  readonly onModeChange: (mode: ScenePlayerRoleMode) => void;
  readonly onRoleChange: (patch: Partial<ScenePlayerRoleDraft>) => void;
  readonly onSave: () => void;
  readonly role: ScenePlayerRoleDraft;
}): JSX.Element {
  const titleId = 'story-scene-role-title';

  return (
    <ModalBackdrop>
      <ModalDialog labelledBy={titleId}>
        <ModalHeader
          closeLabel="Закрыть"
          onClose={onCancel}
          title="Роль игрока в сцене"
          titleId={titleId}
        />
        <ModalBody>
          <div className={styles.roleForm}>
            <label className={styles.roleField}>
              <span>Режим</span>
              <select
                aria-label="Режим роли игрока"
                onChange={(event) => onModeChange(event.currentTarget.value as ScenePlayerRoleMode)}
                value={role.playerRoleMode}
              >
                {sceneRoleModeOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className={styles.roleField}>
              <span>Персонаж</span>
              <select
                aria-label="Персонаж игрока"
                disabled={role.playerRoleMode !== 'character'}
                onChange={(event) => onCharacterChange(event.currentTarget.value)}
                value={role.playerRoleEntityId ?? ''}
              >
                <option value="">Без привязки</option>
                {characters.map((character) => (
                  <option key={character.id} value={character.id}>
                    {formatStoryEntityRef(character)}
                  </option>
                ))}
              </select>
            </label>
            <label className={styles.roleField}>
              <span>Название роли</span>
              <input
                aria-label="Название роли игрока"
                onChange={(event) => onRoleChange({ playerRoleLabel: event.currentTarget.value })}
                value={role.playerRoleLabel}
              />
            </label>
            <label className={styles.roleField}>
              <span>Инструкции роли</span>
              <textarea
                aria-label="Инструкции роли игрока"
                onChange={(event) =>
                  onRoleChange({ playerRoleInstructions: event.currentTarget.value })
                }
                rows={5}
                value={role.playerRoleInstructions}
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
            {isSaving ? 'Сохраняю...' : 'Сохранить роль'}
          </Button>
        </ModalFooter>
      </ModalDialog>
    </ModalBackdrop>
  );
}
