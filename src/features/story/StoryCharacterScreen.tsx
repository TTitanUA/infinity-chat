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
import type { IpcResponse, JsonValue } from '@shared/ipc';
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
import {
  StoryCharacterAssistantDrawer,
  type StoryCharacterAssistantProfile,
} from './StoryCharacterAssistantDrawer';
import styles from './StoryCharacterScreen.module.css';
import type { CharacterProfilePatchToolCall } from './story-character-assistant-tools';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
type CharacterEntity = IpcResponse<'storyCodex:listEntities'>[number];
type CharacterAgent = IpcResponse<'storyCharacterAgents:list'>[number];
type ProfileFieldSchema = IpcResponse<'storyCodex:listProfileFields'>[number];
type StoryRelation = IpcResponse<'storyCodex:listRelations'>[number];
type LoadStatus = 'loading' | 'loaded' | 'template-required' | 'not-found' | 'error';
type DeleteStatus = 'deleting' | 'error' | 'idle';
type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

type StoryCharacterScreenProps = {
  readonly characterId: string;
  readonly onBackToProject: () => Promise<void> | void;
  readonly onOpenProfileFields?: () => Promise<void> | void;
  readonly projectId: string;
};

type CharacterProfileStatus = 'candidate' | 'confirmed' | 'draft';
type CharacterProfileFieldKey =
  | 'age'
  | 'appearance'
  | 'clothing'
  | 'extras'
  | 'fears'
  | 'gender'
  | 'goals'
  | 'manners'
  | 'personality'
  | 'relations_summary'
  | 'role';

type CharacterAttributesDraft = Record<CharacterProfileFieldKey, string> & {
  readonly importance: string;
  readonly status: CharacterProfileStatus;
};

type CharacterProfileFieldDefinition = {
  readonly aiEditable?: boolean;
  readonly description: string;
  readonly includeInContext?: boolean;
  readonly key: CharacterProfileFieldKey;
  readonly label: string;
  readonly promptHint?: string;
  readonly rows?: number;
};

type CharacterAgentDraft = {
  readonly boundariesText: string;
  readonly displayName: string;
  readonly enabled: boolean;
  readonly goalsText: string;
  readonly privateNotes: string;
  readonly publicPersona: string;
};

type CharacterForm = {
  readonly attributes: CharacterAttributesDraft;
  readonly agent: CharacterAgentDraft;
  readonly label: string;
  readonly name: string;
  readonly summary: string;
  readonly visibility: StoryEntityVisibility;
};

type CharacterProfileProposal = {
  readonly changes: readonly CharacterProfileProposalChange[];
  readonly summary: string;
};

type CharacterProfileProposalChange = {
  readonly field: CharacterProposalField;
  readonly id: string;
  readonly label: string;
  readonly nextValue: string;
  readonly previousValue: string;
};

type CharacterProposalField =
  | 'importance'
  | 'name'
  | 'status'
  | 'summary'
  | 'visibility'
  | CharacterProfileFieldKey;

type RelationRow = {
  readonly id: string;
  readonly label: string;
  readonly meta: string;
};

const unknownStoryEntityLabel = 'Неизвестная сущность';

const profileStatusOptions = [
  { id: 'draft', label: 'Черновик' },
  { id: 'candidate', label: 'Кандидат' },
  { id: 'confirmed', label: 'Подтверждено' },
] satisfies readonly { readonly id: CharacterProfileStatus; readonly label: string }[];

const characterProfileFieldKeys = [
  'age',
  'appearance',
  'clothing',
  'extras',
  'fears',
  'gender',
  'goals',
  'manners',
  'personality',
  'relations_summary',
  'role',
] satisfies readonly CharacterProfileFieldKey[];

