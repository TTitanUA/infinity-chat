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
  canHoldStoryRelationPerspective,
  formatRelationHistoryOp,
  formatRelationHistoryReach,
  orderRelationHistoryForDisplay,
  parseRelationPerspectiveBand,
  relationPerspectiveBandOptions,
  type RelationForm,
  type RelationPerspectiveDraft,
  type StoryRelationHistoryEntry,
} from './story-relation-screen-model';

export type RelationEntityOption = {
  readonly id: string;
  readonly kindId: string;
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
  const optionById = new Map(entityOptions.map((entity) => [entity.id, entity] as const));
  const entityNameById = new Map(entityOptions.map((entity) => [entity.id, entity.label] as const));
  const sourceOption = optionById.get(form.sourceEntityId);
  const targetOption = optionById.get(form.targetEntityId);
  const sourceLabel = sourceOption?.label ?? 'Сторона A';
  const targetLabel = targetOption?.label ?? 'Сторона B';

  // A perspective is editable only for a direction whose holder is a character; the relation
  // "type" (which directions make sense) is derived purely from the endpoint kinds.
  const perspectiveDirections = [
    canHoldStoryRelationPerspective(sourceOption?.kindId)
      ? {
          key: 'source',
          holderLabel: sourceLabel,
          otherLabel: targetLabel,
          draft: sourcePerspective,
          onChange: onSourcePerspectiveChange,
        }
      : null,
    canHoldStoryRelationPerspective(targetOption?.kindId)
      ? {
          key: 'target',
          holderLabel: targetLabel,
          otherLabel: sourceLabel,
          draft: targetPerspective,
          onChange: onTargetPerspectiveChange,
        }
      : null,
  ].filter((direction): direction is NonNullable<typeof direction> => direction !== null);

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
          <label className={styles.checkField}>
            <input
              aria-label="Приватная (секрет)"
              checked={form.secret}
              onChange={(event) => onFormChange({ secret: event.currentTarget.checked })}
              type="checkbox"
            />
            <span>Приватная (секрет)</span>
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

      {perspectiveDirections.length > 0 ? (
        <section className={styles.block}>
          <h2>Стартовые перспективы сторон</h2>
          <p className={styles.fieldHint}>
            Как персонаж воспринимает другую сторону на старте (субъектив L2). Связь выше — общий
            объективный факт; здесь — личное мнение персонажа. Дальше оно копится по ходу игры и видно
            в панели «Перспективы». Только у персонажей: место, предмет или правило ничего не
            «чувствует». Пустое поле — стартового отношения нет.
          </p>
          <div className={perspectiveDirections.length > 1 ? styles.twoColumns : undefined}>
            {perspectiveDirections.map((direction) => (
              <RelationPerspectiveEditor
                draft={direction.draft}
                holderLabel={direction.holderLabel}
                key={direction.key}
                onChange={direction.onChange}
                targetLabel={direction.otherLabel}
              />
            ))}
          </div>
        </section>
      ) : null}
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

export function RelationHistoryList({
  entries,
}: {
  readonly entries: readonly StoryRelationHistoryEntry[];
}): JSX.Element {
  const ordered = orderRelationHistoryForDisplay(entries);

  return (
    <section className={styles.block}>
      <h2>История связи</h2>
      <p className={styles.fieldHint}>
        Как связь менялась по ходу истории — снимки со штампом времени (#N — позиция сцены в
        хронологии), новейшее сверху. Текущее значение — в профиле выше.
      </p>
      {ordered.length === 0 ? (
        <p className={styles.fieldHint}>Связь ещё не менялась в сценах.</p>
      ) : (
        <ul className={styles.relationList}>
          {ordered.map((entry) => (
            <li key={entry.id}>
              <strong>
                #{entry.storyTimeOrdinal} · {formatRelationHistoryOp(entry.op)} ·{' '}
                {formatRelationHistoryReach(entry.reachJson)}
              </strong>
              <span>
                {entry.relationType}
                {entry.summary === null ? '' : ` — ${entry.summary}`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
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
          title="Вывести связь из игры"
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
            {isDeleting ? 'Вывожу...' : 'Вывести из игры'}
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
