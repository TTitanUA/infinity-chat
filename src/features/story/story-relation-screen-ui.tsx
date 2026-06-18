import type { FormEventHandler, JSX } from 'react';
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
import {
  parseRelationPerspectiveBand,
  relationPerspectiveBandOptions,
  type RelationForm,
  type RelationPerspectiveDraft,
} from './story-relation-screen-model';

export type RelationEntityOption = {
  readonly id: string;
  readonly label: string;
};

export type RelationFormPatch = Partial<Omit<RelationForm, 'attributes'>>;
export type RelationAttributesPatch = Partial<RelationForm['attributes']>;
export type RelationPerspectivePatch = Partial<RelationPerspectiveDraft>;

export function StoryRelationScreenContent({
  entityOptions,
  form,
  onAttributesChange,
  onFormChange,
  onSourcePerspectiveChange,
  onSubmit,
  onTargetPerspectiveChange,
  sourcePerspective,
  targetPerspective,
}: {
  readonly entityOptions: readonly RelationEntityOption[];
  readonly form: RelationForm;
  readonly onAttributesChange: (patch: RelationAttributesPatch) => void;
  readonly onFormChange: (patch: RelationFormPatch) => void;
  readonly onSourcePerspectiveChange: (patch: RelationPerspectivePatch) => void;
  readonly onSubmit: FormEventHandler<HTMLFormElement>;
  readonly onTargetPerspectiveChange: (patch: RelationPerspectivePatch) => void;
  readonly sourcePerspective: RelationPerspectiveDraft;
  readonly targetPerspective: RelationPerspectiveDraft;
}): JSX.Element {
  const entityNameById = new Map(entityOptions.map((entity) => [entity.id, entity.label] as const));
  const sourceLabel = entityNameById.get(form.sourceEntityId) ?? 'Сторона A';
  const targetLabel = entityNameById.get(form.targetEntityId) ?? 'Сторона B';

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
        </div>
        <label className={styles.field}>
          <span>Сводка</span>
          <textarea
            aria-label="Сводка"
            onChange={(event) => onAttributesChange({ summary: event.currentTarget.value })}
            rows={3}
            value={form.attributes.summary}
          />
          <small className={styles.fieldHint}>
            Короткий объективный факт связи — единственный текст, который попадает в контекст NPC.
          </small>
        </label>
      </section>

      <section className={styles.block}>
        <h2>Стартовые перспективы сторон</h2>
        <p className={styles.fieldHint}>
          Как каждая сторона воспринимает другую на старте (субъектив L2). Связь выше — общий
          объективный факт; здесь — отдельное мнение каждого. Дальше оно копится по ходу игры и видно
          в панели «Перспективы» персонажа. Пустое поле — стартового отношения нет.
        </p>
        <div className={styles.twoColumns}>
          <RelationPerspectiveEditor
            draft={sourcePerspective}
            holderLabel={sourceLabel}
            onChange={onSourcePerspectiveChange}
            targetLabel={targetLabel}
          />
          <RelationPerspectiveEditor
            draft={targetPerspective}
            holderLabel={targetLabel}
            onChange={onTargetPerspectiveChange}
            targetLabel={sourceLabel}
          />
        </div>
      </section>
    </form>
  );
}

function RelationPerspectiveEditor({
  draft,
  holderLabel,
  onChange,
  targetLabel,
}: {
  readonly draft: RelationPerspectiveDraft;
  readonly holderLabel: string;
  readonly onChange: (patch: RelationPerspectivePatch) => void;
  readonly targetLabel: string;
}): JSX.Element {
  const summaryLabel = `Как «${holderLabel}» относится к «${targetLabel}»`;
  const warmthLabel = `Тепло: «${holderLabel}» → «${targetLabel}»`;

  return (
    <div className={styles.field}>
      <span>
        {holderLabel} → {targetLabel}
      </span>
      <textarea
        aria-label={summaryLabel}
        onChange={(event) => onChange({ summary: event.currentTarget.value })}
        placeholder={`Что «${holderLabel}» чувствует к «${targetLabel}»`}
        rows={3}
        value={draft.summary}
      />
      <select
        aria-label={warmthLabel}
        onChange={(event) => onChange({ band: parseRelationPerspectiveBand(event.currentTarget.value) })}
        value={draft.band === null ? '' : String(draft.band)}
      >
        <option value="">Тепло не задано</option>
        {relationPerspectiveBandOptions.map((option) => (
          <option key={option.value} value={String(option.value)}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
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