const profileFieldDefinitions = [
  {
    description:
      'SD-friendly visual prompt: рост, фигура, волосы, глаза, кожа, лицо, шрамы, татуировки, осанка. Только видимое; возраст хранится отдельно.',
    key: 'appearance',
    label: 'appearance',
  },
  {
    description:
      'SD-friendly clothing prompt: конкретные предметы одежды, обувь, аксессуары, цвет, материал, износ. Без общих оценок стиля.',
    key: 'clothing',
    label: 'clothing',
  },
  {
    description:
      'Характер и темперамент: устойчивые внутренние черты, без эмоций конкретной сцены.',
    key: 'personality',
    label: 'personality',
  },
  {
    description: 'Манера речи, мимика, жесты, привычки. Что выдает характер со стороны.',
    key: 'manners',
    label: 'manners',
  },
  {
    description: 'Возраст числом или компактной формулировкой: «около», «средние лета» и т. п.',
    key: 'age',
    label: 'age',
  },
  {
    description: 'Пол / гендер.',
    key: 'gender',
    label: 'gender',
  },
  {
    description: 'Роль в сюжете и профессия: кем для истории является.',
    key: 'role',
    label: 'role',
  },
  {
    description: 'Главные цели и желания. Что персонаж хочет добиться.',
    key: 'goals',
    label: 'goals',
  },
  {
    description: 'Страхи и уязвимости. Что персонаж пытается избежать.',
    key: 'fears',
    label: 'fears',
  },
  {
    description:
      'Краткая сводка по ключевым связям: не подмена canon relations, а быстрый снимок «с кем близок, с кем враждует».',
    key: 'relations_summary',
    label: 'relations_summary',
    rows: 3,
  },
  {
    description:
      'Свободная проза для нюансов, которые не помещаются в теги. Использовать сдержанно.',
    key: 'extras',
    label: 'extras',
    rows: 4,
  },
] satisfies readonly CharacterProfileFieldDefinition[];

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

function createCharacterForm(entity: CharacterEntity, agent: CharacterAgent | null): CharacterForm {
  const attributes = normalizeCharacterAttributes(entity.attributes);
  const label = entity.label;
  const name = getCharacterNarrativeName(entity);
  const summary = entity.summary;

  return {
    attributes,
    agent: {
      boundariesText: (agent?.boundaries ?? []).join('\n'),
      displayName: agent?.displayName ?? name,
      enabled: agent?.enabled ?? false,
      goalsText: (agent?.goals ?? []).join('\n'),
      privateNotes: '',
      publicPersona: agent?.publicPersona ?? summary,
    },
    label,
    name,
    summary,
    visibility: entity.visibility,
  };
}

function getCharacterNarrativeName(entity: CharacterEntity): string {
  const attributeName = getRecordString(toRecord(entity.attributes), 'name');

  return attributeName || entity.label;
}

function createActiveProfileFieldDefinitions(
  fields: readonly ProfileFieldSchema[],
): readonly CharacterProfileFieldDefinition[] {
  const definitions = sortProfileFields(fields)
    .filter((field) => field.storagePath === `attributes.${field.key}`)
    .flatMap((field) => {
      const key = toCharacterProfileFieldKey(field.key);

      if (key === null) {
        return [];
      }

      const fallbackDefinition = profileFieldDefinitions.find((item) => item.key === key);

      return [
        {
          aiEditable: field.aiEditable,
          description: field.description || fallbackDefinition?.description || '',
          includeInContext: field.includeInContext,
          key,
          label: key,
          promptHint: field.promptHint,
          ...(fallbackDefinition?.rows === undefined ? {} : { rows: fallbackDefinition.rows }),
        },
      ];
    });

  return definitions.length > 0 ? definitions : profileFieldDefinitions;
}

function createAssistantProfile(
  form: CharacterForm,
  profileId: string,
  refSlug: string,
  profileDefinitions: readonly CharacterProfileFieldDefinition[],
): StoryCharacterAssistantProfile {
  const displayName = `${form.label} (${refSlug})`;

  return {
    description: form.summary,
    displayName,
    id: profileId,
    importance: form.attributes.importance,
    name: form.name,
    fields: profileDefinitions.map((field) => ({
      aiEditable: field.aiEditable !== false,
      description: field.description,
      includeInContext: field.includeInContext !== false,
      key: field.key,
      promptHint: field.promptHint ?? '',
    })),
    profile: Object.fromEntries(
      profileDefinitions
        .filter((field) => field.includeInContext !== false)
        .map((field) => [field.key, form.attributes[field.key]]),
    ),
    refSlug,
    status: form.attributes.status,
    visibility: form.visibility,
  };
}

