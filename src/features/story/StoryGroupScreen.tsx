import { useEffect, useMemo, useState, type FormEvent, type JSX } from 'react';
import { ArrowLeft, Bot, Save, SlidersHorizontal, Trash2, UsersRound } from 'lucide-react';
import type { IpcResponse } from '@shared/ipc';
import { Button, IconButton, StatusChip } from '@shared/ui';
import { StoryCharacterAssistantDrawer } from './StoryCharacterAssistantDrawer';
import styles from './StoryCharacterScreen.module.css';
import type { GroupProfilePatchToolCall } from './story-group-assistant-tools';
import { DeleteGroupDialog, StoryGroupScreenContent } from './story-group-screen-ui';
import {
  applyGroupProposalChange,
  createActiveProfileFieldDefinitions,
  createAssistantProfile,
  createGroupAssistantChatKey,
  createGroupAttributes,
  createGroupForm,
  createGroupProfileProposal,
  findGroupEntity,
  getErrorMessage,
  getSourceNodeId,
  sortProfileFields,
  type GroupAttributesDraft,
  type GroupEntity,
  type GroupForm,
  type GroupProfileProposal,
  type GroupProfileProposalChange,
  type ProfileFieldSchema,
} from './story-group-screen-model';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
type LoadStatus = 'error' | 'loaded' | 'loading' | 'not-found' | 'template-required';
type DeleteStatus = 'deleting' | 'error' | 'idle';
type SaveStatus = 'error' | 'idle' | 'saved' | 'saving';

type StoryGroupScreenProps = {
  readonly groupId: string;
  readonly onBackToProject: () => Promise<void> | void;
  readonly onOpenProfileFields?: () => Promise<void> | void;
  readonly projectId: string;
};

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
            attributes: mergeAttributePatch(current.attributes, patch),
          },
    );
    setSaveErrorMessage('');
    setSaveStatus('idle');
  }

  function handleProfileProposal(toolCall: GroupProfilePatchToolCall): boolean {
    if (form === null) {
      return false;
    }

    const proposal = createGroupProfileProposal(toolCall, form, activeProfileFieldDefinitions);

    if (proposal !== null) {
      setProfileProposal(proposal);
      return true;
    }

    return false;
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
    setForm((current) => (current === null ? current : applyGroupProposalChange(current, change)));
    setSaveErrorMessage('');
    setSaveStatus('idle');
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
      <StoryGroupScreenContent
        activeProfileFieldDefinitions={activeProfileFieldDefinitions}
        entity={entity}
        form={form}
        onAllProposalChanges={handleAllProposalChanges}
        onAttributesChange={updateAttributes}
        onFormChange={updateForm}
        onProposalChangeStatus={handleProposalChangeStatus}
        onSubmit={handleSubmit}
        profileProposal={profileProposal}
        screenTitle={screenTitle}
      />
    );
  }
}

function mergeAttributePatch<TAttributes extends Record<string, string>>(
  attributes: TAttributes,
  patch: Partial<TAttributes>,
): TAttributes {
  const next: Record<string, string> = { ...attributes };

  Object.entries(patch).forEach(([key, value]) => {
    if (typeof value === 'string') {
      next[key] = value;
    }
  });

  return next as TAttributes;
}
