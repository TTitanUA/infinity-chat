import { useEffect, useMemo, useState, type FormEvent, type JSX } from 'react';
import {
  Archive,
  ArrowLeft,
  Bot,
  BookOpen,
  Save,
  SlidersHorizontal,
  UserRound,
  Users,
} from 'lucide-react';
import { selectActiveOverlay, useUiStore } from '@app/state';
import type { IpcResponse } from '@shared/ipc';
import type { StoryAttributeVisibility } from '@shared/story-codex';
import { Button, IconButton, StatusChip } from '@shared/ui';
import { StoryCharacterAssistantDrawer } from './StoryCharacterAssistantDrawer';
import { StoryDraftBeliefExtractionDialog } from './StoryDraftBeliefExtractionDialog';
import styles from './StoryCharacterScreen.module.css';
import type {
  CharacterAgentPatchToolCall,
  CharacterBeliefPatchToolCall,
  CharacterProfilePatchToolCall,
} from './story-character-assistant-tools';
import {
  createCharacterBeliefProposal,
  type CharacterBeliefProposal,
} from './story-character-belief-proposal-model';
import {
  buildStoryCharacterPerspectives,
  type PerspectiveState,
} from './story-character-perspectives-model';
import {
  CharacterBeliefProposalBanner,
  DeleteCharacterDialog,
  StoryCharacterScreenContent,
} from './story-character-screen-ui';
import {
  applyCharacterAgentProposalChange,
  applyCharacterProposalChange,
  createActiveProfileFieldDefinitions,
  createAgentConfig,
  createAssistantProfile,
  createCharacterAgentProposal,
  createCharacterAssistantChatKey,
  createCharacterAttributes,
  createCharacterForm,
  createCharacterProfileProposal,
  createRelationRows,
  findCharacterEntity,
  filterProfileFieldDefinitionsByGender,
  getDeleteErrorMessage,
  getErrorMessage,
  getSourceNodeId,
  sortProfileFields,
  upsertCharacter,
  type CharacterAgent,
  type CharacterAgentDraft,
  type CharacterAgentProposal,
  type CharacterAgentProposalChange,
  type CharacterAttributesDraft,
  type CharacterEntity,
  type CharacterForm,
  type CharacterProfileProposal,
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
  readonly onOpenWiki?: () => Promise<void> | void;
  readonly projectId: string;
};

