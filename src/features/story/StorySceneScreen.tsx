import { useEffect, useMemo, useState, type JSX } from 'react';
import { ArrowLeft, Bot, Play, Save, ScrollText, Trash2 } from 'lucide-react';
import { selectActiveOverlay, useUiStore } from '@app/state';
import {
  buildStoryScenePreparationPayload,
  emptyStoryScenePreparationDraft,
  validateStoryScenePreparationDraft,
  type StoryScenePreparationValidationErrors,
} from '@features/projects/story-scene-preparation-model';
import { Button, IconButton, StatusChip } from '@shared/ui';
import { StorySceneAssistantDrawer } from './StorySceneAssistantDrawer';
import styles from './StoryCharacterScreen.module.css';
import type { SceneProfilePatchToolCall } from './story-scene-assistant-tools';
import {
  createAssistantProfile,
  createSceneAssistantChatKey,
  createSceneForm,
  getErrorMessage,
  getStoryScenePhase,
  isStorySceneSession,
  playerCharacterRoleInstructions,
  roleModeOptions,
  updateSceneReferenceText,
  type CharacterAgent,
  type CharacterEntity,
  type LocationEntity,
  type SceneRoleMode,
  type StoryProject,
  type StorySceneSession,
} from './story-scene-screen-model';
import {
  StorySceneScreenContent,
  type StorySceneScreenLoadStatus,
} from './story-scene-screen-content';
import { DeleteSceneDialog } from './story-scene-screen-ui';
import {
  applySceneProposalChange,
  createSceneProfileProposal,
  type SceneProfileProposal,
  type StorySceneForm,
} from './story-scene-proposals';

type DeleteStatus = 'deleting' | 'error' | 'idle';
type SaveStatus = 'error' | 'idle' | 'saved' | 'saving';

type StorySceneScreenProps = {
  readonly onBackToProject: () => Promise<void> | void;
  readonly onOpenScene?: ((sceneId: string) => Promise<void> | void) | undefined;
  readonly projectId: string;
  readonly sceneId: string;
};

