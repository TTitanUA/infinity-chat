import { useEffect, useMemo, useState, type FormEvent, type JSX } from 'react';
import {
  ArrowLeft,
  Bot,
  Check,
  Eye,
  Save,
  SlidersHorizontal,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import { selectActiveOverlay, useUiStore } from '@app/state';
import type { IpcResponse } from '@shared/ipc';
import type { StoryEntityVisibility } from '@shared/story-codex';
import {
  Button,
  IconButton,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
  StatusChip,
  TextInput,
} from '@shared/ui';
import { StoryCharacterAssistantDrawer } from './StoryCharacterAssistantDrawer';
import styles from './StoryCharacterScreen.module.css';
import type { CharacterProfilePatchToolCall } from './story-character-assistant-tools';
import {
  applyCharacterProposalChange,
  createActiveProfileFieldDefinitions,
  createAgentConfig,
  createAssistantProfile,
  createCharacterAssistantChatKey,
  createCharacterAttributes,
  createCharacterForm,
  createCharacterProfileProposal,
  createRelationRows,
  describeProfileStatus,
  describeVisibility,
  findCharacterEntity,
  getDeleteErrorMessage,
  getErrorMessage,
  getSourceNodeId,
  profileStatusOptions,
  sortProfileFields,
  upsertCharacter,
  type CharacterAgent,
  type CharacterAgentDraft,
  type CharacterAttributesDraft,
  type CharacterEntity,
  type CharacterForm,
  type CharacterProfileProposal,
  type CharacterProfileProposalChange,
  type CharacterProfileStatus,
  type CharacterProposalField,
  type ProfileFieldSchema,
  type StoryRelation,
} from './story-character-screen-model';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
type LoadStatus = 'loading' | 'loaded' | 'template-required' | 'not-found' | 'error';
type DeleteStatus = 'deleting' | 'error' | 'idle';
type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

type StoryCharacterScreenProps = {
  readonly characterId: string;
  readonly onBackToProject: () => Promise<void> | void;
  readonly onOpenProfileFields?: () => Promise<void> | void;
  readonly projectId: string;
};

export function StoryCharacterScreen({
  characterId,
  onBackToProject,
  onOpenProfileFields,
  projectId,
}: StoryCharacterScreenProps): JSX.Element {
  const activeOverlay = useUiStore(selectActiveOverlay);
  const closeOverlay = useUiStore((state) => state.closeOverlay);
  const openOverlay = useUiStore((state) => state.openOverlay);
  const [agent, setAgent] = useState<CharacterAgent | null>(null);
  const [agentTouched, setAgentTouched] = useState(false);
  const [characters, setCharacters] = useState<readonly CharacterEntity[]>([]);
  const [entity, setEntity] = useState<CharacterEntity | null>(null);
  const [form, setForm] = useState<CharacterForm | null>(null);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteErrorMessage, setDeleteErrorMessage] = useState('');
  const [deleteStatus, setDeleteStatus] = useState<DeleteStatus>('idle');
  const [profileProposal, setProfileProposal] = useState<CharacterProfileProposal | null>(null);
  const [profileFields, setProfileFields] = useState<readonly ProfileFieldSchema[]>([]);
  const [project, setProject] = useState<StoryProject | null>(null);
  const [relations, setRelations] = useState<readonly StoryRelation[]>([]);
  const [saveErrorMessage, setSaveErrorMessage] = useState('');
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const sourceNodeId = getSourceNodeId(entity?.attributes) ?? characterId;
  const relationRows = useMemo(
    () =>
      createRelationRows({
        characterId: entity?.id ?? sourceNodeId,
        characters,
        relations,
      }),
    [characters, entity?.id, relations, sourceNodeId],
  );
  const title = form?.name.trim() || form?.label.trim() || 'Персонаж';
  const screenTitle = 'Редактор персонажа';
  const assistantOpen = activeOverlay === 'storyCharacterAssistant';
  const assistantChatKey = useMemo(
    () => createCharacterAssistantChatKey(sourceNodeId),
    [sourceNodeId],
  );
  const activeProfileFieldDefinitions = useMemo(
    () => createActiveProfileFieldDefinitions(profileFields),
    [profileFields],
  );
  const assistantProfile = useMemo(
    () =>
      form === null
        ? null
        : createAssistantProfile(
            form,
            sourceNodeId,
            entity?.refSlug ?? 'UNRESOLVED_REF',
            activeProfileFieldDefinitions,
          ),
    [activeProfileFieldDefinitions, entity?.refSlug, form, sourceNodeId],
  );

  useEffect(() => {
    let cancelled = false;

    async function loadCharacterScreen(): Promise<void> {
      setLoadStatus('loading');
      setSaveErrorMessage('');
      setSaveStatus('idle');

      try {
        const loadedProject = await window.infinity.projects.get({ id: projectId });

        if (cancelled) {
          return;
        }

        if (!loadedProject || loadedProject.type !== 'interactive-story') {
          setLoadStatus('error');
          return;
        }

        const storySetup = loadedProject.storySetup ?? {
          draftMarkdown: '',
          setupPhase: 'template-pending',
          templateId: null,
        };

        if (storySetup.templateId === null) {
          setProject(loadedProject);
          setLoadStatus('template-required');
          return;
        }

        const [loadedCharacters, loadedRelations, loadedAgents, loadedProfileFields] =
          await Promise.all([
            window.infinity.storyCodex.listEntities({ projectId, kindId: 'character' }),
            window.infinity.storyCodex.listRelations({ projectId }),
            window.infinity.storyCharacterAgents.list({ projectId }),
            window.infinity.storyCodex.listProfileFields({ projectId, kindId: 'character' }),
          ]);

        if (cancelled) {
          return;
        }

        const loadedEntity = findCharacterEntity(loadedCharacters, characterId);

        if (!loadedEntity) {
          setProject(loadedProject);
          setCharacters(loadedCharacters);
          setRelations(loadedRelations);
          setLoadStatus('not-found');
          return;
        }

        const loadedAgent = loadedEntity
          ? (loadedAgents.find((item) => item.entityId === loadedEntity.id) ?? null)
          : null;

        setAgent(loadedAgent);
        setAgentTouched(false);
        setCharacters(loadedCharacters);
        setEntity(loadedEntity);
        setForm(createCharacterForm(loadedEntity, loadedAgent));
        setProfileFields(sortProfileFields(loadedProfileFields));
        setProfileProposal(null);
        setProject(loadedProject);
        setRelations(loadedRelations);
        setLoadStatus('loaded');
      } catch {
        if (!cancelled) {
          setLoadStatus('error');
        }
      }
    }

    void loadCharacterScreen();

    return () => {
      cancelled = true;
    };
  }, [characterId, projectId]);

  useEffect(() => {
    return () => {
      if (useUiStore.getState().activeOverlay === 'storyCharacterAssistant') {
        useUiStore.getState().closeOverlay();
      }
    };
  }, []);

  useEffect(() => {
    if (
      (loadStatus === 'template-required' ||
        loadStatus === 'not-found' ||
        loadStatus === 'error') &&
      assistantOpen
    ) {
      closeOverlay();
    }
  }, [assistantOpen, closeOverlay, loadStatus]);

  async function handleSaveCharacter(): Promise<void> {
    if (form === null || loadStatus !== 'loaded' || saveStatus === 'saving') {
      return;
    }

    const name = form.name.trim();
    const label = form.label.trim() || name;

    if (name.length === 0) {
      setSaveErrorMessage('Имя персонажа обязательно.');
      setSaveStatus('error');
      return;
    }

    setSaveErrorMessage('');
    setSaveStatus('saving');

    try {
      const attributes = createCharacterAttributes({
        draft: form.attributes,
        existingAttributes: entity?.attributes,
        name,
        sourceNodeId,
      });
      const savedEntity =
        entity === null
          ? await window.infinity.storyCodex.createEntity({
              projectId,
              kindId: 'character',
              label,
              summary: form.summary.trim(),
              visibility: form.visibility,
              attributes,
            })
          : await window.infinity.storyCodex.updateEntity({
              projectId,
              id: entity.id,
              label,
              summary: form.summary.trim(),
              visibility: form.visibility,
              attributes,
            });

      setEntity(savedEntity);
      setCharacters((current) => upsertCharacter(current, savedEntity));

      if (agentTouched || agent?.id !== null) {
        const savedAgent = await window.infinity.storyCharacterAgents.update({
          projectId,
          entityId: savedEntity.id,
          config: createAgentConfig(form.agent),
        });

        setAgent(savedAgent);
        setAgentTouched(false);
      }

      setSaveStatus('saved');
    } catch (error) {
      setSaveErrorMessage(getErrorMessage(error));
      setSaveStatus('error');
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void handleSaveCharacter();
  }

  function handleBack(): void {
    if (assistantOpen) {
      closeOverlay();
    }

    void onBackToProject();
  }

  function handleAssistantToggle(): void {
    if (assistantOpen) {
      closeOverlay();
      return;
    }

    openOverlay('storyCharacterAssistant');
  }

  function handleOpenProfileFields(): void {
    void onOpenProfileFields?.();
  }

  function handleDeleteRequest(): void {
    if (loadStatus !== 'loaded' || entity === null) {
      return;
    }

    setDeleteErrorMessage('');
    setDeleteStatus('idle');
    setDeleteConfirmOpen(true);
  }

  function handleDeleteCancel(): void {
    if (deleteStatus === 'deleting') {
      return;
    }

    setDeleteConfirmOpen(false);
    setDeleteErrorMessage('');
    setDeleteStatus('idle');
  }

  async function handleDeleteConfirm(): Promise<void> {
    if (entity === null || deleteStatus === 'deleting') {
      return;
    }

    setDeleteErrorMessage('');
    setDeleteStatus('deleting');

    try {
      await window.infinity.storyCodex.archiveEntity({
        projectId,
        id: entity.id,
      });

      if (assistantOpen) {
        closeOverlay();
      }

      setDeleteConfirmOpen(false);
      setDeleteStatus('idle');
      await onBackToProject();
    } catch (error) {
      setDeleteErrorMessage(getDeleteErrorMessage(error));
      setDeleteStatus('error');
    }
  }

  function handleProfileProposal(toolCall: CharacterProfilePatchToolCall): void {
    if (form === null) {
      return;
    }

    const nextProposal = createCharacterProfileProposal(
      toolCall,
      form,
      activeProfileFieldDefinitions,
    );

    if (nextProposal !== null) {
      setProfileProposal(nextProposal);
    }
  }

  function handleProposalChangeStatus(changeId: string, accepted: boolean): void {
    setProfileProposal((currentProposal) => {
      if (currentProposal === null) {
        return null;
      }

      const change = currentProposal.changes.find((item) => item.id === changeId);

      if (change !== undefined && accepted) {
        setForm((currentForm) =>
          currentForm === null ? currentForm : applyCharacterProposalChange(currentForm, change),
        );
        setSaveErrorMessage('');
        setSaveStatus('idle');
      }

      const nextChanges = currentProposal.changes.filter((item) => item.id !== changeId);

      return nextChanges.length > 0 ? { ...currentProposal, changes: nextChanges } : null;
    });
  }

  function handleAllProposalChanges(accepted: boolean): void {
    setProfileProposal((currentProposal) => {
      if (currentProposal === null) {
        return null;
      }

      if (accepted) {
        setForm((currentForm) =>
          currentForm === null
            ? currentForm
            : currentProposal.changes.reduce(applyCharacterProposalChange, currentForm),
        );
        setSaveErrorMessage('');
        setSaveStatus('idle');
      }

      return null;
    });
  }

  function updateForm(patch: Partial<CharacterForm>): void {
    setForm((current) => (current === null ? current : { ...current, ...patch }));
    setSaveErrorMessage('');
    setSaveStatus('idle');
  }

  function updateAttributes(patch: Partial<CharacterAttributesDraft>): void {
    setForm((current) =>
      current === null ? current : { ...current, attributes: { ...current.attributes, ...patch } },
    );
    setSaveErrorMessage('');
    setSaveStatus('idle');
  }

  function updateAgent(patch: Partial<CharacterAgentDraft>): void {
    setForm((current) =>
      current === null ? current : { ...current, agent: { ...current.agent, ...patch } },
    );
    setAgentTouched(true);
    setSaveErrorMessage('');
    setSaveStatus('idle');
  }

  function renderInlineProposal(field: CharacterProposalField): JSX.Element | null {
    const change = profileProposal?.changes.find((item) => item.field === field);

    if (change === undefined) {
      return null;
    }

    return <CharacterInlineProposal change={change} onChangeStatus={handleProposalChangeStatus} />;
  }

  return (
    <section aria-labelledby="story-character-title" className={styles.screen}>
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.kicker}>
            <UserRound size={16} aria-hidden="true" />
            Story character
          </span>
          <h1 id="story-character-title">{title}</h1>
          <p>{project?.title ?? screenTitle}</p>
        </div>
        <div className={styles.actions}>
          <IconButton label="Назад к пульту" onClick={handleBack}>
            <ArrowLeft size={17} aria-hidden="true" />
          </IconButton>
          {onOpenProfileFields ? (
            <IconButton
              disabled={loadStatus !== 'loaded'}
              label="Настроить поля профиля"
              onClick={handleOpenProfileFields}
            >
              <SlidersHorizontal size={17} aria-hidden="true" />
            </IconButton>
          ) : null}
          <IconButton
            aria-expanded={assistantOpen}
            disabled={loadStatus !== 'loaded'}
            label="AI ассистент"
            onClick={handleAssistantToggle}
          >
            <Bot size={17} aria-hidden="true" />
          </IconButton>
          <IconButton
            disabled={loadStatus !== 'loaded' || entity === null || deleteStatus === 'deleting'}
            label="Удалить персонажа"
            onClick={handleDeleteRequest}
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
          <Button
            disabled={loadStatus !== 'loaded' || saveStatus === 'saving'}
            onClick={() => void handleSaveCharacter()}
            variant="primary"
          >
            <Save size={16} aria-hidden="true" />
            Сохранить персонажа
          </Button>
        </div>
      </header>

      {saveStatus === 'error' && saveErrorMessage.length > 0 ? (
        <p className={styles.saveError} role="alert">
          {saveErrorMessage}
        </p>
      ) : null}

      {renderContent()}

      {assistantOpen && loadStatus === 'loaded' && project !== null && assistantProfile !== null ? (
        <StoryCharacterAssistantDrawer
          characterId={sourceNodeId}
          chatKey={assistantChatKey}
          onClose={closeOverlay}
          onProfileProposal={(toolCall) =>
            handleProfileProposal(toolCall as CharacterProfilePatchToolCall)
          }
          profile={assistantProfile}
          project={project}
          projectId={projectId}
        />
      ) : null}
      {deleteConfirmOpen ? (
        <DeleteCharacterDialog
          characterTitle={title}
          errorMessage={deleteErrorMessage}
          isDeleting={deleteStatus === 'deleting'}
          onCancel={handleDeleteCancel}
          onConfirm={() => void handleDeleteConfirm()}
        />
      ) : null}
    </section>
  );

  function renderContent(): JSX.Element {
    if (loadStatus === 'loading') {
      return <p className={styles.message}>Загружаем персонажа...</p>;
    }

    if (loadStatus === 'template-required') {
      return <p className={styles.message}>Сначала выберите шаблон истории.</p>;
    }

    if (loadStatus === 'not-found') {
      return <p className={styles.message}>Персонаж не найден.</p>;
    }

    if (loadStatus === 'error' || form === null) {
      return <p className={styles.message}>Не удалось открыть экран персонажа.</p>;
    }

    return (
      <main className={styles.layout}>
        <form className={styles.form} onSubmit={handleSubmit}>
          {profileProposal !== null ? (
            <CharacterProfileProposalPreview
              onAllChangesStatus={handleAllProposalChanges}
              onChangeStatus={handleProposalChangeStatus}
              proposal={profileProposal}
            />
          ) : null}

          <section className={styles.block}>
            <header>
              <h2>Карточка</h2>
              <p>Минимальная шапка персонажа: UI-метка, имя, статус, важность и описание.</p>
            </header>
            <div className={styles.twoColumns}>
              <label className={styles.field}>
                <span>Метка</span>
                <TextInput
                  aria-label="Метка"
                  onChange={(event) => updateForm({ label: event.currentTarget.value })}
                  value={form.label}
                />
              </label>
              <label className={styles.field}>
                <span>Имя</span>
                <TextInput
                  aria-label="Имя"
                  onChange={(event) => updateForm({ name: event.currentTarget.value })}
                  value={form.name}
                />
                {renderInlineProposal('name')}
              </label>
              <label className={styles.field}>
                <span>Статус</span>
                <select
                  aria-label="Статус"
                  onChange={(event) =>
                    updateAttributes({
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
                  onChange={(event) => updateAttributes({ importance: event.currentTarget.value })}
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
                    updateForm({ visibility: event.currentTarget.value as StoryEntityVisibility })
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
                onChange={(event) => updateForm({ summary: event.currentTarget.value })}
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
                <label className={styles.profileField} key={field.key}>
                  <span className={styles.fieldCode}>{field.label}</span>
                  <span className={styles.fieldDescription}>{field.description}</span>
                  <textarea
                    aria-label={field.label}
                    onChange={(event) =>
                      updateAttributes({ [field.key]: event.currentTarget.value })
                    }
                    rows={field.rows ?? 2}
                    value={form.attributes[field.key]}
                  />
                  {renderInlineProposal(field.key)}
                </label>
              ))}
            </div>
          </section>

          <section className={styles.block}>
            <header>
              <h2>Агент персонажа</h2>
              <p>Конфигурация отдельного персонажного агента для сцен.</p>
            </header>
            <label className={styles.checkField}>
              <input
                aria-label="Включить агента персонажа"
                checked={form.agent.enabled}
                onChange={(event) => updateAgent({ enabled: event.currentTarget.checked })}
                type="checkbox"
              />
              <span>Включить агента персонажа</span>
            </label>
            <label className={styles.field}>
              <span>Отображаемое имя агента</span>
              <TextInput
                aria-label="Отображаемое имя агента"
                onChange={(event) => updateAgent({ displayName: event.currentTarget.value })}
                value={form.agent.displayName}
              />
            </label>
            <label className={styles.field}>
              <span>Публичная персона агента</span>
              <textarea
                aria-label="Публичная персона агента"
                onChange={(event) => updateAgent({ publicPersona: event.currentTarget.value })}
                value={form.agent.publicPersona}
              />
            </label>
            <div className={styles.twoColumns}>
              <label className={styles.field}>
                <span>Цели агента</span>
                <textarea
                  aria-label="Цели агента"
                  onChange={(event) => updateAgent({ goalsText: event.currentTarget.value })}
                  value={form.agent.goalsText}
                />
              </label>
              <label className={styles.field}>
                <span>Ограничения агента</span>
                <textarea
                  aria-label="Ограничения агента"
                  onChange={(event) => updateAgent({ boundariesText: event.currentTarget.value })}
                  value={form.agent.boundariesText}
                />
              </label>
            </div>
            <label className={styles.field}>
              <span>Приватные заметки агента</span>
              <textarea
                aria-label="Приватные заметки агента"
                onChange={(event) => updateAgent({ privateNotes: event.currentTarget.value })}
                value={form.agent.privateNotes}
              />
            </label>
          </section>
        </form>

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
                value={entity === null ? 'кандидат карты' : 'кодекс истории'}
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
      </main>
    );
  }
}

function DeleteCharacterDialog({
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

function CharacterInlineProposal({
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

function CharacterProfileProposalPreview({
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