function createCharacterProfileProposal(
  toolCall: CharacterProfilePatchToolCall,
  form: CharacterForm,
  profileDefinitions: readonly CharacterProfileFieldDefinition[],
): CharacterProfileProposal | null {
  const changes: CharacterProfileProposalChange[] = [];
  const patch = toolCall.patch;
  const activeFieldKeys = profileDefinitions
    .filter((field) => field.aiEditable !== false)
    .map((field) => field.key);

  addProposalChange(changes, {
    field: 'name',
    label: 'Имя',
    nextValue: patch.name,
    previousValue: form.name,
  });
  addProposalChange(changes, {
    field: 'summary',
    label: 'Описание',
    nextValue: patch.description,
    previousValue: form.summary,
  });
  addProposalChange(changes, {
    field: 'visibility',
    label: 'Видимость',
    nextValue: normalizeVisibilityPatch(patch.visibility),
    previousValue: form.visibility,
  });
  addProposalChange(changes, {
    field: 'status',
    label: 'Статус',
    nextValue: normalizeProfileStatusPatch(patch.status),
    previousValue: form.attributes.status,
  });
  addProposalChange(changes, {
    field: 'importance',
    label: 'Важность',
    nextValue: patch.importance ? normalizeImportanceInput(patch.importance) : undefined,
    previousValue: form.attributes.importance,
  });

  const profilePatch = patch.profile ?? {};
  const explicitAge = getPatchProfileValue(profilePatch, 'age');
  const appearancePatch = getPatchProfileValue(profilePatch, 'appearance');
  const extractedAge =
    explicitAge === undefined && activeFieldKeys.includes('age')
      ? extractAgeTokenFromAppearance(appearancePatch)
      : null;

  if (extractedAge !== null) {
    addProposalChange(changes, {
      field: 'age',
      label: 'age',
      nextValue: extractedAge,
      previousValue: form.attributes.age,
    });
  }

  activeFieldKeys.forEach((fieldKey) => {
    const patchValue = getPatchProfileValue(profilePatch, fieldKey);

    if (patchValue === undefined) {
      return;
    }

    addProposalChange(changes, {
      field: fieldKey,
      label: fieldKey,
      nextValue:
        fieldKey === 'appearance'
          ? stripAgeFromAppearance(patchValue, explicitAge ?? extractedAge ?? form.attributes.age)
          : patchValue,
      previousValue: form.attributes[fieldKey],
    });
  });

  if (changes.length === 0) {
    return null;
  }

  return {
    changes,
    summary: toolCall.summary,
  };
}

function addProposalChange(
  changes: CharacterProfileProposalChange[],
  {
    field,
    label,
    nextValue,
    previousValue,
  }: {
    readonly field: CharacterProposalField;
    readonly label: string;
    readonly nextValue: string | undefined;
    readonly previousValue: string;
  },
): void {
  if (nextValue === undefined) {
    return;
  }

  const normalizedNextValue = nextValue.trim();

  if (normalizedNextValue === previousValue.trim()) {
    return;
  }

  changes.push({
    field,
    id: field,
    label,
    nextValue: normalizedNextValue,
    previousValue,
  });
}

function applyCharacterProposalChange(
  form: CharacterForm,
  change: CharacterProfileProposalChange,
): CharacterForm {
  if (change.field === 'name') {
    return { ...form, name: change.nextValue };
  }

  if (change.field === 'summary') {
    return { ...form, summary: change.nextValue };
  }

  if (change.field === 'visibility') {
    const visibility = normalizeVisibilityPatch(change.nextValue);

    return visibility === undefined ? form : { ...form, visibility };
  }

  if (change.field === 'status') {
    const status = normalizeProfileStatusPatch(change.nextValue);

    return status === undefined ? form : { ...form, attributes: { ...form.attributes, status } };
  }

  if (change.field === 'importance') {
    return {
      ...form,
      attributes: {
        ...form.attributes,
        importance: normalizeImportanceInput(change.nextValue),
      },
    };
  }

  if (isCharacterProfileFieldKey(change.field)) {
    return {
      ...form,
      attributes: {
        ...form.attributes,
        [change.field]:
          change.field === 'appearance'
            ? stripAgeFromAppearance(change.nextValue, form.attributes.age)
            : change.nextValue,
      },
    };
  }

  return form;
}

