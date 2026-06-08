import type { JSX } from 'react';
import { Bot, Check, Eye, Trash2, X } from 'lucide-react';
import {
  Button,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
} from '@shared/ui';
import styles from './StoryCharacterScreen.module.css';
import {
  describeProfileStatus,
  describeVisibility,
  type CharacterForm,
  type CharacterProfileProposal,
  type CharacterProfileProposalChange,
  type RelationRow,
} from './story-character-screen-model';

export function DeleteCharacterDialog({
  characterTitle,
  errorMessage,
  isDeleting,
  onCancel,
  onConfirm,
}: {
  readonly characterTitle: string;
  readonly errorMessage: string;
  readonly isDeleting: boolean;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}): JSX.Element {
  return (
    <ModalBackdrop>
      <ModalDialog labelledBy="delete-character-title">
        <ModalHeader
          closeLabel="Закрыть"
          onClose={onCancel}
          title="Удалить персонажа?"
          titleId="delete-character-title"
        />
        <ModalBody>
          <p>
            Персонаж <strong>{characterTitle}</strong> будет архивирован и исчезнет из активной
            карты истории.
          </p>
          {errorMessage.length > 0 ? (
            <p role="alert" className={styles.saveError}>
              {errorMessage}
            </p>
          ) : null}
        </ModalBody>
        <ModalFooter>
          <Button disabled={isDeleting} onClick={onCancel} variant="ghost">
            Отмена
          </Button>
          <Button disabled={isDeleting} onClick={onConfirm} variant="primary">
            <Trash2 size={16} aria-hidden="true" />
            {isDeleting ? 'Удаляю...' : 'Удалить'}
          </Button>
        </ModalFooter>
      </ModalDialog>
    </ModalBackdrop>
  );
}

export function CharacterSummarySidebar({
  form,
  isCodexEntity,
  relationRows,
  screenTitle,
}: {
  readonly form: CharacterForm;
  readonly isCodexEntity: boolean;
  readonly relationRows: readonly RelationRow[];
  readonly screenTitle: string;
}): JSX.Element {
  return (
    <aside aria-label="Сводка персонажа" className={styles.sidebar}>
      <section className={styles.sideBlock}>
        <span className={styles.kicker}>
          <Eye size={15} aria-hidden="true" />
          Snapshot
        </span>
        <h2>{screenTitle}</h2>
        <dl className={styles.summaryList}>
          <SummaryRow label="Статус" value={describeProfileStatus(form.attributes.status)} />
          <SummaryRow label="Важность" value={form.attributes.importance || '0'} />
          <SummaryRow label="Роль" value={form.attributes.role || 'не задано'} />
          <SummaryRow label="Возраст" value={form.attributes.age || 'не задано'} />
          <SummaryRow label="Видимость" value={describeVisibility(form.visibility)} />
          <SummaryRow
            label="Источник"
            value={isCodexEntity ? 'кодекс истории' : 'кандидат карты'}
          />
        </dl>
      </section>

      <section className={styles.sideBlock}>
        <span className={styles.kicker}>
          <Bot size={15} aria-hidden="true" />
          Agent
        </span>
        <h2>{form.agent.enabled ? 'Агент включен' : 'Агент выключен'}</h2>
        <p>{form.agent.publicPersona || form.summary || 'Публичная персона не задана.'}</p>
      </section>

      <section className={styles.sideBlock}>
        <h2>Связи</h2>
        {form.attributes.relations_summary.length > 0 ? (
          <p>{form.attributes.relations_summary}</p>
        ) : relationRows.length > 0 ? (
          <ol className={styles.relationList}>
            {relationRows.map((row) => (
              <li key={row.id}>
                <strong>{row.label}</strong>
                <span>{row.meta}</span>
              </li>
            ))}
          </ol>
        ) : (
          <p>Связи пока не заданы.</p>
        )}
      </section>
    </aside>
  );
}

export function CharacterInlineProposal({
  change,
  onChangeStatus,
}: {
  readonly change: CharacterProfileProposalChange;
  readonly onChangeStatus: (changeId: string, accepted: boolean) => void;
}): JSX.Element {
  return (
    <div className={styles.inlineProposal}>
      <div>
        <strong>AI предлагает</strong>
        <p>{change.nextValue || 'пусто'}</p>
      </div>
      <div className={styles.inlineProposalActions}>
        <Button
          aria-label={`Отклонить поле ${change.label}`}
          onClick={() => onChangeStatus(change.id, false)}
          type="button"
          variant="ghost"
        >
          <X size={14} aria-hidden="true" />
          Отклонить
        </Button>
        <Button
          aria-label={`Принять поле ${change.label}`}
          onClick={() => onChangeStatus(change.id, true)}
          type="button"
          variant="primary"
        >
          <Check size={14} aria-hidden="true" />
          Принять
        </Button>
      </div>
    </div>
  );
}

export function CharacterProfileProposalPreview({
  onAllChangesStatus,
  onChangeStatus,
  proposal,
}: {
  readonly onAllChangesStatus: (accepted: boolean) => void;
  readonly onChangeStatus: (changeId: string, accepted: boolean) => void;
  readonly proposal: CharacterProfileProposal;
}): JSX.Element {
  return (
    <section
      aria-label="Предложенные правки профиля персонажа"
      className={styles.proposal}
      role="region"
    >
      <header className={styles.proposalHeader}>
        <div>
          <strong>{proposal.summary}</strong>
          <span>{proposal.changes.length} полей ожидают решения</span>
        </div>
        <div className={styles.proposalActions}>
          <Button onClick={() => onAllChangesStatus(false)} type="button" variant="ghost">
            <X size={16} aria-hidden="true" />
            Отклонить все
          </Button>
          <Button onClick={() => onAllChangesStatus(true)} type="button" variant="primary">
            <Check size={16} aria-hidden="true" />
            Принять все
          </Button>
        </div>
      </header>
      <div className={styles.proposalList}>
        {proposal.changes.map((change) => (
          <article className={styles.proposalChange} key={change.id}>
            <header>
              <strong>{change.label}</strong>
              <div className={styles.proposalActions}>
                <Button
                  aria-label={`Отклонить поле ${change.label}`}
                  onClick={() => onChangeStatus(change.id, false)}
                  type="button"
                  variant="ghost"
                >
                  <X size={15} aria-hidden="true" />
                  Отклонить
                </Button>
                <Button
                  aria-label={`Принять поле ${change.label}`}
                  onClick={() => onChangeStatus(change.id, true)}
                  type="button"
                  variant="primary"
                >
                  <Check size={15} aria-hidden="true" />
                  Принять
                </Button>
              </div>
            </header>
            <div className={styles.proposalDiff}>
              <p className={styles.proposalBefore}>
                <span>Было</span>
                {change.previousValue || 'пусто'}
              </p>
              <p className={styles.proposalAfter}>
                <span>Стало</span>
                {change.nextValue || 'пусто'}
              </p>
            </div>
          </article>
        ))}
      </div>
    </section>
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
