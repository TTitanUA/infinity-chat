import type { FormEventHandler, JSX } from 'react';
import { Bot, Check, Eye, Trash2, X } from 'lucide-react';
import type { StoryEntityVisibility } from '@shared/story-codex';
import {
  Button,
  IconButton,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
  TextInput,
} from '@shared/ui';
import proposalStyles from './story-profile-proposal.module.css';
import styles from './StoryCharacterScreen.module.css';
import {
  describeProfileStatus,
  describeVisibility,
  profileStatusOptions,
  type LocationAttributesDraft,
  type LocationEntity,
  type LocationForm,
  type LocationProfileFieldDefinition,
  type LocationProfileProposal,
  type LocationProfileProposalChange,
  type LocationProfileStatus,
  type LocationProposalField,
} from './story-location-screen-model';

export function StoryLocationScreenContent({
  activeProfileFieldDefinitions,
  entity,
  form,
  onAllProposalChanges,
  onAttributesChange,
  onFormChange,
  onProposalChangeStatus,
  onSubmit,
  profileProposal,
  screenTitle,
}: {
  readonly activeProfileFieldDefinitions: readonly LocationProfileFieldDefinition[];
  readonly entity: LocationEntity | null;
  readonly form: LocationForm;
  readonly onAllProposalChanges: (accepted: boolean) => void;
  readonly onAttributesChange: (patch: Partial<LocationAttributesDraft>) => void;
  readonly onFormChange: (patch: Partial<LocationForm>) => void;
  readonly onProposalChangeStatus: (changeId: string, accepted: boolean) => void;
  readonly onSubmit: FormEventHandler<HTMLFormElement>;
  readonly profileProposal: LocationProfileProposal | null;
  readonly screenTitle: string;
}): JSX.Element {
  function renderInlineProposal(field: LocationProposalField): JSX.Element | null {
    const change = profileProposal?.changes.find((item) => item.field === field);

    if (change === undefined) {
      return null;
    }

    return <LocationInlineProposal change={change} onChangeStatus={onProposalChangeStatus} />;
  }

  return (
    <main className={styles.layout}>
      <form className={styles.form} onSubmit={onSubmit}>
        {profileProposal !== null ? (
          <LocationProfileProposalPreview
            onAllChangesStatus={onAllProposalChanges}
            onChangeStatus={onProposalChangeStatus}
            proposal={profileProposal}
          />
        ) : null}

        <section className={styles.block}>
          <header>
            <h2>Карточка</h2>
            <p>Минимальная шапка локации: UI-метка, название, статус и описание.</p>
          </header>
          <div className={styles.twoColumns}>
            <label className={styles.field}>
              <span>Метка</span>
              <TextInput
                aria-label="Метка"
                onChange={(event) => onFormChange({ label: event.currentTarget.value })}
                value={form.label}
              />
            </label>
            <label className={styles.field}>
              <span>Название</span>
              <TextInput
                aria-label="Название"
                onChange={(event) => onFormChange({ name: event.currentTarget.value })}
                value={form.name}
              />
              {renderInlineProposal('name')}
            </label>
          </div>
          <div className={styles.twoColumns}>
            <label className={styles.field}>
              <span>Статус</span>
              <select
                aria-label="Статус"
                onChange={(event) =>
                  onAttributesChange({
                    status: event.currentTarget.value as LocationProfileStatus,
                  })
                }
                value={form.attributes.status}
              >
                {profileStatusOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
              {renderInlineProposal('status')}
            </label>
            <label className={styles.field}>
              <span>Видимость</span>
              <select
                aria-label="Видимость"
                onChange={(event) =>
                  onFormChange({ visibility: event.currentTarget.value as StoryEntityVisibility })
                }
                value={form.visibility}
              >
                <option value="assistant-visible">Видно AI</option>
                <option value="user-visible">Видно пользователю</option>
                <option value="private">Приватно</option>
              </select>
              {renderInlineProposal('visibility')}
            </label>
          </div>
          <label className={styles.field}>
            <span>Описание</span>
            <textarea
              aria-label="Описание"
              onChange={(event) => onFormChange({ summary: event.currentTarget.value })}
              rows={5}
              value={form.summary}
            />
            {renderInlineProposal('summary')}
          </label>
        </section>

        <section className={styles.block}>
          <header>
            <h2>Профиль</h2>
            <p>
              Поля локации. Визуальные блоки пишутся compact tag-list через «; », чтобы лучше
              работать в промптах и SD-подобных описаниях.
            </p>
          </header>
          {activeProfileFieldDefinitions.map((field) => (
            <label className={styles.field} key={field.key}>
              <span>{field.label}</span>
              <small>{field.description}</small>
              <textarea
                aria-label={field.key}
                onChange={(event) =>
                  onAttributesChange({
                    [field.key]: event.currentTarget.value,
                  } as Partial<LocationAttributesDraft>)
                }
                rows={field.rows ?? 2}
                value={form.attributes[field.key] ?? ''}
              />
              {renderInlineProposal(field.key)}
            </label>
          ))}
        </section>
      </form>

      <LocationSummarySidebar
        form={form}
        isCodexEntity={entity !== null}
        screenTitle={screenTitle}
      />
    </main>
  );
}

export function DeleteLocationDialog({
  errorMessage,
  isDeleting,
  locationTitle,
  onCancel,
  onConfirm,
}: {
  readonly errorMessage: string;
  readonly isDeleting: boolean;
  readonly locationTitle: string;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}): JSX.Element {
  return (
    <ModalBackdrop>
      <ModalDialog labelledBy="delete-location-title">
        <ModalHeader
          closeLabel="Закрыть"
          onClose={onCancel}
          title="Удалить локацию?"
          titleId="delete-location-title"
        />
        <ModalBody>
          <p>
            Локация <strong>{locationTitle}</strong> будет архивирована и исчезнет из активной карты
            истории.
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

export function LocationSummarySidebar({
  form,
  isCodexEntity,
  screenTitle,
}: {
  readonly form: LocationForm;
  readonly isCodexEntity: boolean;
  readonly screenTitle: string;
}): JSX.Element {
  return (
    <aside aria-label="Сводка локации" className={styles.sidebar}>
      <section className={styles.sideBlock}>
        <span className={styles.kicker}>
          <Eye size={15} aria-hidden="true" />
          Snapshot
        </span>
        <h2>{screenTitle}</h2>
        <dl className={styles.summaryList}>
          <SummaryRow label="Статус" value={describeProfileStatus(form.attributes.status)} />
          <SummaryRow label="Тип" value={form.attributes.type || 'не задано'} />
          <SummaryRow label="Функция" value={form.attributes.function || 'не задано'} />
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
          AI
        </span>
        <h2>Ассистент локации</h2>
        <p>{form.summary || 'Описание локации пока не задано.'}</p>
      </section>

      <section className={styles.sideBlock}>
        <h2>Связи</h2>
        <p>{form.attributes.relations_summary || 'Связи пока не заданы.'}</p>
      </section>
    </aside>
  );
}

export function LocationInlineProposal({
  change,
  onChangeStatus,
}: {
  readonly change: LocationProfileProposalChange;
  readonly onChangeStatus: (changeId: string, accepted: boolean) => void;
}): JSX.Element {
  return (
    <span className={proposalStyles.inlineProposal}>
      <span>{change.nextValue}</span>
      <button
        aria-label={`Принять поле ${change.field}`}
        onClick={() => onChangeStatus(change.id, true)}
        type="button"
      >
        <Check size={14} aria-hidden="true" />
      </button>
      <button
        aria-label={`Отклонить поле ${change.field}`}
        onClick={() => onChangeStatus(change.id, false)}
        type="button"
      >
        <X size={14} aria-hidden="true" />
      </button>
    </span>
  );
}

export function LocationProfileProposalPreview({
  onAllChangesStatus,
  onChangeStatus,
  proposal,
}: {
  readonly onAllChangesStatus: (accepted: boolean) => void;
  readonly onChangeStatus: (changeId: string, accepted: boolean) => void;
  readonly proposal: LocationProfileProposal;
}): JSX.Element {
  if (proposal.changes.length === 0) {
    return (
      <section
        aria-label="Предложенные правки профиля локации"
        className={proposalStyles.proposal}
        role="region"
      >
        <p>Все предложенные правки разобраны.</p>
      </section>
    );
  }

  return (
    <section
      aria-label="Предложенные правки профиля локации"
      className={proposalStyles.proposal}
      role="region"
    >
      <header>
        <div>
          <span className={styles.kicker}>AI правка</span>
          <h2>{proposal.summary}</h2>
        </div>
        <div className={proposalStyles.proposalActions}>
          <Button onClick={() => onAllChangesStatus(false)} type="button" variant="ghost">
            Отклонить
          </Button>
          <Button onClick={() => onAllChangesStatus(true)} type="button" variant="primary">
            <Check size={16} aria-hidden="true" />
            Принять
          </Button>
        </div>
      </header>
      <ol className={proposalStyles.proposalList}>
        {proposal.changes.map((change) => (
          <li key={change.id}>
            <div>
              <strong>{change.label}</strong>
              <p>
                <span>- {change.previousValue || 'пусто'}</span>
                <span>+ {change.nextValue}</span>
              </p>
            </div>
            <div className={proposalStyles.proposalFieldActions}>
              <IconButton
                label={`Отклонить поле ${change.field}`}
                onClick={() => onChangeStatus(change.id, false)}
              >
                <X size={15} aria-hidden="true" />
              </IconButton>
              <IconButton
                label={`Принять поле ${change.field}`}
                onClick={() => onChangeStatus(change.id, true)}
              >
                <Check size={15} aria-hidden="true" />
              </IconButton>
            </div>
          </li>
        ))}
      </ol>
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
