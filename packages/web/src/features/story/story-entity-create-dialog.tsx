import { useState, type JSX } from 'react';
import { Plus } from 'lucide-react';
import type { IpcResponse } from '@shared/ipc';
import type { StoryEntityKindId } from '@shared/story-codex';
import {
  Button,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
  TextInput,
} from '@shared/ui';
import styles from './StoryEntityWikiScreen.module.css';

export type StoryCreatedEntity = IpcResponse<'storyCodex:createEntity'>;

/**
 * Ручное создание сущности ЛЮБОГО вида (не только персонажа): классический StoryCodexDrawer умеет
 * только character (вкладки Персонажи/События/Связи), поэтому локации/группы/предметы/канон/линии
 * руками создать было негде — только через copilot draft.extract. Диалог с выбором вида закрывает
 * это на обзорном экране мира (StoryWorldWikiScreen).
 *
 * Только виды со СВОИМ вики-экраном: species/magic-system — абстрактные тематические сущности без
 * поверхности редактирования (createCodexEntityNavigator для них no-op), созданные вручную они
 * повисли бы в TOC без возможности открыть.
 */
const CREATABLE_KINDS: readonly { readonly id: StoryEntityKindId; readonly label: string }[] = [
  { id: 'character', label: 'Персонаж' },
  { id: 'location', label: 'Локация' },
  { id: 'faction', label: 'Группа' },
  { id: 'item', label: 'Предмет' },
  { id: 'rule', label: 'Факт канона' },
  { id: 'quest', label: 'Сюжетная линия' },
];

export function StoryEntityCreateDialog({
  onCancel,
  onCreated,
  projectId,
}: {
  readonly onCancel: () => void;
  readonly onCreated: (entity: StoryCreatedEntity) => void;
  readonly projectId: string;
}): JSX.Element {
  const [kindId, setKindId] = useState<StoryEntityKindId>('character');
  const [label, setLabel] = useState('');
  const [summary, setSummary] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const formId = 'story-entity-create-form';
  const canSubmit = label.trim().length > 0 && !saving;

  async function handleCreate(): Promise<void> {
    const trimmedLabel = label.trim();

    if (trimmedLabel.length === 0 || saving) {
      return;
    }

    setSaving(true);
    setError('');

    try {
      const created = await window.infinity.storyCodex.createEntity({
        projectId,
        kindId,
        label: trimmedLabel,
        summary: summary.trim(),
        // Персонаж читает имя лида из attributes.name (как классический дровер); у прочих видов имя
        // сущности — это label, отдельного attributes.name им не нужно.
        ...(kindId === 'character' ? { attributes: { name: trimmedLabel } } : {}),
      });

      onCreated(created);
    } catch (caught) {
      setError(
        caught instanceof Error && caught.message.length > 0
          ? caught.message
          : 'Не удалось создать сущность.',
      );
      setSaving(false);
    }
  }

  return (
    <ModalBackdrop>
      <ModalDialog labelledBy="story-entity-create-title">
        <ModalHeader
          closeLabel="Закрыть"
          onClose={onCancel}
          title="Новая сущность"
          titleId="story-entity-create-title"
        />
        <ModalBody>
          <form
            className={styles.createEntityForm}
            id={formId}
            onSubmit={(event) => {
              event.preventDefault();
              void handleCreate();
            }}
          >
            <label className={styles.createEntityField}>
              <span>Вид</span>
              <select
                disabled={saving}
                onChange={(event) => setKindId(event.currentTarget.value as StoryEntityKindId)}
                value={kindId}
              >
                {CREATABLE_KINDS.map((kind) => (
                  <option key={kind.id} value={kind.id}>
                    {kind.label}
                  </option>
                ))}
              </select>
            </label>
            <label className={styles.createEntityField}>
              <span>Название</span>
              <TextInput
                aria-label="Название"
                disabled={saving}
                onChange={(event) => setLabel(event.currentTarget.value)}
                value={label}
              />
            </label>
            <label className={styles.createEntityField}>
              <span>Краткое описание</span>
              <textarea
                aria-label="Краткое описание"
                disabled={saving}
                onChange={(event) => setSummary(event.currentTarget.value)}
                rows={3}
                value={summary}
              />
            </label>
          </form>
          {error.length > 0 ? (
            <p className={styles.saveError} role="alert">
              {error}
            </p>
          ) : null}
        </ModalBody>
        <ModalFooter>
          <Button disabled={saving} onClick={onCancel} variant="ghost">
            Отмена
          </Button>
          <Button disabled={!canSubmit} form={formId} type="submit" variant="primary">
            <Plus size={16} aria-hidden="true" />
            {saving ? 'Создаю...' : 'Создать'}
          </Button>
        </ModalFooter>
      </ModalDialog>
    </ModalBackdrop>
  );
}
