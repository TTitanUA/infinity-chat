import { useEffect, useMemo, useState, type JSX } from 'react';
import { selectActiveOverlay, useUiStore } from '@app/state';
import {
  buildStoryScenePreparationPayload,
  collectStorySceneCastEntityIds,
  emptyStoryScenePreparationDraft,
  validateStoryScenePreparationDraft,
  type StoryScenePreparationPositionDraft,
  type StoryScenePreparationValidationErrors,
} from '@features/projects/story-scene-preparation-model';
import {
  StorySceneActorSetupDialog,
  type StorySceneActorSetupValues,
} from './StorySceneActorSetupDialog';
import { StorySceneAssistantDrawer } from './StorySceneAssistantDrawer';
import styles from './StoryCharacterScreen.module.css';
import type { SceneProfilePatchToolCall } from './story-scene-assistant-tools';
import { enableMissingSelectedCharacterAgents } from './story-scene-screen-actions';
import {
  clearStorySceneValidationError,
  createAssistantProfile,
  createSceneAssistantChatKey,
  createSceneForm,
  getErrorMessage,
  getStoryScenePhase,
  isStorySceneSession,
  playerCharacterRoleInstructions,
  updateSceneReferenceText,
  type CharacterAgent,
  type CharacterEntity,
  type LocationEntity,
  type StoryProject,
  type StorySceneSession,
} from './story-scene-screen-model';
import {
  StorySceneScreenContent,
  type StorySceneScreenLoadStatus,
} from './story-scene-screen-content';
import {
  DeleteSceneDialog,
  ResetSceneGeneratedDialog,
  StorySceneScreenHeader,
} from './story-scene-screen-ui';
import {
  applySceneProposalChange,
  createSceneProfileProposal,
  type SceneProfileProposal,
  type StorySceneForm,
} from './story-scene-proposals';

