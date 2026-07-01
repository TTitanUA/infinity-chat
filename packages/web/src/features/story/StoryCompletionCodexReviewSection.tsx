import type { JSX } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button, StatusChip } from '@shared/ui';
import {
  codexActionOptions,
  formatCodexAction,
  type CodexCandidateRenderItem,
  type CodexFieldDefinition,
} from './story-completion-review-codex-model';
import styles from './StorySceneCompletionReviewScreen.module.css';

type CodexAction = (typeof codexActionOptions)[number];
type CodexDecision = CodexCandidateRenderItem['decision'];

type StoryCompletionCodexReviewItemsProps = {
  readonly disabled: boolean;
  readonly emptyLabel: string;
  readonly fields: readonly CodexFieldDefinition[];
  readonly instructions: Record<string, string>;
  readonly instructionPlaceholder: string;
  // Optional transparency badge shown per approved item (e.g. storylines: "Видно нарратору как
  // канон"). Presentation only — no effect on decisions or apply behavior.
  readonly itemBadge?: string;
  readonly itemNoun: string;
  readonly items: readonly CodexCandidateRenderItem[];
  readonly onActionChange: (id: string, action: CodexAction) => void;
  readonly onDecisionChange: (id: string, decision: CodexDecision) => void;
  readonly onFieldChange: (id: string, key: string, value: string) => void;
  readonly onInstructionsChange: (id: string, value: string) => void;
  readonly onRegenerate: (id: string) => void;
};

export function StoryCompletionCodexReviewItems({
  disabled,
  emptyLabel,
  fields,
  instructions,
  instructionPlaceholder,
  itemBadge,
  itemNoun,
  items,
  onActionChange,
  onDecisionChange,
  onFieldChange,
  onInstructionsChange,
  onRegenerate,
}: StoryCompletionCodexReviewItemsProps): JSX.Element {
  if (items.length === 0) {
    return <p className={styles.quiet}>{emptyLabel}</p>;
  }

  return (
    <>
      {items.map((item) => {
        const cardLabel = `${itemNoun}: ${item.controlLabel}`;
        const lockFields = disabled || item.locked;

        return (
          <article className={styles.reviewItem} key={item.id}>
            <div className={styles.reviewItemHeader}>
              <label className={styles.checkboxLabel}>
                <input
                  checked={item.decision === 'approved'}
                  disabled={lockFields}
                  onChange={(event) =>
                    onDecisionChange(item.id, event.currentTarget.checked ? 'approved' : 'rejected')
                  }
                  type="checkbox"
                />
                <span>Утвердить {cardLabel}</span>
              </label>
              <div className={styles.metaList}>
                <span>Связь: {item.relationLabel}</span>
                <span>Действие: {item.actionLabel}</span>
                {item.locked ? <span>Применено</span> : null}
              </div>
              {itemBadge !== undefined && item.decision === 'approved' ? (
                <StatusChip dotLabel="Канон" tone="info">
                  {itemBadge}
                </StatusChip>
              ) : null}
            </div>

            {item.existing === null ? null : (
              <section className={styles.memoryReflectionBlock}>
                <h5>Существующая запись</h5>
                <div className={styles.metaList}>
                  <span>{item.existing.name}</span>
                  <span>{item.existing.refSlug ?? 'без refSlug'}</span>
                </div>
                <p className={styles.quiet}>
                  {item.existing.detailLabel}: {item.existing.detail.trim() || 'нет'}
                </p>
              </section>
            )}

            <div className={styles.reflectionControls}>
              <label className={styles.fieldLabel}>
                <span>Действие</span>
                <select
                  aria-label={`Действие — ${cardLabel}`}
                  className={styles.select}
                  disabled={lockFields}
                  onChange={(event) =>
                    onActionChange(item.id, event.currentTarget.value as CodexAction)
                  }
                  value={item.action}
                >
                  {codexActionOptions.map((action) => (
                    <option key={action} value={action}>
                      {formatCodexAction(action)}
                    </option>
                  ))}
                </select>
              </label>

              {fields.map((field) => (
                <CodexFieldEditor
                  cardLabel={cardLabel}
                  disabled={lockFields}
                  field={field}
                  key={field.key}
                  onChange={(value) => onFieldChange(item.id, field.key, value)}
                  value={item.values[field.key] ?? ''}
                />
              ))}

              <label className={styles.fieldLabel}>
                <span>Инструкция для перегенерации</span>
                <textarea
                  aria-label={`Инструкция — ${cardLabel}`}
                  className={`${styles.textarea} ${styles.instructionTextarea}`}
                  disabled={disabled || !item.canRegenerate}
                  onChange={(event) => onInstructionsChange(item.id, event.currentTarget.value)}
                  placeholder={instructionPlaceholder}
                  value={instructions[item.id] ?? ''}
                />
              </label>
              <div className={styles.inlineActions}>
                <Button
                  aria-label={`Перегенерировать — ${cardLabel}`}
                  disabled={disabled || !item.canRegenerate}
                  onClick={() => onRegenerate(item.id)}
                  variant="secondary"
                >
                  <RefreshCw aria-hidden="true" size={16} />
                  Перегенерировать с указаниями
                </Button>
              </div>
            </div>
          </article>
        );
      })}
    </>
  );
}

function CodexFieldEditor({
  cardLabel,
  disabled,
  field,
  onChange,
  value,
}: {
  readonly cardLabel: string;
  readonly disabled: boolean;
  readonly field: CodexFieldDefinition;
  readonly onChange: (value: string) => void;
  readonly value: string;
}): JSX.Element {
  const ariaLabel = `${field.label} — ${cardLabel}`;

  if (field.options !== undefined) {
    const options =
      value !== '' && !field.options.includes(value) ? [value, ...field.options] : field.options;

    return (
      <label className={styles.fieldLabel}>
        <span>{field.label}</span>
        <select
          aria-label={ariaLabel}
          className={styles.select}
          disabled={disabled}
          onChange={(event) => onChange(event.currentTarget.value)}
          value={value}
        >
          {options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      </label>
    );
  }

  if (field.rows !== undefined) {
    return (
      <label className={styles.fieldLabel}>
        <span>{field.label}</span>
        <textarea
          aria-label={ariaLabel}
          className={styles.textarea}
          disabled={disabled}
          onChange={(event) => onChange(event.currentTarget.value)}
          rows={field.rows}
          value={value}
        />
      </label>
    );
  }

  return (
    <label className={styles.fieldLabel}>
      <span>{field.label}</span>
      <input
        aria-label={ariaLabel}
        className={styles.select}
        disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.value)}
        value={value}
      />
    </label>
  );
}
