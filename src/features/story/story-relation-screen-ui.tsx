import type { FormEventHandler, JSX } from 'react';
import type { StoryEntityVisibility } from '@shared/story-codex';
import {
  Button,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
  TextInput,
} from '@shared/ui';
import styles from './StoryCharacterScreen.module.css';
import type { RelationForm } from './story-relation-screen-model';

export type RelationEntityOption = {
  readonly id: string;
  readonly label: string;
};

export type RelationFormPatch = Partial<Omit<RelationForm, 'attributes'>>;
export type RelationAttributesPatch = Partial<RelationForm['attributes']>;

export function StoryRelationScreenContent({
  entityOptions,
  form,
  onAttributesChange,
  onFormChange,
  onSubmit,
}: {
  readonly entityOptions: readonly RelationEntityOption[];
  readonly form: RelationForm;
  readonly onAttributesChange: (patch: RelationAttributesPatch) => void;
  readonly onFormChange: (patch: RelationFormPatch) => void;
  readonly onSubmit: FormEventHandler<HTMLFormElement>;
}): JSX.Element {
  const entityNameById = new Map(entityOptions.map((entity) => [entity.id, entity.label] as const));

  return (
    <form className={styles.form} onSubmit={onSubmit}>
      <section className={styles.block}>
        <h2>Участники</h2>
        <div className={styles.twoColumns}>
          <label className={styles.field}>
            <span>Откуда</span>
            <select
              disabled
              onChange={(event) => onFormChange({ sourceEntityId: event.currentTarget.value })}
              value={form.sourceEntityId}
            >
              {entityOptions.map((entity) => (
                <option key={entity.id} value={entity.id}>
                  {entity.label}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.field}>
            <span>Куда</span>
            <select
              disabled
              onChange={(event) => onFormChange({ targetEntityId: event.currentTarget.value })}
              value={form.targetEntityId}
            >
              {entityOptions.map((entity) => (
                <option key={entity.id} value={entity.id}>
                  {entity.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <dl className={styles.summaryList}>
          <SummaryRow
            label="Источник"
            value={entityNameById.get(form.sourceEntityId) ?? 'Не найдено'}
          />
          <SummaryRow
            label="Цель"
            value={entityNameById.get(form.targetEntityId) ?? 'Не найдено'}
          />
        </dl>
      </section>

      <section className={styles.block}>
        <h2>Профиль связи</h2>
        <div className={styles.twoColumns}>
          <label className={styles.field}>
            <span>Тип связи</span>
            <TextInput
              aria-label="Тип связи"
              onChange={(event) => onFormChange({ relationType: event.currentTarget.value })}
              value={form.relationType}
            />
          </label>
          <label className={styles.field}>
            <span>Сила связи</span>
            <TextInput
              aria-label="Сила связи"
              max={100}
              min={-100}
              onChange={(event) => onFormChange({ strength: event.currentTarget.value })}
              type="number"
              value={form.strength}
            />
          </label>
          <label className={styles.field}>
            <span>Видимость</span>
            <select
              onChange={(event) =>
                onFormChange({
                  visibility: event.currentTarget.value as StoryEntityVisibility,
                })
              }
              value={form.visibility}
            >
              <option value="assistant-visible">Видна ассистенту</option>
              <option value="user-visible">Видна пользователю</option>
              <option value="private">Скрытая</option>
            </select>
          </label>
        </div>
        <label className={styles.field}>
          <span>Сводка</span>
          <textarea
            onChange={(event) => onAttributesChange({ summary: event.currentTarget.value })}
            rows={3}
            value={form.attributes.summary}
          />
        </label>
        <label className={styles.field}>
          <span>Динамика</span>
          <textarea
            onChange={(event) => onAttributesChange({ dynamics: event.currentTarget.value })}
            rows={3}
            value={form.attributes.dynamics}
          />
        </label>
        <label className={styles.field}>
          <span>Напряжение</span>
          <textarea
            onChange={(event) => onAttributesChange({ tension: event.currentTarget.value })}
            rows={2}
            value={form.attributes.tension}
          />
        </label>
        <label className={styles.field}>
          <span>Основание</span>
          <textarea
            onChange={(event) => onAttributesChange({ evidence: event.currentTarget.value })}
            rows={2}
            value={form.attributes.evidence}
          />
        </label>
        <label className={styles.field}>
          <span>Заметки</span>
          <textarea
            onChange={(event) => onAttributesChange({ notes: event.currentTarget.value })}
            rows={3}
            value={form.attributes.notes}
          />
        </label>
      </section>
    </form>
  );
}

export function DeleteRelationDialog({
  errorMessage,
  isDeleting,
  onCancel,
  onConfirm,
  relationTitle,
}: {
  readonly errorMessage: string;
  readonly isDeleting: boolean;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
  readonly relationTitle: string;
}): JSX.Element {
  return (
    <ModalBackdrop>
      <ModalDialog labelledBy="delete-relation-title">
        <ModalHeader
          closeLabel="Закрыть"
          onClose={onCancel}
          title="Удалить связь"
          titleId="delete-relation-title"
        />
        <ModalBody>
          <p>Связь «{relationTitle}» будет архивирована и исчезнет с карты истории.</p>
          {errorMessage.length > 0 ? (
            <p className={styles.saveError} role="alert">
              {errorMessage}
            </p>
          ) : null}
        </ModalBody>
        <ModalFooter>
          <Button disabled={isDeleting} onClick={onCancel} variant="ghost">
            Отмена
          </Button>
          <Button disabled={isDeleting} onClick={onConfirm} variant="primary">
            {isDeleting ? 'Удаляю...' : 'Удалить'}
          </Button>
        </ModalFooter>
      </ModalDialog>
    </ModalBackdrop>
  );
}

function SummaryRow({
  label,
  value,
}: {
  readonly label: string;
  readonly value: string;
}): JSX.Element {
  return (
    <div className={styles.summaryRow}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
