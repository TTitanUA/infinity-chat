import type { JSX } from 'react';
import {
  ArrowLeft,
  Bot,
  Check,
  Circle,
  CircleCheck,
  Play,
  RotateCcw,
  Save,
  ScrollText,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import type { StoryScenePreparationReadinessItem } from '@features/projects/story-scene-preparation-model';
import { formatStoryEntityRef } from '@shared/story-entity-refs';
import {
  Button,
  IconButton,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
  StatusChip,
} from '@shared/ui';
import proposalStyles from './story-profile-proposal.module.css';
import styles from './StoryCharacterScreen.module.css';
import type { StorySceneScreenLoadStatus } from './story-scene-screen-content';
import {
  describeScenePhase,
  isSceneReferenceSelected,
  type CharacterEntity,
  type SceneRoleMode,
} from './story-scene-screen-model';
import type {
  StorySceneAgentClarityRow,
  StorySceneAgentClarityTone,
} from './story-scene-agent-clarity-model';
import type {
  SceneProfileProposal,
  SceneProfileProposalChange,
  StorySceneForm,
} from './story-scene-proposals';

type StorySceneScreenHeaderProps = {
  readonly assistantOpen: boolean;
  readonly deleteStatus: 'deleting' | 'error' | 'idle';
  readonly isEditable: boolean;
  // Чек-лист готовности (Ф2, тот же evaluateStoryScenePreparationReadiness, что и сайдбар) — кнопка
  // «Запустить сцену» визуально активируется, только когда все пункты зелёные. Реальная валидация
  // при клике (saveScene({requireValid: true}) → handleStartScene) остаётся прежней и единственной
  // источник правды; этот проп лишь синхронизирует disabled-состояние с тем же результатом.
  readonly isReadyToStart: boolean;
  readonly loadStatus: StorySceneScreenLoadStatus;
  readonly onAssistantToggle: () => void;
  readonly onBack: () => void;
  readonly onDelete: () => void;
  readonly onResetGenerated: () => void;
  readonly onSave: () => void;
  readonly onStart: () => void;
  readonly projectTitle: string | null;
  readonly resetStatus: 'error' | 'idle' | 'resetting';
  readonly saveErrorMessage: string;
  readonly saveStatus: 'error' | 'idle' | 'saved' | 'saving';
  readonly sessionLoaded: boolean;
  readonly title: string;
};

export function StorySceneScreenHeader({
  assistantOpen,
  deleteStatus,
  isEditable,
  isReadyToStart,
  loadStatus,
  onAssistantToggle,
  onBack,
  onDelete,
  onResetGenerated,
  onSave,
  onStart,
  projectTitle,
  resetStatus,
  saveErrorMessage,
  saveStatus,
  sessionLoaded,
  title,
}: StorySceneScreenHeaderProps): JSX.Element {
  const actionDisabled = loadStatus !== 'loaded' || !isEditable || saveStatus === 'saving';
  const startDisabled = actionDisabled || !isReadyToStart;

  return (
    <header className={styles.header}>
      <div className={styles.titleBlock}>
        <span className={styles.kicker}>
          <ScrollText size={16} aria-hidden="true" />
          Story scene
        </span>
        <h1 id="story-scene-title">{title}</h1>
        <p>{projectTitle ?? 'Редактор сцены'}</p>
      </div>
      <div className={styles.actions}>
        <IconButton label="Назад к пульту" onClick={onBack}>
          <ArrowLeft size={17} aria-hidden="true" />
        </IconButton>
        <IconButton
          aria-expanded={assistantOpen}
          disabled={loadStatus !== 'loaded' || !isEditable}
          label="AI ассистент"
          onClick={onAssistantToggle}
        >
          <Bot size={17} aria-hidden="true" />
        </IconButton>
        <IconButton
          disabled={
            loadStatus !== 'loaded' ||
            !sessionLoaded ||
            deleteStatus === 'deleting' ||
            resetStatus === 'resetting'
          }
          label="Очистить сцену"
          onClick={onResetGenerated}
        >
          <RotateCcw size={17} aria-hidden="true" />
        </IconButton>
        <IconButton
          disabled={
            loadStatus !== 'loaded' ||
            !sessionLoaded ||
            deleteStatus === 'deleting' ||
            resetStatus === 'resetting'
          }
          label="Удалить сцену"
          onClick={onDelete}
        >
          <Trash2 size={17} aria-hidden="true" />
        </IconButton>
        {saveStatus === 'saved' ? (
          <StatusChip
            className={styles.actionStatus}
            dotLabel="Сохранено"
            role="status"
            tone="success"
          >
            Сохранено
          </StatusChip>
        ) : null}
        {saveStatus === 'error' ? (
          <StatusChip
            className={styles.actionStatus}
            dotLabel="Не сохранено"
            role="alert"
            title={saveErrorMessage || 'Не сохранено'}
            tone="warning"
          >
            Не сохранено
          </StatusChip>
        ) : null}
        <Button disabled={actionDisabled} onClick={onSave} variant="secondary">
          <Save size={16} aria-hidden="true" />
          Сохранить сцену
        </Button>
        <Button disabled={startDisabled} onClick={onStart} variant="primary">
          <Play size={16} aria-hidden="true" />
          Запустить сцену
        </Button>
      </div>
    </header>
  );
}

export function ResetSceneGeneratedDialog({
  errorMessage,
  isResetting,
  onCancel,
  onConfirm,
  sceneTitle,
}: {
  readonly errorMessage: string;
  readonly isResetting: boolean;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
  readonly sceneTitle: string;
}): JSX.Element {
  return (
    <ModalBackdrop>
      <ModalDialog labelledBy="reset-scene-title">
        <ModalHeader
          closeLabel="Закрыть"
          onClose={onCancel}
          title="Очистить сцену?"
          titleId="reset-scene-title"
        />
        <ModalBody>
          <p>
            Сцена <strong>{sceneTitle}</strong> останется в проекте, но сообщения, временная
            память, сводки и состояние этой сцены будут удалены. Подготовку можно будет
            редактировать заново.
          </p>
          {errorMessage.length > 0 ? (
            <p role="alert" className={styles.saveError}>
              {errorMessage}
            </p>
          ) : null}
        </ModalBody>
        <ModalFooter>
          <Button disabled={isResetting} onClick={onCancel} variant="ghost">
            Отмена
          </Button>
          <Button disabled={isResetting} onClick={onConfirm} variant="primary">
            <RotateCcw size={16} aria-hidden="true" />
            {isResetting ? 'Очищаю...' : 'Очистить'}
          </Button>
        </ModalFooter>
      </ModalDialog>
    </ModalBackdrop>
  );
}

export function DeleteSceneDialog({
  errorMessage,
  isDeleting,
  onCancel,
  onConfirm,
  sceneTitle,
}: {
  readonly errorMessage: string;
  readonly isDeleting: boolean;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
  readonly sceneTitle: string;
}): JSX.Element {
  return (
    <ModalBackdrop>
      <ModalDialog labelledBy="delete-scene-title">
        <ModalHeader
          closeLabel="Закрыть"
          onClose={onCancel}
          title="Удалить сцену?"
          titleId="delete-scene-title"
        />
        <ModalBody>
          <p>
            Сцена <strong>{sceneTitle}</strong> будет удалена и исчезнет из карты истории.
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

export function SceneReferenceChecklist({
  'aria-label': ariaLabel,
  emptyLabel,
  items,
  labelPrefix,
  onToggle,
  selectedText,
}: {
  readonly 'aria-label': string;
  readonly emptyLabel: string;
  readonly items: readonly CharacterEntity[];
  readonly labelPrefix: string;
  readonly onToggle: (refSlug: string, selected: boolean) => void;
  readonly selectedText: string;
}): JSX.Element {
  if (items.length === 0) {
    return (
      <div aria-label={ariaLabel} className={styles.entityChecklist} role="group">
        <p className={styles.entityChecklistEmpty}>{emptyLabel}</p>
      </div>
    );
  }

  return (
    <div aria-label={ariaLabel} className={styles.entityChecklist} role="group">
      {items.map((item) => {
        const formattedRef = formatStoryEntityRef(item);

        return (
          <label className={styles.entityChecklistItem} key={item.id}>
            <input
              aria-label={`${labelPrefix} ${formattedRef}`}
              checked={isSceneReferenceSelected(selectedText, item)}
              onChange={(event) => onToggle(item.refSlug, event.currentTarget.checked)}
              type="checkbox"
            />
            <span>
              <strong>{formattedRef}</strong>
              {item.summary.trim().length > 0 ? <small>{item.summary}</small> : null}
            </span>
          </label>
        );
      })}
    </div>
  );
}

export function ActorControllerControls({
  agentRows = [],
  characters,
  onChange,
  onConfigureActor,
  playerRoleEntityId,
  playerRoleMode,
}: {
  readonly agentRows?: readonly StorySceneAgentClarityRow[];
  readonly characters: readonly CharacterEntity[];
  readonly onChange: (character: CharacterEntity, controller: 'ai-personal' | 'player') => void;
  readonly onConfigureActor: (character: CharacterEntity) => void;
  readonly playerRoleEntityId: string | null;
  readonly playerRoleMode: SceneRoleMode;
}): JSX.Element | null {
  if (characters.length === 0) {
    return null;
  }

  const agentRowsByCharacterId = new Map(agentRows.map((row) => [row.character.id, row]));

  return (
    <div aria-label="Контроллеры участников" className={styles.actorControllers} role="group">
      {characters.map((character) => {
        const formattedRef = formatStoryEntityRef(character);
        const isPlayerControlled =
          playerRoleMode === 'character' && playerRoleEntityId === character.id;
        const agentRow = agentRowsByCharacterId.get(character.id);

        return (
          <div className={styles.actorControllerRow} key={character.id}>
            <div className={styles.actorControllerIdentity}>
              <strong>{formattedRef}</strong>
              {agentRow ? <ActorControllerStatus row={agentRow} /> : null}
            </div>
            <div className={styles.actorControllerOptions}>
              <label>
                <input
                  aria-label={`AI управляет ${formattedRef}`}
                  checked={!isPlayerControlled}
                  name={`actor-controller-${character.id}`}
                  onChange={() => onChange(character, 'ai-personal')}
                  type="radio"
                />
                <span>AI</span>
              </label>
              <label>
                <input
                  aria-label={`Игрок управляет ${formattedRef}`}
                  checked={isPlayerControlled}
                  name={`actor-controller-${character.id}`}
                  onChange={() => onChange(character, 'player')}
                  type="radio"
                />
                <span>Игрок</span>
              </label>
              <IconButton
                label={`Настроить ${formattedRef}`}
                onClick={() => onConfigureActor(character)}
              >
                <Settings size={16} aria-hidden="true" />
              </IconButton>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function ActorControllerStatus({ row }: { readonly row: StorySceneAgentClarityRow }): JSX.Element {
  return (
    <div className={styles.actorControllerStatus}>
      <div className={styles.actorControllerChips}>
        <StatusChip
          dotLabel={row.controller.label}
          title={row.controller.description}
          tone={getStatusChipTone(row.controller.tone)}
        >
          {row.controller.label}
        </StatusChip>
        <StatusChip
          dotLabel={row.agentStatus.label}
          title={row.agentStatus.description}
          tone={getStatusChipTone(row.agentStatus.tone)}
        >
          {row.agentStatus.label}
        </StatusChip>
      </div>
      <small>{row.controller.description}</small>
      <small>{row.agentStatus.description}</small>
    </div>
  );
}

function getStatusChipTone(tone: StorySceneAgentClarityTone): 'info' | 'success' | 'warning' {
  return tone === 'muted' ? 'info' : tone;
}

/**
 * Компактный чек-лист готовности сцены (Ф2): локация/кастинг/цели ai-персонажей/опенинг, оценённые
 * из ТЕКУЩЕГО состояния формы (не RPC) — evaluateStoryScenePreparationReadiness та же модель, что и
 * валидация сабмита, просто без блокировки.
 */
export function SceneReadinessChecklist({
  items,
}: {
  readonly items: readonly StoryScenePreparationReadinessItem[];
}): JSX.Element {
  return (
    <section className={styles.sideBlock}>
      <span className={styles.kicker}>
        <Check size={15} aria-hidden="true" />
        Готовность
      </span>
      <h2>Чек-лист сцены</h2>
      <ul aria-label="Чек-лист готовности сцены" className={styles.readinessList}>
        {items.map((item) => (
          <li className={styles.readinessRow} key={item.id}>
            {item.ready ? (
              <CircleCheck
                aria-hidden="true"
                className={`${styles.readinessIcon} ${styles.readinessIconOk}`}
                size={16}
              />
            ) : (
              <Circle
                aria-hidden="true"
                className={`${styles.readinessIcon} ${styles.readinessIconPending}`}
                size={16}
              />
            )}
            <span className={styles.readinessText}>
              <span className={styles.readinessLabel}>{item.label}</span>
              <span className={styles.readinessDetail}>{item.detail}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function SceneSummary({
  form,
  phase,
  roleModeLabel,
}: {
  readonly form: StorySceneForm;
  readonly phase: string;
  readonly roleModeLabel: string;
}): JSX.Element {
  return (
    <section className={styles.sideBlock}>
      <span className={styles.kicker}>
        <ScrollText size={15} aria-hidden="true" />
        Snapshot
      </span>
      <h2>Сцена</h2>
      <dl className={styles.summaryList}>
        <SummaryRow label="Фаза" value={describeScenePhase(phase)} />
        <SummaryRow label="Место" value={form.location || 'не задано'} />
        <SummaryRow label="Роль игрока" value={roleModeLabel} />
        <SummaryRow label="Название роли" value={form.playerRoleLabel || 'не задано'} />
        <SummaryRow
          label="Длина"
          value={
            form.softLengthValue
              ? `${form.softLengthValue} ходов${form.softLengthNote ? `, ${form.softLengthNote}` : ''}`
              : form.softLengthNote || 'не задано'
          }
        />
      </dl>
    </section>
  );
}

export function SceneInlineProposal({
  change,
  onChangeStatus,
}: {
  readonly change: SceneProfileProposalChange;
  readonly onChangeStatus: (changeId: string, accepted: boolean) => void;
}): JSX.Element {
  return (
    <div className={proposalStyles.inlineProposal}>
      <div>
        <strong>AI предлагает</strong>
        <p>{change.displayNextValue ?? change.nextValue ?? 'пусто'}</p>
        {change.validationError ? (
          <StatusChip dotLabel={change.validationError} role="alert" tone="warning">
            {change.validationError}
          </StatusChip>
        ) : null}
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
          disabled={change.validationError !== undefined}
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

export function SceneProfileProposalPreview({
  onAllChangesStatus,
  onChangeStatus,
  proposal,
}: {
  readonly onAllChangesStatus: (accepted: boolean) => void;
  readonly onChangeStatus: (changeId: string, accepted: boolean) => void;
  readonly proposal: SceneProfileProposal;
}): JSX.Element {
  const hasApplicableChanges = proposal.changes.some(
    (change) => change.validationError === undefined,
  );

  return (
    <section
      aria-label="Предложенные правки сцены"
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
          <Button
            disabled={!hasApplicableChanges}
            onClick={() => onAllChangesStatus(true)}
            type="button"
            variant="primary"
          >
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
                  disabled={change.validationError !== undefined}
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
                {change.displayPreviousValue ?? change.previousValue ?? 'пусто'}
              </p>
              <p className={proposalStyles.proposalAfter}>
                <span>Стало</span>
                {change.displayNextValue ?? change.nextValue ?? 'пусто'}
              </p>
            </div>
            {change.validationError ? (
              <StatusChip dotLabel={change.validationError} role="alert" tone="warning">
                {change.validationError}
              </StatusChip>
            ) : null}
          </article>
        ))}
      </div>
    </section>
  );
}

export function SceneValidationError({
  code,
}: {
  readonly code: string | undefined;
}): JSX.Element | null {
  if (code === undefined) {
    return null;
  }

  const message =
    code === 'locationRequired'
      ? 'Укажите место сцены.'
      : code === 'participantsRequired'
        ? 'Укажите хотя бы одного участника.'
        : code === 'openingSituationRequired'
          ? 'Опишите стартовую ситуацию.'
          : code === 'storyEntityReferencesUnavailable'
            ? 'Справочник сущностей истории недоступен.'
            : 'Неизвестная ссылка на сущность истории.';

  return (
    <StatusChip dotLabel={message} role="alert" tone="warning">
      {message}
    </StatusChip>
  );
}

function SummaryRow({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <div className={styles.summaryRow}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