function normalizeCharacterAttributes(attributes: JsonValue | undefined): CharacterAttributesDraft {
  const record = toRecord(attributes);
  const rawAge = getRecordString(record, 'age');
  const rawAppearance =
    getRecordString(record, 'appearance') || getRecordString(record, 'publicDescription');
  const legacyExtras = [
    getRecordString(record, 'notes'),
    getRecordString(record, 'arc'),
    getRecordString(record, 'secrets'),
  ]
    .filter(Boolean)
    .join('\n');

  return {
    age: rawAge || extractAgeTokenFromAppearance(rawAppearance) || '',
    appearance: stripAgeFromAppearance(rawAppearance, rawAge),
    clothing: getRecordString(record, 'clothing'),
    extras: getRecordString(record, 'extras') || legacyExtras,
    fears: getRecordString(record, 'fears') || getRecordString(record, 'conflict'),
    gender: getRecordString(record, 'gender'),
    goals: getRecordString(record, 'goals') || getRecordString(record, 'motivation'),
    importance: normalizeImportanceInput(getRecordString(record, 'importance') || '3'),
    manners: getRecordString(record, 'manners') || getRecordString(record, 'voice'),
    personality: getRecordString(record, 'personality'),
    relations_summary:
      getRecordString(record, 'relations_summary') || getRecordString(record, 'relationshipNotes'),
    role: getRecordString(record, 'role'),
    status: normalizeProfileStatus(
      getRecordString(record, 'profileStatus') || getRecordString(record, 'status'),
    ),
  };
}

function createCharacterAttributes({
  draft,
  existingAttributes,
  name,
  sourceNodeId,
}: {
  readonly draft: CharacterAttributesDraft;
  readonly existingAttributes: JsonValue | undefined;
  readonly name: string;
  readonly sourceNodeId: string;
}): JsonValue {
  return {
    ...toRecord(existingAttributes),
    age: draft.age.trim(),
    appearance: stripAgeFromAppearance(draft.appearance, draft.age).trim(),
    clothing: draft.clothing.trim(),
    extras: draft.extras.trim(),
    fears: draft.fears.trim(),
    gender: draft.gender.trim(),
    goals: draft.goals.trim(),
    importance: normalizeImportanceNumber(draft.importance),
    manners: draft.manners.trim(),
    name: name.trim(),
    personality: draft.personality.trim(),
    profileStatus: draft.status,
    relations_summary: draft.relations_summary.trim(),
    role: draft.role.trim(),
    sourceNodeId,
    storyCharacterProfileVersion: 2,
  };
}

function createAgentConfig(agentDraft: CharacterAgentDraft) {
  return {
    boundaries: textToList(agentDraft.boundariesText),
    displayName: agentDraft.displayName.trim(),
    enabled: agentDraft.enabled,
    goals: textToList(agentDraft.goalsText),
    privateNotes: agentDraft.privateNotes.trim(),
    publicPersona: agentDraft.publicPersona.trim(),
  };
}

function createRelationRows({
  characterId,
  characters,
  relations,
}: {
  readonly characterId: string;
  readonly characters: readonly CharacterEntity[];
  readonly relations: readonly StoryRelation[];
}): readonly RelationRow[] {
  const namesById = new Map(
    characters.map((character) => [character.id, formatStoryEntityRef(character)]),
  );
  return relations
    .filter(
      (relation) =>
        relation.sourceEntityId === characterId || relation.targetEntityId === characterId,
    )
    .map((relation) => ({
      id: relation.id,
      label: relation.relationType,
      meta: `${namesById.get(relation.sourceEntityId) ?? unknownStoryEntityLabel} -> ${
        namesById.get(relation.targetEntityId) ?? unknownStoryEntityLabel
      }`,
    }));
}

function formatStoryEntityRef(entity: CharacterEntity): string {
  return `${entity.label} (${entity.refSlug})`;
}

function findCharacterEntity(
  characters: readonly CharacterEntity[],
  characterId: string,
): CharacterEntity | null {
  return (
    characters.find((character) => character.id === characterId) ??
    characters.find((character) => getSourceNodeId(character.attributes) === characterId) ??
    null
  );
}

function upsertCharacter(
  characters: readonly CharacterEntity[],
  savedEntity: CharacterEntity,
): readonly CharacterEntity[] {
  if (characters.some((character) => character.id === savedEntity.id)) {
    return characters.map((character) =>
      character.id === savedEntity.id ? savedEntity : character,
    );
  }

  return [...characters, savedEntity];
}

function sortProfileFields(fields: readonly ProfileFieldSchema[]): readonly ProfileFieldSchema[] {
  return [...fields].sort((left, right) => left.sortOrder - right.sortOrder);
}

function describeVisibility(visibility: StoryEntityVisibility): string {
  if (visibility === 'private') {
    return 'Приватно';
  }

  if (visibility === 'user-visible') {
    return 'Видно игроку';
  }

  return 'Видно ассистенту';
}