export function StorySceneScreen({
  onBackToProject,
  onOpenScene,
  projectId,
  sceneId,
}: StorySceneScreenProps): JSX.Element {
  const activeOverlay = useUiStore(selectActiveOverlay);
  const closeOverlay = useUiStore((state) => state.closeOverlay);
  const openOverlay = useUiStore((state) => state.openOverlay);
  const [agents, setAgents] = useState<readonly CharacterAgent[]>([]);
  const [characters, setCharacters] = useState<readonly CharacterEntity[]>([]);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteErrorMessage, setDeleteErrorMessage] = useState('');
  const [deleteStatus, setDeleteStatus] = useState<DeleteStatus>('idle');
  const [form, setForm] = useState<StorySceneForm | null>(null);
  const [locations, setLocations] = useState<readonly LocationEntity[]>([]);
  const [loadStatus, setLoadStatus] = useState<StorySceneScreenLoadStatus>('loading');
  const [project, setProject] = useState<StoryProject | null>(null);
  const [proposal, setProposal] = useState<SceneProfileProposal | null>(null);
  const [saveErrorMessage, setSaveErrorMessage] = useState('');
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [session, setSession] = useState<StorySceneSession | null>(null);
  const [validationErrors, setValidationErrors] = useState<StoryScenePreparationValidationErrors>(
    {},
  );
  const assistantOpen = activeOverlay === 'storySceneAssistant';
  const scenePhase = getStoryScenePhase(session);
  const isEditable = scenePhase === 'draft';
  const title = form?.title.trim() || session?.title || 'Сцена';
  const assistantProfile = useMemo(
    () =>
      form === null || project === null
        ? null
        : createAssistantProfile({
            characters,
            form,
            locations,
            project,
            sceneId,
          }),
    [characters, form, locations, project, sceneId],
  );
  const assistantChatKey = useMemo(() => createSceneAssistantChatKey(sceneId), [sceneId]);

  useEffect(() => {
    let cancelled = false;

    async function loadSceneScreen(): Promise<void> {
      setLoadStatus('loading');
      setSaveErrorMessage('');
      setSaveStatus('idle');
      setValidationErrors({});

      try {
        const [loadedProject, loadedSession] = await Promise.all([
          window.infinity.projects.get({ id: projectId }),
          window.infinity.sessions.get({ id: sceneId }),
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

        if (!loadedSession || !isStorySceneSession(loadedSession)) {
          setProject(loadedProject);
          setLoadStatus('not-found');
          return;
        }

        const [loadedCharacters, loadedLocations, loadedAgents] = await Promise.all([
          window.infinity.storyCodex.listEntities({ projectId, kindId: 'character' }),
          window.infinity.storyCodex.listEntities({ projectId, kindId: 'location' }),
          window.infinity.storyCharacterAgents.list({ projectId }),
        ]);

        if (cancelled) {
          return;
        }

        setAgents(loadedAgents);
        setCharacters(loadedCharacters);
        setLocations(loadedLocations);
        setProject(loadedProject);
        setProposal(null);
        setSession(loadedSession);
        setForm(createSceneForm(loadedSession, loadedCharacters));
        setLoadStatus('loaded');
      } catch {
        if (!cancelled) {
          setLoadStatus('error');
        }
      }
    }

    void loadSceneScreen();

    return () => {
      cancelled = true;
    };
  }, [projectId, sceneId]);

  useEffect(() => {
    return () => {
      if (useUiStore.getState().activeOverlay === 'storySceneAssistant') {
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

    openOverlay('storySceneAssistant');
  }

  function handleDeleteRequest(): void {
    if (loadStatus !== 'loaded' || session === null) {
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
    if (session === null || deleteStatus === 'deleting') {
      return;
    }

    setDeleteErrorMessage('');
    setDeleteStatus('deleting');

    try {
      await window.infinity.sessions.delete({ id: sceneId });

      if (assistantOpen) {
        closeOverlay();
      }

      setDeleteConfirmOpen(false);
      setDeleteStatus('idle');
      await onBackToProject();
    } catch (error) {
      setDeleteErrorMessage(getErrorMessage(error, 'Не удалось удалить сцену.'));
      setDeleteStatus('error');
    }
  }

  function updateForm(patch: Partial<StorySceneForm>): void {
    setForm((current) => (current === null ? current : { ...current, ...patch }));
    setSaveErrorMessage('');
    setSaveStatus('idle');
  }

  function updateRoleMode(playerRoleMode: SceneRoleMode): void {
    const option =
      roleModeOptions.find((item) => item.id === playerRoleMode) ?? roleModeOptions[0]!;

    updateForm({
      playerRoleMode,
      ...(playerRoleMode === 'character'
        ? {}
        : {
            playerRoleEntityId: null,
          }),
      playerRoleLabel: option.label,
      playerRoleInstructions:
        playerRoleMode === 'observer'
          ? 'Игрок направляет решения и внимание сцены, но не получает автоматический контроль над телом конкретного персонажа.'
          : option.summary,
    });
  }

  function updateRoleCharacter(characterId: string): void {
    const character = characters.find((item) => item.id === characterId);

    updateForm({
      playerRoleEntityId: characterId || null,
      playerRoleLabel: character?.label ?? form?.playerRoleLabel ?? '',
    });
  }

  function updateActorController(
    character: CharacterEntity,
    controller: 'ai-personal' | 'player',
  ): void {
    if (controller === 'player') {
      updateForm({
        playerRoleEntityId: character.id,
        playerRoleInstructions: playerCharacterRoleInstructions,
        playerRoleLabel: character.label,
        playerRoleMode: 'character',
      });
      return;
    }

    if (
      form?.playerRoleMode === 'character' &&
      form.playerRoleEntityId !== null &&
      form.playerRoleEntityId === character.id
    ) {
      updateForm({
        playerRoleEntityId: null,
        playerRoleInstructions: emptyStoryScenePreparationDraft.playerRoleInstructions,
        playerRoleLabel: emptyStoryScenePreparationDraft.playerRoleLabel,
        playerRoleMode: 'observer',
      });
    }
  }

  function updateParticipantReference(refSlug: string, selected: boolean): void {
    if (form === null) {
      return;
    }

    const removedCharacter = characters.find((character) => character.refSlug === refSlug);
    const nextPatch: Partial<StorySceneForm> = {
      npcAgentsText: selected
        ? form.npcAgentsText
        : updateSceneReferenceText(form.npcAgentsText, refSlug, false),
      participantsText: updateSceneReferenceText(form.participantsText, refSlug, selected),
    };

    if (
      !selected &&
      removedCharacter !== undefined &&
      form.playerRoleMode === 'character' &&
      form.playerRoleEntityId === removedCharacter.id
    ) {
      Object.assign(nextPatch, {
        playerRoleEntityId: null,
        playerRoleInstructions: emptyStoryScenePreparationDraft.playerRoleInstructions,
        playerRoleLabel: emptyStoryScenePreparationDraft.playerRoleLabel,
        playerRoleMode: 'observer',
      });
    }

    updateForm(nextPatch);
    clearValidationError('participantsText');

    if (!selected) {
      clearValidationError('npcAgentsText');
    }
  }

  function updateNpcAgentReference(refSlug: string, selected: boolean): void {
    if (form === null) {
      return;
    }

    updateForm({
      npcAgentsText: updateSceneReferenceText(form.npcAgentsText, refSlug, selected),
      participantsText: selected
        ? updateSceneReferenceText(form.participantsText, refSlug, true)
        : form.participantsText,
    });
    clearValidationError('npcAgentsText');

    if (selected) {
      clearValidationError('participantsText');
    }
  }

  async function handleSaveScene(): Promise<StorySceneSession | null> {
    return saveScene({ requireValid: false });
  }

  async function handleStartScene(): Promise<void> {
    if (form === null) {
      return;
    }

    const savedSession = await saveScene({ requireValid: true });

    if (savedSession === null) {
      return;
    }

    try {
      const preparation = buildStoryScenePreparationPayload(form, characters, {
        storyEntityReferencesLoaded: true,
      });
      const selectedEntityIds = new Set<string>();

      for (const actor of preparation.actors ?? []) {
        if (actor.controller === 'ai-personal') {
          selectedEntityIds.add(actor.entityId);
        }
      }

      for (const agent of preparation.npcAgents ?? []) {
        selectedEntityIds.add(agent.entityId);
      }

      await ensureSelectedCharacterAgentsEnabled({
        agents,
        projectId,
        selectedEntityIds: [...selectedEntityIds],
      });
      const confirmedSession = await window.infinity.storyScenes.confirmPreparation({
        sessionId: sceneId,
      });

      setSession(confirmedSession);
      setSaveStatus('saved');
      await onOpenScene?.(sceneId);
    } catch (error) {
      setSaveErrorMessage(getErrorMessage(error, 'Не удалось запустить сцену.'));
      setSaveStatus('error');
    }
  }

  async function saveScene({
    requireValid,
  }: {
    readonly requireValid: boolean;
  }): Promise<StorySceneSession | null> {
    if (form === null || saveStatus === 'saving' || !isEditable) {
      return null;
    }

    const nextErrors = validateStoryScenePreparationDraft(form, characters, {
      requireCoreFields: requireValid,
    });

    setValidationErrors(nextErrors);

    if (Object.keys(nextErrors).length > 0) {
      setSaveErrorMessage('Заполните обязательные поля сцены.');
      setSaveStatus('error');
      return null;
    }

    setSaveErrorMessage('');
    setSaveStatus('saving');

    try {
      const preparation = buildStoryScenePreparationPayload(form, characters, {
        storyEntityReferencesLoaded: true,
      });
      const preparedSession = await window.infinity.storyScenes.updatePreparation({
        preparation,
        sessionId: sceneId,
      });
      const normalizedTitle = form.title.trim() || 'Сцена';
      const savedSession =
        preparedSession.title === normalizedTitle
          ? preparedSession
          : await window.infinity.sessions.update({
              id: sceneId,
              title: normalizedTitle,
            });

      setSession(savedSession);
      setForm(createSceneForm(savedSession, characters));
      setProposal(null);
      setSaveStatus('saved');
      return savedSession;
    } catch (error) {
      setSaveErrorMessage(getErrorMessage(error, 'Не удалось сохранить сцену.'));
      setSaveStatus('error');
      return null;
    }
  }

  function handleSceneProposal(toolCall: SceneProfilePatchToolCall): void {
    if (form === null) {
      return;
    }

    const nextProposal = createSceneProfileProposal(toolCall, form, characters, locations);

    if (nextProposal !== null) {
      setProposal(nextProposal);
    }
  }

  function handleProposalChangeStatus(changeId: string, accepted: boolean): void {
    setProposal((currentProposal) => {
      if (currentProposal === null) {
        return null;
      }

      const change = currentProposal.changes.find((item) => item.id === changeId);

      if (change !== undefined && accepted && change.validationError === undefined) {
        setForm((currentForm) =>
          currentForm === null ? currentForm : applySceneProposalChange(currentForm, change),
        );
        setSaveErrorMessage('');
        setSaveStatus('idle');
      }

      const nextChanges = currentProposal.changes.filter((item) => item.id !== changeId);

      return nextChanges.length > 0 ? { ...currentProposal, changes: nextChanges } : null;
    });
  }

  function handleAllProposalChanges(accepted: boolean): void {
    setProposal((currentProposal) => {
      if (currentProposal === null) {
        return null;
      }

      if (accepted) {
        const acceptedChanges = currentProposal.changes.filter(
          (change) => change.validationError === undefined,
        );

        setForm((currentForm) =>
          currentForm === null
            ? currentForm
            : acceptedChanges.reduce(applySceneProposalChange, currentForm),
        );
        setSaveErrorMessage('');
        setSaveStatus('idle');

        const invalidChanges = currentProposal.changes.filter(
          (change) => change.validationError !== undefined,
        );

        return invalidChanges.length > 0 ? { ...currentProposal, changes: invalidChanges } : null;
      }

      return null;
    });
  }

  return (
    <section aria-labelledby="story-scene-title" className={styles.screen}>
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.kicker}>
            <ScrollText size={16} aria-hidden="true" />
            Story scene
          </span>
          <h1 id="story-scene-title">{title}</h1>
          <p>{project?.title ?? 'Редактор сцены'}</p>
        </div>
        <div className={styles.actions}>
          <IconButton label="Назад к пульту" onClick={handleBack}>
            <ArrowLeft size={17} aria-hidden="true" />
          </IconButton>
          <IconButton
            aria-expanded={assistantOpen}
            disabled={loadStatus !== 'loaded' || !isEditable}
            label="AI ассистент"
            onClick={handleAssistantToggle}
          >
            <Bot size={17} aria-hidden="true" />
          </IconButton>
          <IconButton
            disabled={loadStatus !== 'loaded' || session === null || deleteStatus === 'deleting'}
            label="Удалить сцену"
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
            disabled={loadStatus !== 'loaded' || !isEditable || saveStatus === 'saving'}
            onClick={() => void handleSaveScene()}
            variant="secondary"
          >
            <Save size={16} aria-hidden="true" />
            Сохранить сцену
          </Button>
          <Button
            disabled={loadStatus !== 'loaded' || !isEditable || saveStatus === 'saving'}
            onClick={() => void handleStartScene()}
            variant="primary"
          >
            <Play size={16} aria-hidden="true" />
            Запустить сцену
          </Button>
        </div>
      </header>

      {saveStatus === 'error' && saveErrorMessage.length > 0 ? (
        <p className={styles.saveError} role="alert">
          {saveErrorMessage}
        </p>
      ) : null}

      <StorySceneScreenContent
        characters={characters}
        form={form}
        isEditable={isEditable}
        loadStatus={loadStatus}
        locations={locations}
        onActorControllerChange={updateActorController}
        onAllProposalChangesStatus={handleAllProposalChanges}
        onClearValidationError={clearValidationError}
        onFormSubmit={() => void handleSaveScene()}
        onNpcAgentReferenceChange={updateNpcAgentReference}
        onOpenScene={onOpenScene}
        onParticipantReferenceChange={updateParticipantReference}
        onProposalChangeStatus={handleProposalChangeStatus}
        onRoleCharacterChange={updateRoleCharacter}
        onRoleModeChange={updateRoleMode}
        onUpdateForm={updateForm}
        proposal={proposal}
        sceneId={sceneId}
        scenePhase={scenePhase}
        validationErrors={validationErrors}
      />

      {assistantOpen && loadStatus === 'loaded' && project !== null && assistantProfile !== null ? (
        <StorySceneAssistantDrawer
          chatKey={assistantChatKey}
          onClose={closeOverlay}
          onSceneProposal={handleSceneProposal}
          profile={assistantProfile}
          project={project}
          projectId={projectId}
          sceneId={sceneId}
        />
      ) : null}
      {deleteConfirmOpen ? (
        <DeleteSceneDialog
          errorMessage={deleteErrorMessage}
          isDeleting={deleteStatus === 'deleting'}
          onCancel={handleDeleteCancel}
          onConfirm={() => void handleDeleteConfirm()}
          sceneTitle={title}
        />
      ) : null}
    </section>
  );

  function clearValidationError(field: keyof StoryScenePreparationValidationErrors): void {
    setValidationErrors((current) => {
      if (!current[field]) {
        return current;
      }

      const nextErrors = { ...current };
      delete nextErrors[field];

      return nextErrors;
    });
  }
}

async function ensureSelectedCharacterAgentsEnabled(input: {
  readonly agents: readonly CharacterAgent[];
  readonly projectId: string;
  readonly selectedEntityIds: readonly string[];
}): Promise<void> {
  const selectedEntityIds = new Set(input.selectedEntityIds);
  const agentsToEnable = input.agents.filter(
    (agent) => selectedEntityIds.has(agent.entityId) && !agent.enabled && agent.id === null,
  );

  await Promise.all(
    agentsToEnable.map((agent) =>
      window.infinity.storyCharacterAgents.update({
        projectId: input.projectId,
        entityId: agent.entityId,
        config: {
          boundaries: agent.boundaries,
          displayName: agent.displayName || agent.characterName,
          enabled: true,
          goals: agent.goals,
          privateNotes: '',
          publicPersona: agent.publicPersona || agent.characterSummary,
        },
      }),
    ),
  );
}