export function StoryCharacterScreen({
  characterId,
  onBackToProject,
  onOpenProfileFields,
  onOpenWiki,
  projectId,
}: StoryCharacterScreenProps): JSX.Element {
  const activeOverlay = useUiStore(selectActiveOverlay);
  const closeOverlay = useUiStore((state) => state.closeOverlay);
  const openOverlay = useUiStore((state) => state.openOverlay);
  const [agent, setAgent] = useState<CharacterAgent | null>(null);
  const [agentTouched, setAgentTouched] = useState(false);
  // Все сущности проекта (любого типа, включая архивные) — для резолва меток в «Перспективах» и
  // «Связях»: и сентименты, и связи летят к фракциям/локациям, а не только к персонажам.
  const [allEntities, setAllEntities] = useState<readonly CharacterEntity[]>([]);
  const [entity, setEntity] = useState<CharacterEntity | null>(null);
  const [form, setForm] = useState<CharacterForm | null>(null);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteErrorMessage, setDeleteErrorMessage] = useState('');
  const [deleteStatus, setDeleteStatus] = useState<DeleteStatus>('idle');
  const [agentProposal, setAgentProposal] = useState<CharacterAgentProposal | null>(null);
  const [profileProposal, setProfileProposal] = useState<CharacterProfileProposal | null>(null);
  const [beliefProposal, setBeliefProposal] = useState<CharacterBeliefProposal | null>(null);
  const [beliefError, setBeliefError] = useState('');
  const [beliefExtractionOpen, setBeliefExtractionOpen] = useState(false);
  const [profileFields, setProfileFields] = useState<readonly ProfileFieldSchema[]>([]);
  const [perspectiveStates, setPerspectiveStates] = useState<readonly PerspectiveState[]>([]);
  const [project, setProject] = useState<StoryProject | null>(null);
  const [relations, setRelations] = useState<readonly StoryRelation[]>([]);
  const [saveErrorMessage, setSaveErrorMessage] = useState('');
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const sourceNodeId = getSourceNodeId(entity?.attributes) ?? characterId;
  const relationRows = useMemo(
    () =>
      createRelationRows({
        characterId: entity?.id ?? sourceNodeId,
        characters: allEntities,
        relations,
      }),
    [allEntities, entity?.id, relations, sourceNodeId],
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
  const perspectives = useMemo(
    () =>
      buildStoryCharacterPerspectives({
        entityId: entity?.id ?? characterId,
        states: perspectiveStates,
        entities: allEntities,
      }),
    [allEntities, characterId, entity?.id, perspectiveStates],
  );
  const visibleProfileFieldDefinitions = useMemo(
    () =>
      form === null
        ? activeProfileFieldDefinitions
        : filterProfileFieldDefinitionsByGender(
            activeProfileFieldDefinitions,
            form.attributes.gender,
          ),
    [activeProfileFieldDefinitions, form],
  );
  const assistantProfile = useMemo(
    () =>
      form === null
        ? null
        : createAssistantProfile(
            form,
            sourceNodeId,
            entity?.refSlug ?? 'UNRESOLVED_REF',
            visibleProfileFieldDefinitions,
          ),
    [entity?.refSlug, form, sourceNodeId, visibleProfileFieldDefinitions],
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

        const [
          loadedAllEntities,
          loadedRelations,
          loadedAgents,
          loadedProfileFields,
          loadedPerspectives,
        ] = await Promise.all([
          // Все типы + архивные: «Перспективы» и «Связи» резолвят метки фракций/локаций, не только
          // персонажей. Текущий персонаж тоже здесь — отдельный character-only фетч не нужен.
          window.infinity.storyCodex.listEntities({ projectId, includeArchived: true }),
          window.infinity.storyCodex.listRelations({ projectId }),
          window.infinity.storyCharacterAgents.list({ projectId }),
          window.infinity.storyCodex.listProfileFields({ projectId, kindId: 'character' }),
          window.infinity.storyCodex.listEntityPerspectives({ projectId, entityId: characterId }),
        ]);

        if (cancelled) {
          return;
        }

        const loadedEntity = findCharacterEntity(loadedAllEntities, characterId);

        if (!loadedEntity) {
          setProject(loadedProject);
          setAllEntities(loadedAllEntities);
          setRelations(loadedRelations);
          setLoadStatus('not-found');
          return;
        }

        const loadedAgent = loadedEntity
          ? (loadedAgents.find((item) => item.entityId === loadedEntity.id) ?? null)
          : null;

        setAgent(loadedAgent);
        setAgentTouched(false);
        setAllEntities(loadedAllEntities);
        setEntity(loadedEntity);
        setPerspectiveStates(loadedPerspectives);
        setForm(createCharacterForm(loadedEntity, loadedAgent));
        setProfileFields(sortProfileFields(loadedProfileFields));
        setAgentProposal(null);
        setProfileProposal(null);
        setBeliefProposal(null);
        setBeliefError('');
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
    const label = name;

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
              attributeVisibility: form.attributeVisibility,
            })
          : await window.infinity.storyCodex.updateEntity({
              projectId,
              id: entity.id,
              label,
              summary: form.summary.trim(),
              visibility: form.visibility,
              attributes,
              attributeVisibility: form.attributeVisibility,
            });

      setEntity(savedEntity);
      setAllEntities((current) => upsertCharacter(current, savedEntity));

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

  function handleOpenWiki(): void {
    void onOpenWiki?.();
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

  function handleProfileProposal(toolCall: CharacterProfilePatchToolCall): boolean {
    if (form === null) {
      return false;
    }

    const nextProposal = createCharacterProfileProposal(
      toolCall,
      form,
      visibleProfileFieldDefinitions,
    );

    if (nextProposal !== null) {
      setProfileProposal(nextProposal);
      return true;
    }

    return false;
  }

  function handleAgentProposal(toolCall: CharacterAgentPatchToolCall): boolean {
    if (form === null) {
      return false;
    }

    const nextProposal = createCharacterAgentProposal(toolCall, form);

    if (nextProposal !== null) {
      setAgentProposal(nextProposal);
      return true;
    }

    return false;
  }

  function handleBeliefProposal(toolCall: CharacterBeliefPatchToolCall): boolean {
    // Holder — это редактируемая сущность кодекса. Цель резолвим среди всех сущностей проекта
    // (любого типа), кроме самого holder'а.
    if (entity === null) {
      return false;
    }

    const nextProposal = createCharacterBeliefProposal(
      toolCall,
      allEntities
        .filter((candidate) => candidate.id !== entity.id)
        .map((candidate) => ({
          id: candidate.id,
          label: candidate.label,
          refSlug: candidate.refSlug,
          name: candidate.name ?? null,
          attributes: candidate.attributes,
        })),
    );

    if (nextProposal !== null) {
      setBeliefError('');
      setBeliefProposal(nextProposal);
      return true;
    }

    return false;
  }

  async function reloadPerspectives(): Promise<void> {
    try {
      setPerspectiveStates(
        await window.infinity.storyCodex.listEntityPerspectives({ projectId, entityId: characterId }),
      );
    } catch {
      // Перспективы — вспомогательная панель; молча оставляем прежние при сбое перезагрузки.
    }
  }

  async function handleApplyBelief(accepted: boolean): Promise<void> {
    const proposal = beliefProposal;

    if (proposal === null || entity === null) {
      setBeliefProposal(null);
      return;
    }

    if (!accepted) {
      setBeliefProposal(null);
      setBeliefError('');
      return;
    }

    try {
      await window.infinity.storyCodex.authorCharacterBelief({
        projectId,
        holderEntityId: entity.id,
        targetEntityId: proposal.targetEntityId,
        aboutAttribute: proposal.aboutAttribute,
        summary: proposal.belief,
        confidence: proposal.confidence,
      });
      setBeliefProposal(null);
      setBeliefError('');
      await reloadPerspectives();
    } catch {
      setBeliefError('Не удалось сохранить убеждение.');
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

  function handleAgentProposalChangeStatus(changeId: string, accepted: boolean): void {
    setAgentProposal((currentProposal) => {
      if (currentProposal === null) {
        return null;
      }

      const change = currentProposal.changes.find((item) => item.id === changeId);

      if (change !== undefined && accepted) {
        applyAgentProposalChange(change);
      }

      const nextChanges = currentProposal.changes.filter((item) => item.id !== changeId);

      return nextChanges.length > 0 ? { ...currentProposal, changes: nextChanges } : null;
    });
  }

  function handleAllAgentProposalChanges(accepted: boolean): void {
    setAgentProposal((currentProposal) => {
      if (currentProposal === null) {
        return null;
      }

      if (accepted) {
        currentProposal.changes.forEach((change) => applyAgentProposalChange(change));
      }

      return null;
    });
  }

  function applyAgentProposalChange(change: CharacterAgentProposalChange): void {
    setForm((currentForm) =>
      currentForm === null ? currentForm : applyCharacterAgentProposalChange(currentForm, change),
    );
    setAgentTouched(true);
    setSaveErrorMessage('');
    setSaveStatus('idle');
  }

  function updateForm(patch: Partial<CharacterForm>): void {
    setForm((current) => (current === null ? current : { ...current, ...patch }));
    setSaveErrorMessage('');
    setSaveStatus('idle');
  }

  function updateAttributes(patch: Partial<CharacterAttributesDraft>): void {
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

  function updateFieldVisibility(fieldKey: string, visibility: StoryAttributeVisibility): void {
    setForm((current) =>
      current === null
        ? current
        : {
            ...current,
            attributeVisibility: { ...current.attributeVisibility, [fieldKey]: visibility },
          },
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
          {onOpenWiki ? (
            <IconButton
              disabled={loadStatus !== 'loaded' || entity === null}
              label="Вики"
              onClick={handleOpenWiki}
            >
              <BookOpen size={17} aria-hidden="true" />
            </IconButton>
          ) : null}
          <IconButton
            disabled={loadStatus !== 'loaded' || entity === null}
            label="Извлечь убеждения из черновика"
            onClick={() => setBeliefExtractionOpen(true)}
          >
            <Users size={17} aria-hidden="true" />
          </IconButton>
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
            label="Вывести персонажа из игры"
            onClick={handleDeleteRequest}
          >
            <Archive size={17} aria-hidden="true" />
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

      {beliefProposal !== null ? (
        <CharacterBeliefProposalBanner
          errorMessage={beliefError}
          onResolve={(accepted) => void handleApplyBelief(accepted)}
          proposal={beliefProposal}
        />
      ) : null}

      {renderContent()}

      {assistantOpen && loadStatus === 'loaded' && project !== null && assistantProfile !== null ? (
        <StoryCharacterAssistantDrawer
          characterId={sourceNodeId}
          chatKey={assistantChatKey}
          onClose={closeOverlay}
          onAgentProposal={(toolCall) => handleAgentProposal(toolCall)}
          onBeliefProposal={(toolCall) =>
            handleBeliefProposal(toolCall as CharacterBeliefPatchToolCall)
          }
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
      {beliefExtractionOpen && entity !== null && project !== null ? (
        <StoryDraftBeliefExtractionDialog
          holderEntityId={entity.id}
          holderLabel={title}
          onClose={() => setBeliefExtractionOpen(false)}
          onPersisted={() => void reloadPerspectives()}
          projectId={projectId}
          projectTitle={project.title}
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
      <StoryCharacterScreenContent
        activeProfileFieldDefinitions={visibleProfileFieldDefinitions}
        agentProposal={agentProposal}
        form={form}
        isCodexEntity={entity !== null}
        onAgentChange={updateAgent}
        onAgentProposalChangeStatus={handleAgentProposalChangeStatus}
        onAllAgentProposalChanges={handleAllAgentProposalChanges}
        onAllProposalChanges={handleAllProposalChanges}
        onAttributesChange={updateAttributes}
        onFieldVisibilityChange={updateFieldVisibility}
        onFormChange={updateForm}
        onProposalChangeStatus={handleProposalChangeStatus}
        onSubmit={handleSubmit}
        perspectives={perspectives}
        profileProposal={profileProposal}
        relationRows={relationRows}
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