type DeleteStatus = 'deleting' | 'error' | 'idle';
type ResetStatus = 'error' | 'idle' | 'resetting';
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
  const [configuringActorId, setConfiguringActorId] = useState<string | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteErrorMessage, setDeleteErrorMessage] = useState('');
  const [deleteStatus, setDeleteStatus] = useState<DeleteStatus>('idle');
  const [form, setForm] = useState<StorySceneForm | null>(null);
  const [locations, setLocations] = useState<readonly LocationEntity[]>([]);
  const [loadStatus, setLoadStatus] = useState<StorySceneScreenLoadStatus>('loading');
  const [project, setProject] = useState<StoryProject | null>(null);
  const [proposal, setProposal] = useState<SceneProfileProposal | null>(null);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [resetErrorMessage, setResetErrorMessage] = useState('');
  const [resetStatus, setResetStatus] = useState<ResetStatus>('idle');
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
  // Гейт кнопки «Запустить сцену» синхронизирован с той же валидацией, что и реальный сабмит
  // (saveScene({requireValid: true}) → handleStartScene) — location/участники/opening. «Цели
  // ai-персонажей» — отдельный (некритичный) пункт полного чек-листа в сайдбаре, сервер их не
  // требует (addConfirmedPreparationIssues тоже их не проверяет), поэтому их отсутствие не должно
  // блокировать запуск.
  const isReadyToStart = useMemo(
    () =>
      form !== null &&
      Object.keys(validateStoryScenePreparationDraft(form, characters, { requireCoreFields: true }))
        .length === 0,
    [characters, form],
  );
  const configuringActor =
    configuringActorId === null
      ? null
      : (characters.find((character) => character.id === configuringActorId) ?? null);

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

  function handleResetGeneratedRequest(): void {
    if (loadStatus !== 'loaded' || session === null) {
      return;
    }

    setResetErrorMessage('');
    setResetStatus('idle');
    setResetConfirmOpen(true);
  }

  function handleResetGeneratedCancel(): void {
    if (resetStatus === 'resetting') {
      return;
    }

    setResetConfirmOpen(false);
    setResetErrorMessage('');
    setResetStatus('idle');
  }

  async function handleResetGeneratedConfirm(): Promise<void> {
    if (session === null || resetStatus === 'resetting') {
      return;
    }

    setResetErrorMessage('');
    setResetStatus('resetting');

    try {
      const resetSession = await window.infinity.storyScenes.resetGenerated({
        projectId,
        sessionId: sceneId,
      });

      setSession(resetSession);
      setForm(createSceneForm(resetSession, characters));
      setProposal(null);
      setSaveErrorMessage('');
      setSaveStatus('saved');
      setValidationErrors({});
      setResetConfirmOpen(false);
      setResetStatus('idle');
    } catch (error) {
      setResetErrorMessage(getErrorMessage(error, 'Не удалось очистить сцену.'));
      setResetStatus('error');
    }
  }

  function updateForm(patch: Partial<StorySceneForm>): void {
    setForm((current) => (current === null ? current : { ...current, ...patch }));
    setSaveErrorMessage('');
    setSaveStatus('idle');
  }

  function updateRoleCharacter(characterId: string): void {
    const character = characters.find((item) => item.id === characterId);

    if (!characterId) {
      updateForm({
        playerRoleEntityId: null,
        playerRoleInstructions: emptyStoryScenePreparationDraft.playerRoleInstructions,
        playerRoleLabel: emptyStoryScenePreparationDraft.playerRoleLabel,
        playerRoleMode: 'director',
      });
      return;
    }

    updateForm({
      playerRoleEntityId: characterId,
      playerRoleInstructions: playerCharacterRoleInstructions,
      playerRoleLabel: character?.label ?? form?.playerRoleLabel ?? '',
      playerRoleMode: 'character',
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
        playerRoleMode: 'director',
      });
    }
  }

  function handleConfigureActor(character: CharacterEntity): void {
    setConfiguringActorId(character.id);
  }

  function handleActorSetupSave(entityId: string, values: StorySceneActorSetupValues): void {
    setForm((current) =>
      current === null
        ? current
        : {
            ...current,
            sceneConditionsByEntityId: withSceneTextEntry(
              current.sceneConditionsByEntityId,
              entityId,
              values.conditionsText,
            ),
            sceneGoalsByEntityId: withSceneTextEntry(
              current.sceneGoalsByEntityId,
              entityId,
              values.goalsText,
            ),
            scenePositionByEntityId: withScenePositionEntry(
              current.scenePositionByEntityId,
              entityId,
              values.position,
            ),
          },
    );
    setSaveErrorMessage('');
    setSaveStatus('idle');
    setConfiguringActorId(null);
  }

  function updateParticipantReference(refSlug: string, selected: boolean): void {
    if (form === null) {
      return;
    }

    const removedCharacter = characters.find((character) => character.refSlug === refSlug);
    const nextPatch: Partial<StorySceneForm> = {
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
        playerRoleMode: 'director',
      });
    }

    updateForm(nextPatch);
    clearValidationError('participantsText');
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

      await enableMissingSelectedCharacterAgents({
        agents,
        projectId,
        selectedEntityIds: [...selectedEntityIds],
        updateAgent: window.infinity.storyCharacterAgents.update,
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
      <StorySceneScreenHeader
        assistantOpen={assistantOpen}
        deleteStatus={deleteStatus}
        isEditable={isEditable}
        isReadyToStart={isReadyToStart}
        loadStatus={loadStatus}
        onAssistantToggle={handleAssistantToggle}
        onBack={handleBack}
        onDelete={handleDeleteRequest}
        onResetGenerated={handleResetGeneratedRequest}
        onSave={() => void saveScene({ requireValid: false })}
        onStart={() => void handleStartScene()}
        projectTitle={project?.title ?? null}
        resetStatus={resetStatus}
        saveErrorMessage={saveErrorMessage}
        saveStatus={saveStatus}
        sessionLoaded={session !== null}
        title={title}
      />

      {saveStatus === 'error' && saveErrorMessage.length > 0 ? (
        <p className={styles.saveError} role="alert">
          {saveErrorMessage}
        </p>
      ) : null}

      <StorySceneScreenContent
        agents={agents}
        characters={characters}
        form={form}
        isEditable={isEditable}
        loadStatus={loadStatus}
        locations={locations}
        onActorControllerChange={updateActorController}
        onAllProposalChangesStatus={handleAllProposalChanges}
        onClearValidationError={clearValidationError}
        onConfigureActor={handleConfigureActor}
        onFormSubmit={() => void saveScene({ requireValid: false })}
        onOpenScene={onOpenScene}
        onParticipantReferenceChange={updateParticipantReference}
        onProposalChangeStatus={handleProposalChangeStatus}
        onRoleCharacterChange={updateRoleCharacter}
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
      {resetConfirmOpen ? (
        <ResetSceneGeneratedDialog
          errorMessage={resetErrorMessage}
          isResetting={resetStatus === 'resetting'}
          onCancel={handleResetGeneratedCancel}
          onConfirm={() => void handleResetGeneratedConfirm()}
          sceneTitle={title}
        />
      ) : null}
      {configuringActor !== null && form !== null && project !== null ? (
        <StorySceneActorSetupDialog
          key={configuringActor.id}
          character={configuringActor}
          conditionsText={form.sceneConditionsByEntityId[configuringActor.id] ?? ''}
          goalsText={form.sceneGoalsByEntityId[configuringActor.id] ?? ''}
          location={form.location}
          onClose={() => setConfiguringActorId(null)}
          onSave={(values) => handleActorSetupSave(configuringActor.id, values)}
          openingSituation={form.openingSituation}
          position={form.scenePositionByEntityId[configuringActor.id] ?? { pose: '' }}
          project={project}
          projectId={projectId}
          sceneEntityIds={collectStorySceneCastEntityIds(form, characters)}
          sceneId={sceneId}
        />
      ) : null}
    </section>
  );
  function clearValidationError(field: keyof StoryScenePreparationValidationErrors): void {
    setValidationErrors((current) => clearStorySceneValidationError(current, field));
  }
}

// Записываем/удаляем построчный текст (цели/состояние) по entityId: пустой после трима → ключ убираем.
function withSceneTextEntry(
  map: Readonly<Record<string, string>>,
  entityId: string,
  value: string,
): Record<string, string> {
  const next = { ...map };

  if (value.trim().length === 0) {
    delete next[entityId];
  } else {
    next[entityId] = value;
  }

  return next;
}

// Записываем/удаляем позицию по entityId: пустая `pose` → позиция не задана, ключ убираем.
function withScenePositionEntry(
  map: Readonly<Record<string, StoryScenePreparationPositionDraft>>,
  entityId: string,
  position: StoryScenePreparationPositionDraft,
): Record<string, StoryScenePreparationPositionDraft> {
  const next = { ...map };

  if (position.pose.trim().length === 0) {
    delete next[entityId];
  } else {
    next[entityId] = { pose: position.pose };
  }

  return next;
}
