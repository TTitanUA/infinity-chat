import type { FormEventHandler, JSX } from 'react';
import { Archive, Bot, Check, Eye, EyeOff, X } from 'lucide-react';
import { resolveAttributeVisibility } from '@shared/story-attribute-visibility';
import type { StoryInitiativeScale, StoryVoiceScale } from '@shared/story-character-agents';
import type { StoryAttributeVisibility, StoryEntityVisibility } from '@shared/story-codex';
import {
  describeStoryPerspectiveVerdict,
  type StoryCharacterPerspectives,
  type StoryPerspectiveGroup,
} from './story-character-perspectives-model';
import {
  describeBeliefVerdict,
  type CharacterBeliefProposal,
} from './story-character-belief-proposal-model';
import {
  Button,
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
  characterGenderOptions,
  describeProfileStatus,
  describeVisibility,
  profileStatusOptions,
  type CharacterAgentProposal,
  type CharacterAgentDraft,
  type CharacterAttributesDraft,
  type CharacterForm,
  type CharacterProfileFieldDefinition,
  type CharacterProfileProposal,
  type CharacterProfileProposalChange,
  type CharacterProfileStatus,
  type CharacterProposalField,
  type RelationRow,
} from './story-character-screen-model';

export function StoryCharacterScreenContent({
  activeProfileFieldDefinitions,
  agentProposal,
  form,
  isCodexEntity,
  onAgentChange,
  onAgentProposalChangeStatus,
  onAllAgentProposalChanges,
  onAllProposalChanges,
  onAttributesChange,
  onFieldVisibilityChange,
  onFormChange,
  onProposalChangeStatus,
  onSubmit,
  perspectives,
  profileProposal,
  relationRows,
  screenTitle,
}: {
  readonly activeProfileFieldDefinitions: readonly CharacterProfileFieldDefinition[];
  readonly agentProposal: CharacterAgentProposal | null;
  readonly form: CharacterForm;
  readonly isCodexEntity: boolean;
  readonly onAgentChange: (patch: Partial<CharacterAgentDraft>) => void;
  readonly onAgentProposalChangeStatus: (changeId: string, accepted: boolean) => void;
  readonly onAllAgentProposalChanges: (accepted: boolean) => void;
  readonly onAllProposalChanges: (accepted: boolean) => void;
  readonly onAttributesChange: (patch: Partial<CharacterAttributesDraft>) => void;
  readonly onFieldVisibilityChange: (fieldKey: string, visibility: StoryAttributeVisibility) => void;
  readonly onFormChange: (patch: Partial<CharacterForm>) => void;
  readonly onProposalChangeStatus: (changeId: string, accepted: boolean) => void;
  readonly onSubmit: FormEventHandler<HTMLFormElement>;
  readonly perspectives: StoryCharacterPerspectives;
  readonly profileProposal: CharacterProfileProposal | null;
  readonly relationRows: readonly RelationRow[];
  readonly screenTitle: string;
}): JSX.Element {
  function renderInlineProposal(field: CharacterProposalField): JSX.Element | null {
    // Только value-кандидаты ведут инлайн-индикатор у поля; visibility-кандидаты (Ф6) с тем же
    // `field` показываются отдельной карточкой в превью, без коллизии с инлайн-значением.
    const change = profileProposal?.changes.find(
      (item) => item.field === field && item.kind !== 'visibility',
    );

    if (change === undefined) {
      return null;
    }

    return <CharacterInlineProposal change={change} onChangeStatus={onProposalChangeStatus} />;
  }

  return (
    <main className={styles.layout}>
      <form className={styles.form} onSubmit={onSubmit}>
        {profileProposal !== null ? (
          <CharacterProfileProposalPreview
            onAllChangesStatus={onAllProposalChanges}
            onChangeStatus={onProposalChangeStatus}
            proposal={profileProposal}
          />
        ) : null}

        <section className={styles.block}>
          <header>
            <h2>Карточка</h2>
            <p>Минимальная шапка персонажа: имя, статус, важность и описание.</p>
          </header>
          <div className={styles.twoColumns}>
            <label className={styles.field}>
              <span>Имя</span>
              <TextInput
                aria-label="Имя"
                onChange={(event) => onFormChange({ name: event.currentTarget.value })}
                value={form.name}
              />
              {renderInlineProposal('name')}
            </label>
            <label className={styles.field}>
              <span>Статус</span>
              <select
                aria-label="Статус"
                onChange={(event) =>
                  onAttributesChange({
                    status: event.currentTarget.value as CharacterProfileStatus,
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
              <span>Важность (0-5)</span>
              <TextInput
                aria-label="Важность"
                max={5}
                min={0}
                onChange={(event) => onAttributesChange({ importance: event.currentTarget.value })}
                type="number"
                value={form.attributes.importance}
              />
              {renderInlineProposal('importance')}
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
                <option value="assistant-visible">Видно ассистенту</option>
                <option value="user-visible">Видно игроку</option>
                <option value="private">Приватно</option>
              </select>
              {renderInlineProposal('visibility')}
            </label>
          </div>
          <label className={styles.field}>
            <span>Описание</span>
            <textarea
              aria-label="Описание"
              className={styles.descriptionArea}
              onChange={(event) => onFormChange({ summary: event.currentTarget.value })}
              value={form.summary}
            />
            {renderInlineProposal('summary')}
          </label>
        </section>

        <section className={styles.block}>
          <header>
            <h2>Профиль</h2>
            <p>Описательные блоки: compact tag-list через «; ». Расширенные нюансы - в extras.</p>
          </header>
          <div className={styles.profileFields}>
            {activeProfileFieldDefinitions.map((field) => (
              <ProfileFieldControl
                attributeVisibility={form.attributeVisibility}
                field={field}
                key={field.key}
                onAttributesChange={onAttributesChange}
                onFieldVisibilityChange={onFieldVisibilityChange}
                renderInlineProposal={renderInlineProposal}
                value={form.attributes[field.key] ?? ''}
              />
            ))}
          </div>
        </section>

        <section className={styles.block}>
          <header>
            <h2>Агент персонажа</h2>
            <p>Конфигурация отдельного персонажного агента для сцен.</p>
          </header>
          {agentProposal !== null ? (
            <CharacterAgentProposalPreview
              onAllChangesStatus={onAllAgentProposalChanges}
              onChangeStatus={onAgentProposalChangeStatus}
              proposal={agentProposal}
            />
          ) : null}
          <label className={styles.checkField}>
            <input
              aria-label="Включить агента персонажа"
              checked={form.agent.enabled}
              onChange={(event) => onAgentChange({ enabled: event.currentTarget.checked })}
              type="checkbox"
            />
            <span>Включить агента персонажа</span>
          </label>
          <label className={styles.field}>
            <span>Отображаемое имя агента</span>
            <TextInput
              aria-label="Отображаемое имя агента"
              onChange={(event) => onAgentChange({ displayName: event.currentTarget.value })}
              value={form.agent.displayName}
            />
          </label>
          <label className={styles.field}>
            <span>Инициатива в сцене</span>
            <select
              aria-label="Инициатива агента в сцене"
              onChange={(event) =>
                onAgentChange({ initiative: event.currentTarget.value as StoryInitiativeScale })
              }
              value={form.agent.initiative}
            >
              <option value="low">Сдержанная (вступает по обращению)</option>
              <option value="med">Обычная</option>
              <option value="high">Высокая (берёт слово сам)</option>
            </select>
          </label>
          <label className={styles.field}>
            <span>Многословность реплик</span>
            <select
              aria-label="Многословность реплик агента"
              onChange={(event) =>
                onAgentChange({ voice: event.currentTarget.value as StoryVoiceScale })
              }
              value={form.agent.voice}
            >
              <option value="terse">Краткая (по делу)</option>
              <option value="natural">Обычная</option>
              <option value="verbose">Развёрнутая</option>
            </select>
            <small className={styles.fieldHint}>
              Только длина реплик. Манера речи, акцент и привычки задаются атрибутом «manners».
            </small>
          </label>
          <div className={styles.twoColumns}>
            <label className={styles.field}>
              <span>Цели агента</span>
              <textarea
                aria-label="Цели агента"
                onChange={(event) => onAgentChange({ goalsText: event.currentTarget.value })}
                value={form.agent.goalsText}
              />
            </label>
            <label className={styles.field}>
              <span>Ограничения агента</span>
              <textarea
                aria-label="Ограничения агента"
                onChange={(event) => onAgentChange({ boundariesText: event.currentTarget.value })}
                value={form.agent.boundariesText}
              />
            </label>
          </div>
        </section>

        <StoryCharacterPerspectivesSection perspectives={perspectives} />
      </form>

      <CharacterSummarySidebar
        form={form}
        isCodexEntity={isCodexEntity}
        relationRows={relationRows}
        screenTitle={screenTitle}
      />
    </main>
  );
}

function ProfileFieldControl({
  attributeVisibility,
  field,
  onAttributesChange,
  onFieldVisibilityChange,
  renderInlineProposal,
  value,
}: {
  readonly attributeVisibility: CharacterForm['attributeVisibility'];
  readonly field: CharacterProfileFieldDefinition;
  readonly onAttributesChange: (patch: Partial<CharacterAttributesDraft>) => void;
  readonly onFieldVisibilityChange: (fieldKey: string, visibility: StoryAttributeVisibility) => void;
  readonly renderInlineProposal: (field: CharacterProposalField) => JSX.Element | null;
  readonly value: string;
}): JSX.Element {
  const selectOptions = getProfileFieldSelectOptions(field);
  const visibilityField = { key: field.key, defaultVisibility: field.defaultVisibility };
  const visibility = resolveAttributeVisibility(visibilityField, { attributeVisibility });
  const isPrivate = visibility === 'private';

  return (
    <label className={styles.profileField}>
      <div className={styles.fieldHeader}>
        <span className={styles.fieldCode}>{field.label}</span>
        <button
          aria-label={
            isPrivate
              ? `Поле «${field.label}» приватно: другие не видят его, пока не узнают по сюжету`
              : `Поле «${field.label}» публично: видно всем присутствующим`
          }
          aria-pressed={isPrivate}
          className={styles.fieldVisibilityToggle}
          data-visibility={visibility}
          onClick={() => onFieldVisibilityChange(field.key, isPrivate ? 'public' : 'private')}
          type="button"
        >
          {isPrivate ? <EyeOff size={13} aria-hidden="true" /> : <Eye size={13} aria-hidden="true" />}
          {isPrivate ? 'Приватно' : 'Публично'}
        </button>
      </div>
      <span className={styles.fieldDescription}>{field.description}</span>
      {field.fieldType === 'select' && selectOptions.length > 0 ? (
        <select
          aria-label={field.label}
          onChange={(event) =>
            onAttributesChange({
              [field.key]: event.currentTarget.value,
            } as Partial<CharacterAttributesDraft>)
          }
          value={value}
        >
          {field.isRequired === true ? null : <option value="">Не задано</option>}
          {selectOptions.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      ) : (
        <textarea
          aria-label={field.label}
          onChange={(event) =>
            onAttributesChange({
              [field.key]: event.currentTarget.value,
            } as Partial<CharacterAttributesDraft>)
          }
          rows={field.rows ?? 2}
          value={value}
        />
      )}
      {renderInlineProposal(field.key)}
    </label>
  );
}

function StoryCharacterPerspectivesSection({
  perspectives,
}: {
  readonly perspectives: StoryCharacterPerspectives;
}): JSX.Element | null {
  if (perspectives.asTarget.length === 0 && perspectives.asHolder.length === 0) {
    return null;
  }

  return (
    <section className={styles.block}>
      <header>
        <h2>Перспективы</h2>
        <p>
          Что персонажи думают друг о друге (durable L2). Привязанные к атрибуту убеждения сверены
          с правдой: верно / частично / неверно.
        </p>
      </header>
      <div className={styles.twoColumns}>
        <StoryPerspectivePanel
          title="Как его видят другие"
          emptyText="Пока никто не составил мнение."
          groups={perspectives.asTarget}
        />
        <StoryPerspectivePanel
          title="Как он видит других"
          emptyText="Пока нет сформированных мнений."
          groups={perspectives.asHolder}
        />
      </div>
    </section>
  );
}

function StoryPerspectivePanel({
  title,
  emptyText,
  groups,
}: {
  readonly title: string;
  readonly emptyText: string;
  readonly groups: readonly StoryPerspectiveGroup[];
}): JSX.Element {
  return (
    <div className={styles.perspectivePanel}>
      <h3 className={styles.perspectiveTitle}>{title}</h3>
      {groups.length === 0 ? (
        <p className={styles.fieldDescription}>{emptyText}</p>
      ) : (
        groups.map((group) => (
          <div className={styles.perspectiveGroup} key={group.entityId}>
            <span className={styles.perspectiveGroupLabel}>{group.label}</span>
            <ul className={styles.perspectiveList}>
              {group.entries.map((entry) => (
                <li className={styles.perspectiveEntry} key={entry.stateId}>
                  <span className={styles.perspectiveKind}>{entry.kind}</span>
                  <span className={styles.perspectiveSummary}>{entry.summary}</span>
                  {entry.verdict === 'unlinked' ? null : (
                    <span
                      className={styles.perspectiveVerdict}
                      data-verdict={entry.verdict}
                    >
                      {describeStoryPerspectiveVerdict(entry.verdict)}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
    </div>
  );
}

function getProfileFieldSelectOptions(field: CharacterProfileFieldDefinition): readonly string[] {
  if (field.key === 'gender') {
    return characterGenderOptions.map((option) => option.value);
  }

  const settings = field.settings;

  if (!isProfileFieldSettingsRecord(settings)) {
    return [];
  }

  const options = settings.options;

  return Array.isArray(options)
    ? options.filter((option): option is string => typeof option === 'string' && option.length > 0)
    : [];
}

function isProfileFieldSettingsRecord(value: unknown): value is { readonly options?: unknown } {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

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
          title="Вывести персонажа из игры?"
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
            <Archive size={16} aria-hidden="true" />
            {isDeleting ? 'Вывожу...' : 'Вывести из игры'}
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
        <p>{form.summary || 'Описание персонажа не задано.'}</p>
      </section>

      <section className={styles.sideBlock}>
        <h2>Связи</h2>
        {(form.attributes.relations_summary ?? '').length > 0 ? (
          <p>{form.attributes.relations_summary ?? ''}</p>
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
    <div className={proposalStyles.inlineProposal}>
      <div>
        <strong>AI предлагает</strong>
        <p>{change.nextValue || 'пусто'}</p>
      </div>
      <div className={proposalStyles.inlineProposalActions}>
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
      className={proposalStyles.proposal}
      role="region"
    >
      <header className={proposalStyles.proposalHeader}>
        <div>
          <strong>{proposal.summary}</strong>
          <span>{proposal.changes.length} полей ожидают решения</span>
        </div>
        <div className={proposalStyles.proposalActions}>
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
      <div className={proposalStyles.proposalList}>
        {proposal.changes.map((change) => (
          <article className={proposalStyles.proposalChange} key={change.id}>
            <header>
              <strong>
                {change.label}
                <span className={proposalStyles.proposalTier}>
                  {change.kind === 'visibility' ? 'видимость' : 'атрибут · T1'}
                </span>
              </strong>
              <div className={proposalStyles.proposalActions}>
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
            <div className={proposalStyles.proposalDiff}>
              <p className={proposalStyles.proposalBefore}>
                <span>Было</span>
                {change.previousValue || 'пусто'}
              </p>
              <p className={proposalStyles.proposalAfter}>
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

export function CharacterBeliefProposalBanner({
  errorMessage,
  onResolve,
  proposal,
}: {
  readonly errorMessage: string;
  readonly onResolve: (accepted: boolean) => void;
  readonly proposal: CharacterBeliefProposal;
}): JSX.Element {
  const verdict = describeBeliefVerdict(proposal.verdict);

  return (
    <section
      aria-label="Предложенное убеждение персонажа"
      className={proposalStyles.proposal}
      role="region"
    >
      <header className={proposalStyles.proposalHeader}>
        <div>
          <strong>
            {proposal.summary}
            <span className={proposalStyles.proposalTier}>убеждение · T3</span>
          </strong>
          <span>
            О: {proposal.targetLabel}
            {proposal.aboutAttribute === null ? '' : ` · атрибут «${proposal.aboutAttribute}»`}
            {` · уверенность ${Math.round(proposal.confidence * 100)}%`}
            {verdict === null ? '' : ` · ${verdict}`}
          </span>
        </div>
        <div className={proposalStyles.proposalActions}>
          <Button onClick={() => onResolve(false)} type="button" variant="ghost">
            <X size={16} aria-hidden="true" />
            Отклонить
          </Button>
          <Button onClick={() => onResolve(true)} type="button" variant="primary">
            <Check size={16} aria-hidden="true" />
            Сохранить убеждение
          </Button>
        </div>
      </header>
      <div className={proposalStyles.proposalList}>
        <article className={proposalStyles.proposalChange}>
          <div className={proposalStyles.proposalDiff}>
            <p className={proposalStyles.proposalAfter}>
              <span>Думает</span>
              {proposal.belief || 'пусто'}
            </p>
          </div>
        </article>
        {errorMessage.length > 0 ? (
          <p className={proposalStyles.proposalBefore} role="alert">
            {errorMessage}
          </p>
        ) : null}
      </div>
    </section>
  );
}

export function CharacterAgentProposalPreview({
  onAllChangesStatus,
  onChangeStatus,
  proposal,
}: {
  readonly onAllChangesStatus: (accepted: boolean) => void;
  readonly onChangeStatus: (changeId: string, accepted: boolean) => void;
  readonly proposal: CharacterAgentProposal;
}): JSX.Element {
  return (
    <section
      aria-label="Предложенные правки агента персонажа"
      className={proposalStyles.proposal}
      role="region"
    >
      <header className={proposalStyles.proposalHeader}>
        <div>
          <strong>{proposal.summary}</strong>
          <span>{proposal.changes.length} полей агента ожидают решения</span>
        </div>
        <div className={proposalStyles.proposalActions}>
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
      <div className={proposalStyles.proposalList}>
        {proposal.changes.map((change) => (
          <article className={proposalStyles.proposalChange} key={change.id}>
            <header>
              <strong>{change.label}</strong>
              <div className={proposalStyles.proposalActions}>
                <Button
                  aria-label={`Отклонить поле агента ${change.label}`}
                  onClick={() => onChangeStatus(change.id, false)}
                  type="button"
                  variant="ghost"
                >
                  <X size={15} aria-hidden="true" />
                  Отклонить
                </Button>
                <Button
                  aria-label={`Принять поле агента ${change.label}`}
                  onClick={() => onChangeStatus(change.id, true)}
                  type="button"
                  variant="primary"
                >
                  <Check size={15} aria-hidden="true" />
                  Принять
                </Button>
              </div>
            </header>
            <div className={proposalStyles.proposalDiff}>
              <p className={proposalStyles.proposalBefore}>
                <span>Было</span>
                {change.previousValue || 'пусто'}
              </p>
              <p className={proposalStyles.proposalAfter}>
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
