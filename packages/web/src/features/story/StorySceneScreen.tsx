import { useEffect, useMemo, useState, type JSX } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Sparkles, X } from 'lucide-react';
import { IconButton } from '@shared/ui';
import {
  applyCopilotScenePatchToDraft,
  buildStoryScenePreparationPayload,
  collectStorySceneCastEntityIds,
  emptyStoryScenePreparationDraft,
  toStoryInitiativeScale,
  toStoryVoiceScale,
  validateStoryScenePreparationDraft,
  type StoryScenePreparationPositionDraft,
  type StoryScenePreparationValidationErrors,
} from '@features/projects/story-scene-preparation-model';
import { storyScenePreparationSessionQueryKey } from '@features/projects/story-scene-query-keys';
import {
  StorySceneActorSetupDialog,
  type StorySceneActorSetupValues,
} from './StorySceneActorSetupDialog';
import styles from './StoryCharacterScreen.module.css';
import {
  selectCopilotStagedScenePatch,
  useCopilotPanelController,
} from './copilot/copilot-panel-controller';
import {
  clearStorySceneValidationError,
  createSceneForm,
  getErrorMessage,
  getStoryScenePhase,
  isStorySceneSession,
  playerCharacterRoleInstructions,
  updateSceneReferenceText,
  type CharacterEntity,
  type LocationEntity,
  type StoryProject,
  type StorySceneSession,
} from './story-scene-screen-model';
import {
  StorySceneScreenContent,
  type StorySceneForm,
  type StorySceneScreenLoadStatus,
} from './story-scene-screen-content';
import { storyQueryKeys } from './story-query-keys';
import {
  DeleteSceneDialog,
  ResetSceneGeneratedDialog,
  StorySceneScreenHeader,
} from './story-scene-screen-ui';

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
  const queryClient = useQueryClient();
  const openCopilotPanel = useCopilotPanelController((state) => state.open);
  const setOpenSceneId = useCopilotPanelController((state) => state.setOpenSceneId);
  const consumeStagedScenePatch = useCopilotPanelController(
    (state) => state.consumeStagedScenePatch,
  );
  const stagedScenePatch = useCopilotPanelController(selectCopilotStagedScenePatch);
  const [characters, setCharacters] = useState<readonly CharacterEntity[]>([]);
  // Нотис «соавтор заполнил поля — проверь и сохрани» после приёма scene.patch «в форму без БД».
  const [copilotFilledNote, setCopilotFilledNote] = useState(false);
  const [configuringActorId, setConfiguringActorId] = useState<string | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteErrorMessage, setDeleteErrorMessage] = useState('');
  const [deleteStatus, setDeleteStatus] = useState<DeleteStatus>('idle');
  const [form, setForm] = useState<StorySceneForm | null>(null);
  const [locations, setLocations] = useState<readonly LocationEntity[]>([]);
  const [loadStatus, setLoadStatus] = useState<StorySceneScreenLoadStatus>('loading');
  const [project, setProject] = useState<StoryProject | null>(null);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [resetErrorMessage, setResetErrorMessage] = useState('');
  const [resetStatus, setResetStatus] = useState<ResetStatus>('idle');
  const [saveErrorMessage, setSaveErrorMessage] = useState('');
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [session, setSession] = useState<StorySceneSession | null>(null);
  const [validationErrors, setValidationErrors] = useState<StoryScenePreparationValidationErrors>(
    {},
  );
  const scenePhase = getStoryScenePhase(session);
  const isEditable = scenePhase === 'draft';
  // Фазовые гейты отката (00plans/story-scene-reset-redesign-plan.md): завершённую сцену очистить
  // нельзя (итоги уже применены к проекту), во время сбора итогов — тоже (партиалы сбора).
  const canResetGenerated = scenePhase !== 'completed' && scenePhase !== 'completing';
  const title = form?.title.trim() || session?.title || 'Сцена';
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
      setCopilotFilledNote(false);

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

        const [loadedCharacters, loadedLocations] = await Promise.all([
          window.infinity.storyCodex.listEntities({ projectId, kindId: 'character' }),
          window.infinity.storyCodex.listEntities({ projectId, kindId: 'location' }),
        ]);

        if (cancelled) {
          return;
        }

        setCharacters(loadedCharacters);
        setLocations(loadedLocations);
        setProject(loadedProject);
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

  // Регистрируем открытую сцену для панели соавтора: по этому id панель решает, применять ли
  // scene.patch «в форму без БД» (сцена открыта) или прежним путём — записью в БД (сцена не открыта).
  useEffect(() => {
    setOpenSceneId(sceneId);

    return () => {
      setOpenSceneId(null);
    };
  }, [sceneId, setOpenSceneId]);

  // Приём правки соавтора «в форму»: вливаем staged scene.patch этой сцены в локальный черновик,
  // помечаем «проверь и сохрани» и забираем ровно один раз (consume гасит эффект от повторов).
  useEffect(() => {
    if (stagedScenePatch === null || form === null || stagedScenePatch.sceneSessionId !== sceneId) {
      return;
    }

    // Легитимный one-shot приём внешнего сигнала стора (правка соавтора) в локальную форму — тот же
    // принятый в проекте паттерн, что и у StoryAttributeLibraryTemplateScreen (staged-черновик →
    // форма). Это не каскадная синхронизация: consumeStagedScenePatch ниже гасит источник, эффект
    // не зациклится. form сужен к non-null гардом выше.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setForm({
      ...applyCopilotScenePatchToDraft(form, stagedScenePatch, characters),
      // title черновик формы держит отдельно (StorySceneForm), карта его не трогает — переносим сами.
      title: stagedScenePatch.title ?? form.title,
    });
    setSaveStatus('idle');
    setSaveErrorMessage('');
    setValidationErrors({});
    setCopilotFilledNote(true);
    consumeStagedScenePatch();
  }, [stagedScenePatch, form, sceneId, characters, consumeStagedScenePatch]);

  function handleBack(): void {
    void onBackToProject();
  }

  // Ф7c: кнопка «Соавтор» открывает панель соавтора (глобальный overlay в AppShell) с префиллом
  // промпта про эту сцену — целевую сцену для scene.patch модель находит сама по названию/id из
  // блока [Сцены проекта] снапшота (см. copilot-project-snapshot.ts sceneDirectory), явный targetId
  // тут не нужен, panel-controller его и не принимает (только scope 'entity').
  function handleOpenCopilot(): void {
    openCopilotPanel({
      threadTitle: `Сцена: ${title}`,
      prompt: `Помоги с подготовкой сцены «${title}»: `,
    });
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

      setDeleteConfirmOpen(false);
      setDeleteStatus('idle');
      await onBackToProject();
    } catch (error) {
      setDeleteErrorMessage(getErrorMessage(error, 'Не удалось удалить сцену.'));
      setDeleteStatus('error');
    }
  }

  function handleResetGeneratedRequest(): void {
    if (loadStatus !== 'loaded' || session === null || !canResetGenerated) {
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
      // Синхронизируем кэш гейта (StoryProjectSessionGate читает этот ключ) и выбрасываем кэши
      // хода очищенной сцены — как на экране живой сцены (StorySessionScreen.resetSceneMutation).
      queryClient.setQueryData(storyScenePreparationSessionQueryKey(sceneId), resetSession);
      queryClient.removeQueries({ queryKey: storyQueryKeys.sessionMessagePages(sceneId) });
      queryClient.removeQueries({ queryKey: storyQueryKeys.contextState(projectId, sceneId) });
      queryClient.removeQueries({ queryKey: ['storySceneCheckpoints', projectId, sceneId] });
      queryClient.removeQueries({
        queryKey: ['storyRuntime', 'pendingSubjectiveProposals', projectId, sceneId],
      });
      queryClient.removeQueries({ queryKey: ['story-scene-control-live', sceneId] });
      queryClient.removeQueries({ queryKey: ['story-scene-control-memory', projectId, sceneId] });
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
            sceneBoundariesByEntityId: withSceneTextEntry(
              current.sceneBoundariesByEntityId,
              entityId,
              values.boundariesText,
            ),
            sceneInitiativeByEntityId: withSceneTextEntry(
              current.sceneInitiativeByEntityId,
              entityId,
              values.initiative,
            ),
            sceneVoiceByEntityId: withSceneTextEntry(
              current.sceneVoiceByEntityId,
              entityId,
              values.voice,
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
      setSaveStatus('saved');
      setCopilotFilledNote(false);
      return savedSession;
    } catch (error) {
      setSaveErrorMessage(getErrorMessage(error, 'Не удалось сохранить сцену.'));
      setSaveStatus('error');
      return null;
    }
  }

  return (
    <section aria-labelledby="story-scene-title" className={styles.screen}>
      <StorySceneScreenHeader
        canResetGenerated={canResetGenerated}
        deleteStatus={deleteStatus}
        isEditable={isEditable}
        isReadyToStart={isReadyToStart}
        loadStatus={loadStatus}
        onBack={handleBack}
        onDelete={handleDeleteRequest}
        onOpenCopilot={handleOpenCopilot}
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

      {copilotFilledNote ? (
        <div className={styles.copilotFilledNote} role="status">
          <Sparkles aria-hidden size={16} />
          <p className={styles.copilotFilledNoteText}>
            Соавтор заполнил поля сцены. Проверьте и нажмите «Сохранить» — до этого в проект ничего не
            записано.
          </p>
          <IconButton label="Скрыть подсказку" onClick={() => setCopilotFilledNote(false)}>
            <X aria-hidden size={15} />
          </IconButton>
        </div>
      ) : null}

      <StorySceneScreenContent
        characters={characters}
        form={form}
        isEditable={isEditable}
        loadStatus={loadStatus}
        locations={locations}
        onActorControllerChange={updateActorController}
        onClearValidationError={clearValidationError}
        onConfigureActor={handleConfigureActor}
        onFormSubmit={() => void saveScene({ requireValid: false })}
        onOpenScene={onOpenScene}
        onParticipantReferenceChange={updateParticipantReference}
        onRoleCharacterChange={updateRoleCharacter}
        onUpdateForm={updateForm}
        sceneId={sceneId}
        scenePhase={scenePhase}
        validationErrors={validationErrors}
      />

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
          boundariesText={form.sceneBoundariesByEntityId[configuringActor.id] ?? ''}
          initiative={toStoryInitiativeScale(form.sceneInitiativeByEntityId[configuringActor.id])}
          voice={toStoryVoiceScale(form.sceneVoiceByEntityId[configuringActor.id])}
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
