import { useEffect, useMemo, useState, type FormEvent, type JSX } from 'react';
import {
  ArrowLeft,
  Bot,
  Check,
  Eye,
  Save,
  SlidersHorizontal,
  Trash2,
  UsersRound,
  X,
} from 'lucide-react';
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
import type { GroupProfilePatchToolCall } from './story-group-assistant-tools';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
type GroupEntity = IpcResponse<'storyCodex:listEntities'>[number];
type ProfileFieldSchema = IpcResponse<'storyCodex:listProfileFields'>[number];
type LoadStatus = 'error' | 'loaded' | 'loading' | 'not-found' | 'template-required';
type DeleteStatus = 'deleting' | 'error' | 'idle';
type SaveStatus = 'error' | 'idle' | 'saved' | 'saving';

type StoryGroupScreenProps = {
  readonly groupId: string;
  readonly onBackToProject: () => Promise<void> | void;
  readonly onOpenProfileFields?: () => Promise<void> | void;
  readonly projectId: string;
};

type GroupProfileStatus = 'candidate' | 'confirmed' | 'draft';
type GroupProfileFieldKey =
  | 'conflicts'
  | 'dynamics'
  | 'extras'
  | 'members_summary'
  | 'relations_summary'
  | 'role'
  | 'rules'
  | 'type';

type GroupAttributesDraft = Record<GroupProfileFieldKey, string> & {
  readonly status: GroupProfileStatus;
};

type GroupProfileFieldDefinition = {
  readonly aiEditable?: boolean;
  readonly description: string;
  readonly includeInContext?: boolean;
  readonly key: GroupProfileFieldKey;
  readonly label: string;
  readonly promptHint?: string;
  readonly rows?: number;
};

type GroupForm = {
  readonly attributes: GroupAttributesDraft;
  readonly label: string;
  readonly name: string;
  readonly summary: string;
  readonly visibility: StoryEntityVisibility;
};

type GroupProfileProposal = {
  readonly changes: readonly GroupProfileProposalChange[];
  readonly summary: string;
};

type GroupProfileProposalChange = {
  readonly field: GroupProposalField;
  readonly id: string;
  readonly label: string;
  readonly nextValue: string;
  readonly previousValue: string;
};

type GroupProposalField = 'name' | 'status' | 'summary' | 'visibility' | GroupProfileFieldKey;

const profileStatusOptions = [
  { id: 'draft', label: 'Черновик' },
  { id: 'candidate', label: 'Кандидат' },
  { id: 'confirmed', label: 'Подтверждено' },
] satisfies readonly { readonly id: GroupProfileStatus; readonly label: string }[];

const groupProfileFieldKeys = [
  'type',
  'members_summary',
  'role',
  'dynamics',
  'rules',
  'conflicts',
  'relations_summary',
  'extras',
] satisfies readonly GroupProfileFieldKey[];

const profileFieldDefinitions = [
  {
    description: 'Тип группы: семья, друзья, жители деревни, клуб, институция, сообщество.',
    key: 'type',
    label: 'type',
  },
  {
    description: 'Кто входит в группу: имена, роли участников, примерный состав.',
    key: 'members_summary',
    label: 'members_summary',
    rows: 3,
  },
  {
    description: 'Зачем группа важна в истории: давление, опора, конфликт, источник событий.',
    key: 'role',
    label: 'role',
  },
  {
    description: 'Внутренняя динамика: настроение, иерархия, союзы, привычные роли, давление.',
    key: 'dynamics',
    label: 'dynamics',
    rows: 3,
  },
  {
    description: 'Явные и негласные правила группы, традиции, запреты и ожидания.',
    key: 'rules',
    label: 'rules',
  },
  {
    description: 'Напряжения и нерешенные проблемы внутри группы или вокруг нее.',
    key: 'conflicts',
    label: 'conflicts',
    rows: 3,
  },
  {
    description: 'Краткая сводка связей с персонажами, локациями, сценами и другими группами.',
    key: 'relations_summary',
    label: 'relations_summary',
    rows: 3,
  },
  {
    description: 'Свободные заметки для нюансов, которые не помещаются в компактные поля.',
    key: 'extras',
    label: 'extras',
    rows: 4,
  },
] satisfies readonly GroupProfileFieldDefinition[];