function describeProfileStatus(status: CharacterProfileStatus): string {
  return profileStatusOptions.find((option) => option.id === status)?.label ?? 'Черновик';
}

function createCharacterAssistantChatKey(sourceNodeId: string): string {
  const normalized = sourceNodeId
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 86);

  return `story-character-${normalized || 'entity'}`;
}

function normalizeProfileStatus(
  value: string,
  fallback: CharacterProfileStatus = 'draft',
): CharacterProfileStatus {
  if (value === 'confirmed' || value === 'Подтверждено') {
    return 'confirmed';
  }

  if (value === 'candidate' || value === 'Кандидат') {
    return 'candidate';
  }

  if (value === 'draft' || value === 'Черновик') {
    return 'draft';
  }

  return fallback;
}

function normalizeProfileStatusPatch(
  value: string | undefined,
): CharacterProfileStatus | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (value === 'confirmed' || value === 'Подтверждено') {
    return 'confirmed';
  }

  if (value === 'candidate' || value === 'Кандидат') {
    return 'candidate';
  }

  if (value === 'draft' || value === 'Черновик') {
    return 'draft';
  }

  return undefined;
}

function normalizeVisibilityPatch(value: string | undefined): StoryEntityVisibility | undefined {
  if (value === 'assistant-visible' || value === 'user-visible' || value === 'private') {
    return value;
  }

  return undefined;
}

function normalizeImportanceInput(value: string): string {
  return String(normalizeImportanceNumber(value));
}

function normalizeImportanceNumber(value: string): number {
  const parsed = Number.parseInt(value, 10);

  if (!Number.isFinite(parsed)) {
    return 0;
  }

  return Math.max(0, Math.min(5, parsed));
}

function textToList(value: string): string[] {
  return [
    ...new Set(
      value
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
    ),
  ];
}

function getPatchProfileValue(
  profilePatch: Readonly<Record<string, string>>,
  key: CharacterProfileFieldKey,
): string | undefined {
  return profilePatch[key] ?? profilePatch[key.replace('_', '-')];
}

function isCharacterProfileFieldKey(value: string): value is CharacterProfileFieldKey {
  return characterProfileFieldKeys.some((fieldKey) => fieldKey === value);
}

function toCharacterProfileFieldKey(value: string): CharacterProfileFieldKey | null {
  return isCharacterProfileFieldKey(value) ? value : null;
}

function stripAgeFromAppearance(value: string | undefined, age: string | undefined): string {
  if (value === undefined) {
    return '';
  }

  return value
    .split(';')
    .map((token) => token.trim())
    .filter((token) => token.length > 0 && !isAgeOnlyToken(token, age))
    .join('; ');
}

function extractAgeTokenFromAppearance(value: string | undefined): string | null {
  if (value === undefined) {
    return null;
  }

  return (
    value
      .split(';')
      .map((token) => token.trim())
      .find((token) => isAgeOnlyToken(token, undefined)) ?? null
  );
}

function isAgeOnlyToken(token: string, age: string | undefined): boolean {
  const normalizedToken = normalizeLooseText(token);
  const normalizedAge = normalizeLooseText(age ?? '');

  if (normalizedAge.length > 0 && normalizedToken === normalizedAge) {
    return true;
  }

  return /^(?:около\s+)?\d{1,3}\s*(?:лет|года|год)$/i.test(normalizedToken);
}

function normalizeLooseText(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function getSourceNodeId(attributes: JsonValue | undefined): string | null {
  return getRecordString(toRecord(attributes), 'sourceNodeId') || null;
}

function getRecordString(record: Record<string, JsonValue>, key: string): string {
  const value = record[key];

  if (typeof value === 'string') {
    return value;
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  if (Array.isArray(value)) {
    return value
      .map((item) =>
        typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean'
          ? String(item)
          : '',
      )
      .filter(Boolean)
      .join('; ');
  }

  return '';
}

function toRecord(value: JsonValue | undefined): Record<string, JsonValue> {
  if (!isJsonRecord(value)) {
    return {};
  }

  return { ...value };
}

function isJsonRecord(value: JsonValue | undefined): value is Record<string, JsonValue> {
  return (
    value !== undefined && value !== null && typeof value === 'object' && !Array.isArray(value)
  );
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }

  return 'Не удалось сохранить персонажа.';
}

function getDeleteErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }

  return 'Не удалось удалить персонажа.';
}