export function StoryGroupScreen({
  groupId,
  onBackToProject,
  onOpenProfileFields,
  projectId,
}: StoryGroupScreenProps): JSX.Element {
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [entity, setEntity] = useState<GroupEntity | null>(null);
  const [form, setForm] = useState<GroupForm | null>(null);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteErrorMessage, setDeleteErrorMessage] = useState('');
  const [deleteStatus, setDeleteStatus] = useState<DeleteStatus>('idle');
  const [profileFields, setProfileFields] = useState<readonly ProfileFieldSchema[]>([]);
  const [profileProposal, setProfileProposal] = useState<GroupProfileProposal | null>(null);
  const [project, setProject] = useState<StoryProject | null>(null);
  const [saveErrorMessage, setSaveErrorMessage] = useState('');
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const sourceNodeId = getSourceNodeId(entity?.attributes) ?? groupId;
  const title = form?.name.trim() || form?.label.trim() || 'Группа';
  const screenTitle = 'Редактор группы';
  const assistantChatKey = useMemo(() => createGroupAssistantChatKey(sourceNodeId), [sourceNodeId]);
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

    async function loadGroupScreen(): Promise<void> {
      setLoadStatus('loading');
      setSaveErrorMessage('');
      setSaveStatus('idle');

      try {
        const [loadedProject, loadedGroups, loadedProfileFields] = await Promise.all([
          window.infinity.projects.get({ id: projectId }),
          window.infinity.storyCodex.listEntities({ projectId, kindId: 'faction' }),
          window.infinity.storyCodex.listProfileFields({ projectId, kindId: 'faction' }),
        ]);

        if (cancelled) {
          return;
        }

        if (!loadedProject || loadedProject.type !== 'interactive-story') {
          setLoadStatus('error');
          return;
        }

        if (loadedProject.storySetup?.templateId === null) {
          setProject(loadedProject);
          setLoadStatus('template-required');
          return;
        }

        const loadedEntity = findGroupEntity(loadedGroups, groupId);

        if (!loadedEntity) {
          setProject(loadedProject);
          setLoadStatus('not-found');
          return;
        }

        setEntity(loadedEntity);
        setForm(createGroupForm(loadedEntity));
        setProfileFields(sortProfileFields(loadedProfileFields));
        setProfileProposal(null);
        setProject(loadedProject);
        setLoadStatus('loaded');
      } catch {
        if (!cancelled) {
          setLoadStatus('error');
        }
      }
    }

    void loadGroupScreen();

    return () => {
      cancelled = true;
    };
  }, [groupId, projectId]);

  async function handleSaveGroup(): Promise<void> {
    if (form === null || loadStatus !== 'loaded' || saveStatus === 'saving') {
      return;
    }

    const name = form.name.trim();
    const label = form.label.trim() || name;

    if (name.length === 0) {
      setSaveErrorMessage('Название группы обязательно.');
      setSaveStatus('error');
      return;
    }

    setSaveErrorMessage('');
    setSaveStatus('saving');

    try {
      const attributes = createGroupAttributes({
        draft: form.attributes,
        existingAttributes: entity?.attributes,
        name,
        sourceNodeId,
      });
      const savedEntity =
        entity === null
          ? await window.infinity.storyCodex.createEntity({
              projectId,
              kindId: 'faction',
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
      setSaveStatus('saved');
    } catch (error) {
      setSaveErrorMessage(getErrorMessage(error));
      setSaveStatus('error');
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void handleSaveGroup();
  }

  function handleBack(): void {
    setAssistantOpen(false);
    void onBackToProject();
  }

  function handleAssistantToggle(): void {
    setAssistantOpen((current) => !current);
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
      await window.infinity.storyCodex.archiveEntity({ projectId, id: entity.id });

      setAssistantOpen(false);
      setDeleteConfirmOpen(false);
      setDeleteStatus('idle');
      void onBackToProject();
    } catch (error) {
      setDeleteErrorMessage(getErrorMessage(error));
      setDeleteStatus('error');
    }
  }

  function updateForm(patch: Partial<GroupForm>): void {
    setForm((current) => (current === null ? current : { ...current, ...patch }));
    setSaveErrorMessage('');
    setSaveStatus('idle');
  }

  function updateAttributes(patch: Partial<GroupAttributesDraft>): void {
    setForm((current) =>
      current === null
        ? current
        : {
            ...current,
            attributes: {
              ...current.attributes,
              ...patch,
            },
          },
    );
    setSaveErrorMessage('');
    setSaveStatus('idle');
  }

  function handleProfileProposal(toolCall: GroupProfilePatchToolCall): void {
    if (form === null) {
      return;
    }

    const proposal = createGroupProfileProposal(toolCall, form, activeProfileFieldDefinitions);

    if (proposal !== null) {
      setProfileProposal(proposal);
    }
  }

  function handleProposalChangeStatus(changeId: string, accepted: boolean): void {
    if (profileProposal === null) {
      return;
    }

    const change = profileProposal.changes.find((item) => item.id === changeId);

    if (!change) {
      return;
    }

    if (accepted) {
      applyProposalChange(change);
    }

    setProfileProposal((current) =>
      current === null
        ? null
        : {
            ...current,
            changes: current.changes.filter((item) => item.id !== changeId),
          },
    );
  }

  function handleAllProposalChanges(accepted: boolean): void {
    if (profileProposal === null) {
      return;
    }

    if (accepted) {
      profileProposal.changes.forEach((change) => applyProposalChange(change));
    }

    setProfileProposal(null);
  }

  function applyProposalChange(change: GroupProfileProposalChange): void {
    if (change.field === 'name') {
      updateForm({ label: change.nextValue, name: change.nextValue });
      return;
    }

    if (change.field === 'summary') {
      updateForm({ summary: change.nextValue });
      return;
    }

    if (change.field === 'visibility') {
      const visibility = normalizeVisibilityPatch(change.nextValue);

      if (visibility !== undefined) {
        updateForm({ visibility });
      }
      return;
    }

    if (change.field === 'status') {
      const status = normalizeProfileStatusPatch(change.nextValue);

      if (status !== undefined) {
        updateAttributes({ status });
      }
      return;
    }

    updateAttributes({ [change.field]: change.nextValue });
  }

  return (
    <section aria-labelledby="story-group-title" className={styles.screen}>
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.kicker}>
            <UsersRound size={16} aria-hidden="true" />
            Story group
          </span>
          <h1 id="story-group-title">{title}</h1>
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
            label="Удалить группу"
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
            onClick={() => void handleSaveGroup()}
            variant="primary"
          >
            <Save size={16} aria-hidden="true" />
            Сохранить группу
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
          assistantKind="group"
          characterId={sourceNodeId}
          chatKey={assistantChatKey}
          onClose={() => setAssistantOpen(false)}
          onProfileProposal={(toolCall) =>
            handleProfileProposal(toolCall as GroupProfilePatchToolCall)
          }
          profile={assistantProfile}
          project={project}
          projectId={projectId}
        />
      ) : null}
      {deleteConfirmOpen ? (
        <DeleteGroupDialog
          errorMessage={deleteErrorMessage}
          groupTitle={title}
          isDeleting={deleteStatus === 'deleting'}
          onCancel={handleDeleteCancel}
          onConfirm={() => void handleDeleteConfirm()}
        />
      ) : null}
    </section>
  );

  function renderContent(): JSX.Element {
    if (loadStatus === 'loading') {
      return <p className={styles.message}>Загружаем группу...</p>;
    }

    if (loadStatus === 'template-required') {
      return <p className={styles.message}>Сначала выберите шаблон истории.</p>;
    }

    if (loadStatus === 'not-found') {
      return <p className={styles.message}>Группа не найдена.</p>;
    }

    if (loadStatus === 'error' || form === null) {
      return <p className={styles.message}>Не удалось открыть экран группы.</p>;
    }

    return (
      <main className={styles.layout}>
        <form className={styles.form} onSubmit={handleSubmit}>
          {profileProposal !== null ? (
            <GroupProfileProposalPreview
              onAllChangesStatus={handleAllProposalChanges}
              onChangeStatus={handleProposalChangeStatus}
              proposal={profileProposal}
            />
          ) : null}

          <section className={styles.block}>
            <header>
              <h2>Карточка</h2>
              <p>Минимальная шапка группы: UI-метка, название, статус и описание.</p>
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
                <span>Название</span>
                <TextInput
                  aria-label="Название"
                  onChange={(event) => updateForm({ name: event.currentTarget.value })}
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
                    updateAttributes({
                      status: event.currentTarget.value as GroupProfileStatus,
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
                    updateForm({ visibility: event.currentTarget.value as StoryEntityVisibility })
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
                onChange={(event) => updateForm({ summary: event.currentTarget.value })}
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
                Поля группы. Компактные поля пишутся tag-list через «; », чтобы лучше работать в
                промптах и быстрых сводках.
              </p>
            </header>
            {activeProfileFieldDefinitions.map((field) => (
              <label className={styles.field} key={field.key}>
                <span>{field.label}</span>
                <small>{field.description}</small>
                <textarea
                  aria-label={field.key}
                  onChange={(event) => updateAttributes({ [field.key]: event.currentTarget.value })}
                  rows={field.rows ?? 2}
                  value={form.attributes[field.key]}
                />
                {renderInlineProposal(field.key)}
              </label>
            ))}
          </section>
        </form>

        <aside aria-label="Сводка группы" className={styles.sidebar}>
          <section className={styles.sideBlock}>
            <span className={styles.kicker}>
              <Eye size={15} aria-hidden="true" />
              Snapshot
            </span>
            <h2>{screenTitle}</h2>
            <dl className={styles.summaryList}>
              <SummaryRow label="Статус" value={describeProfileStatus(form.attributes.status)} />
              <SummaryRow label="Тип" value={form.attributes.type || 'не задано'} />
              <SummaryRow label="Роль" value={form.attributes.role || 'не задано'} />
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
              AI
            </span>
            <h2>Ассистент группы</h2>
            <p>{form.summary || 'Описание группы пока не задано.'}</p>
          </section>

          <section className={styles.sideBlock}>
            <h2>Связи</h2>
            <p>{form.attributes.relations_summary || 'Связи пока не заданы.'}</p>
          </section>
        </aside>
      </main>
    );
  }

  function renderInlineProposal(field: GroupProposalField): JSX.Element | null {
    const change = profileProposal?.changes.find((item) => item.field === field);

    if (!change) {
      return null;
    }

    return (
      <span className={styles.inlineProposal}>
        <span>{change.nextValue}</span>
        <button
          aria-label={`Принять поле ${field}`}
          onClick={() => handleProposalChangeStatus(change.id, true)}
          type="button"
        >
          <Check size={14} aria-hidden="true" />
        </button>
        <button
          aria-label={`Отклонить поле ${field}`}
          onClick={() => handleProposalChangeStatus(change.id, false)}
          type="button"
        >
          <X size={14} aria-hidden="true" />
        </button>
      </span>
    );
  }
}

function DeleteGroupDialog({
  errorMessage,
  groupTitle,
  isDeleting,
  onCancel,
  onConfirm,
}: {
  readonly errorMessage: string;
  readonly groupTitle: string;
  readonly isDeleting: boolean;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}): JSX.Element {
  return (
    <ModalBackdrop>
      <ModalDialog labelledBy="delete-group-title">
        <ModalHeader
          closeLabel="Закрыть"
          onClose={onCancel}
          title="Удалить группу?"
          titleId="delete-group-title"
        />
        <ModalBody>
          <p>
            Группа <strong>{groupTitle}</strong> будет архивирована и исчезнет из активной карты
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

function SummaryRow({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <div className={styles.summaryRow}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function GroupProfileProposalPreview({
  onAllChangesStatus,
  onChangeStatus,
  proposal,
}: {
  readonly onAllChangesStatus: (accepted: boolean) => void;
  readonly onChangeStatus: (changeId: string, accepted: boolean) => void;
  readonly proposal: GroupProfileProposal;
}): JSX.Element {
  if (proposal.changes.length === 0) {
    return (
      <section
        aria-label="Предложенные правки профиля группы"
        className={styles.proposal}
        role="region"
      >
        <p>Все предложенные правки разобраны.</p>
      </section>
    );
  }

  return (
    <section
      aria-label="Предложенные правки профиля группы"
      className={styles.proposal}
      role="region"
    >
      <header>
        <div>
          <span className={styles.kicker}>AI правка</span>
          <h2>{proposal.summary}</h2>
        </div>
        <div className={styles.proposalActions}>
          <Button onClick={() => onAllChangesStatus(false)} type="button" variant="ghost">
            Отклонить
          </Button>
          <Button onClick={() => onAllChangesStatus(true)} type="button" variant="primary">
            <Check size={16} aria-hidden="true" />
            Принять
          </Button>
        </div>
      </header>
      <ol className={styles.proposalList}>
        {proposal.changes.map((change) => (
          <li key={change.id}>
            <div>
              <strong>{change.label}</strong>
              <p>
                <span>- {change.previousValue || 'пусто'}</span>
                <span>+ {change.nextValue}</span>
              </p>
            </div>
            <div className={styles.proposalFieldActions}>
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

function createGroupForm(entity: GroupEntity): GroupForm {
  const attributes = normalizeGroupAttributes(entity.attributes);
  const label = entity.label;
  const name = getGroupNarrativeName(entity);
  const summary = entity.summary;

  return {
    attributes,
    label,
    name,
    summary,
    visibility: entity.visibility,
  };
}

function getGroupNarrativeName(entity: GroupEntity): string {
  const attributeName = getRecordString(toRecord(entity.attributes), 'name');

  return attributeName || entity.label;
}

function createActiveProfileFieldDefinitions(
  fields: readonly ProfileFieldSchema[],
): readonly GroupProfileFieldDefinition[] {
  const definitions = sortProfileFields(fields)
    .filter((field) => field.storagePath === `attributes.${field.key}`)
    .flatMap((field) => {
      const key = toGroupProfileFieldKey(field.key);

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
  form: GroupForm,
  profileId: string,
  refSlug: string,
  profileDefinitions: readonly GroupProfileFieldDefinition[],
): StoryCharacterAssistantProfile {
  const displayName = `${form.label} (${refSlug})`;

  return {
    description: form.summary,
    displayName,
    fields: profileDefinitions.map((field) => ({
      aiEditable: field.aiEditable !== false,
      description: field.description,
      includeInContext: field.includeInContext !== false,
      key: field.key,
      promptHint: field.promptHint ?? '',
    })),
    id: profileId,
    importance: '',
    name: form.name,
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

function createGroupProfileProposal(
  toolCall: GroupProfilePatchToolCall,
  form: GroupForm,
  profileDefinitions: readonly GroupProfileFieldDefinition[],
): GroupProfileProposal | null {
  const changes: GroupProfileProposalChange[] = [];
  const patch = toolCall.patch;
  const activeFieldKeys = profileDefinitions
    .filter((field) => field.aiEditable !== false)
    .map((field) => field.key);

  addProposalChange(changes, {
    field: 'name',
    label: 'Название',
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

  if (patch.profile !== undefined) {
    activeFieldKeys.forEach((fieldKey) => {
      addProposalChange(changes, {
        field: fieldKey,
        label: fieldKey,
        nextValue: getPatchProfileValue(patch.profile ?? {}, fieldKey),
        previousValue: form.attributes[fieldKey],
      });
    });
  }

  if (changes.length === 0) {
    return null;
  }

  return {
    changes,
    summary: toolCall.summary,
  };
}

function addProposalChange(
  changes: GroupProfileProposalChange[],
  {
    field,
    label,
    nextValue,
    previousValue,
  }: {
    readonly field: GroupProposalField;
    readonly label: string;
    readonly nextValue: string | undefined;
    readonly previousValue: string;
  },
): void {
  const normalizedNext = (nextValue ?? '').trim();

  if (normalizedNext.length === 0 || normalizedNext === previousValue.trim()) {
    return;
  }

  changes.push({
    field,
    id: `${field}-${changes.length}`,
    label,
    nextValue: normalizedNext,
    previousValue,
  });
}

function createGroupAttributes({
  draft,
  existingAttributes,
  name,
  sourceNodeId,
}: {
  readonly draft: GroupAttributesDraft;
  readonly existingAttributes: JsonValue | undefined;
  readonly name: string;
  readonly sourceNodeId: string;
}): Record<string, JsonValue> {
  const existing = toRecord(existingAttributes);
  const attributes: Record<string, JsonValue> = {
    ...existing,
    name,
    profileStatus: draft.status,
    sourceNodeId,
    storyGroupProfileVersion: 1,
  };

  groupProfileFieldKeys.forEach((key) => {
    const value = draft[key].trim();

    if (value.length > 0) {
      attributes[key] = value;
    } else {
      delete attributes[key];
    }
  });

  return attributes;
}

function normalizeGroupAttributes(value: JsonValue): GroupAttributesDraft {
  const record = toRecord(value);

  return {
    conflicts: getRecordString(record, 'conflicts'),
    dynamics: getRecordString(record, 'dynamics'),
    extras: getRecordString(record, 'extras'),
    members_summary: getRecordString(record, 'members_summary'),
    relations_summary: getRecordString(record, 'relations_summary'),
    role: getRecordString(record, 'role'),
    rules: getRecordString(record, 'rules'),
    status: normalizeProfileStatus(getRecordString(record, 'profileStatus')),
    type: getRecordString(record, 'type'),
  };
}

function findGroupEntity(groups: readonly GroupEntity[], groupId: string): GroupEntity | null {
  return (
    groups.find((group) => group.id === groupId) ??
    groups.find((group) => getSourceNodeId(group.attributes) === groupId) ??
    null
  );
}

function sortProfileFields(fields: readonly ProfileFieldSchema[]): readonly ProfileFieldSchema[] {
  return [...fields]
    .filter((field) => field.isEnabled)
    .sort(
      (left, right) => left.sortOrder - right.sortOrder || left.label.localeCompare(right.label),
    );
}

function createGroupAssistantChatKey(groupId: string): string {
  const normalized = groupId
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');

  return `story-group-${normalized || 'entity'}`;
}

function describeProfileStatus(status: GroupProfileStatus): string {
  return profileStatusOptions.find((option) => option.id === status)?.label ?? status;
}

function describeVisibility(visibility: StoryEntityVisibility): string {
  switch (visibility) {
    case 'assistant-visible':
      return 'Видно AI';
    case 'private':
      return 'Приватно';
    case 'user-visible':
      return 'Видно пользователю';
  }
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Неизвестная ошибка.';
}

function normalizeProfileStatus(value: string): GroupProfileStatus {
  if (value === 'confirmed') {
    return 'confirmed';
  }

  if (value === 'draft') {
    return 'draft';
  }

  return 'candidate';
}

function normalizeProfileStatusPatch(value: string | undefined): GroupProfileStatus | undefined {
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

function getPatchProfileValue(
  profilePatch: Readonly<Record<string, string>>,
  key: GroupProfileFieldKey,
): string | undefined {
  return profilePatch[key] ?? profilePatch[key.replace('_', '-')];
}

function isGroupProfileFieldKey(value: string): value is GroupProfileFieldKey {
  return groupProfileFieldKeys.some((fieldKey) => fieldKey === value);
}

function toGroupProfileFieldKey(value: string): GroupProfileFieldKey | null {
  return isGroupProfileFieldKey(value) ? value : null;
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
