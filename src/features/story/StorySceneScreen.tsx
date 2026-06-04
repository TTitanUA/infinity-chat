import { useEffect, useMemo, useState, type FormEvent, type JSX } from 'react';
import { ArrowLeft, Bot, Check, Eye, Play, Save, ScrollText, Trash2, X } from 'lucide-react';
import { selectActiveOverlay, useUiStore } from '@app/state';
import {
  buildStoryScenePreparationPayload,
  deriveStoryScenePreparationDraft,
  emptyStoryScenePreparationDraft,
  parseStorySceneTextList,
  validateStoryScenePreparationDraft,
  type StoryScenePreparationDraft,
  type StoryScenePreparationValidationErrors,
} from '@features/projects/story-scene-preparation-model';
import type { IpcResponse } from '@shared/ipc';
import {
  formatStoryEntityRef,
  formatStoryEntityReferenceDirectory,
} from '@shared/story-entity-refs';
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
import { StorySceneAssistantDrawer } from './StorySceneAssistantDrawer';
import styles from './StoryCharacterScreen.module.css';
import type { SceneProfilePatchToolCall } from './story-scene-assistant-tools';
import type { StorySceneAssistantProfile } from './story-scene-assistant-prompt';
import {
  applySceneProposalChange,
  createSceneProfileProposal,
  type SceneProfileProposal,
  type SceneProfileProposalChange,
  type SceneProposalField,
  type StorySceneForm,
} from './story-scene-proposals';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
type StorySceneSession = NonNullable<IpcResponse<'sessions:get'>>;
type CharacterEntity = IpcResponse<'storyCodex:listEntities'>[number];
type LocationEntity = IpcResponse<'storyCodex:listEntities'>[number];
type CharacterAgent = IpcResponse<'storyCharacterAgents:list'>[number];
type LoadStatus = 'error' | 'loaded' | 'loading' | 'not-found' | 'template-required';
type DeleteStatus = 'deleting' | 'error' | 'idle';
type SaveStatus = 'error' | 'idle' | 'saved' | 'saving';
type SceneRoleMode = StoryScenePreparationDraft['playerRoleMode'];

type StorySceneScreenProps = {
  readonly onBackToProject: () => Promise<void> | void;
  readonly onOpenScene?: ((sceneId: string) => Promise<void> | void) | undefined;
  readonly projectId: string;
  readonly sceneId: string;
};

const roleModeOptions = [
  {
    id: 'observer',
    label: 'Наблюдатель',
    summary: 'Игрок направляет внимание и решения без тела конкретного персонажа.',
  },
  {
    id: 'character',
    label: 'За персонажа',
    summary: 'Игрок действует через выбранного персонажа сцены.',
  },
  {
    id: 'director',
    label: 'Режиссер',
    summary: 'Игрок может управлять постановкой, фокусом и последствиями шире персонажа.',
  },
  {
    id: 'custom',
    label: 'Своя роль',
    summary: 'Особое правило роли описано вручную для этой сцены.',
  },
] satisfies readonly {
  readonly id: SceneRoleMode;
  readonly label: string;
  readonly summary: string;
}[];
const playerCharacterRoleInstructions = 'Игрок действует через выбранного персонажа сцены.';
const unknownStoryEntityReferenceLabel = 'Неизвестная сущность';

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
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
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
  const selectedRoleMode =
    roleModeOptions.find((option) => option.id === form?.playerRoleMode) ?? roleModeOptions[0]!;
  const selectedRoleCharacter =
    form?.playerRoleEntityId === null
      ? null
      : (characters.find((character) => character.id === form?.playerRoleEntityId) ?? null);
  const selectedParticipantCharacters = useMemo(
    () =>
      form === null ? [] : getSelectedParticipantCharacters(form.participantsText, characters),
    [characters, form],
  );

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

  function renderInlineProposal(field: SceneProposalField): JSX.Element | null {
    const change = proposal?.changes.find((item) => item.field === field);

    if (change === undefined) {
      return null;
    }

    return <SceneInlineProposal change={change} onChangeStatus={handleProposalChangeStatus} />;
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

      {renderContent()}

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

  function renderContent(): JSX.Element {
    if (loadStatus === 'loading') {
      return <p className={styles.message}>Загружаем сцену...</p>;
    }

    if (loadStatus === 'template-required') {
      return <p className={styles.message}>Сначала выберите шаблон истории.</p>;
    }

    if (loadStatus === 'not-found') {
      return <p className={styles.message}>Сцена не найдена.</p>;
    }

    if (loadStatus === 'error' || form === null) {
      return <p className={styles.message}>Не удалось открыть экран сцены.</p>;
    }

    if (!isEditable) {
      return (
        <main className={styles.layout}>
          <section className={styles.block}>
            <header>
              <h2>Сцена уже запущена</h2>
              <p>
                Подготовка сцены закрыта. Роль игрока во время сцены меняется на экране самой сцены.
              </p>
            </header>
            <Button onClick={() => void onOpenScene?.(sceneId)} variant="primary">
              <Play size={16} aria-hidden="true" />
              Открыть сцену
            </Button>
          </section>
          <SceneSummary form={form} phase={scenePhase} roleModeLabel={selectedRoleMode.label} />
        </main>
      );
    }

    const hasCurrentLocationOption =
      form.location.trim().length > 0 &&
      !locations.some((location) => location.label === form.location);

    return (
      <main className={styles.layout}>
        <form className={styles.form} onSubmit={handleFormSubmit}>
          {proposal !== null ? (
            <SceneProfileProposalPreview
              onAllChangesStatus={handleAllProposalChanges}
              onChangeStatus={handleProposalChangeStatus}
              proposal={proposal}
            />
          ) : null}

          <section className={styles.block}>
            <header>
              <h2>Карточка сцены</h2>
              <p>Название, место, участники и стартовая ситуация будущего игрового эпизода.</p>
            </header>
            <label className={styles.field}>
              <span>Название</span>
              <TextInput
                aria-label="Название сцены"
                onChange={(event) => updateForm({ title: event.currentTarget.value })}
                value={form.title}
              />
              {renderInlineProposal('title')}
            </label>
            <div className={styles.twoColumns}>
              <label className={styles.field}>
                <span>Место</span>
                <select
                  aria-label="Место сцены"
                  onChange={(event) => {
                    updateForm({ location: event.currentTarget.value });
                    clearValidationError('location');
                  }}
                  value={form.location}
                >
                  <option value="">Не выбрано</option>
                  {locations.map((location) => (
                    <option key={location.id} value={location.label}>
                      {formatStoryEntityRef(location)}
                    </option>
                  ))}
                  {hasCurrentLocationOption ? (
                    <option value={form.location}>{form.location}</option>
                  ) : null}
                </select>
                {renderValidationError(validationErrors.location)}
                {renderInlineProposal('location')}
              </label>
              <label className={styles.field}>
                <span>Мягкая длина</span>
                <TextInput
                  aria-label="Мягкая длина сцены"
                  min={0}
                  onChange={(event) => updateForm({ softLengthValue: event.currentTarget.value })}
                  type="number"
                  value={form.softLengthValue}
                />
                {renderInlineProposal('softLengthValue')}
              </label>
            </div>
            <label className={styles.field}>
              <span>Заметка по длине</span>
              <TextInput
                aria-label="Заметка по длине"
                onChange={(event) => updateForm({ softLengthNote: event.currentTarget.value })}
                value={form.softLengthNote}
              />
              {renderInlineProposal('softLengthNote')}
            </label>
            <div className={styles.field}>
              <span>Участники</span>
              <SceneReferenceChecklist
                aria-label="Участники сцены"
                emptyLabel="Сначала добавьте персонажей в проект."
                items={characters}
                labelPrefix="Участник"
                onToggle={updateParticipantReference}
                selectedText={form.participantsText}
              />
              {renderValidationError(validationErrors.participantsText)}
              {renderInlineProposal('participantsText')}
            </div>
            <ActorControllerControls
              characters={selectedParticipantCharacters}
              onChange={updateActorController}
              playerRoleEntityId={form.playerRoleEntityId}
              playerRoleMode={form.playerRoleMode}
            />
            <div className={styles.field}>
              <span>AI-агенты NPC</span>
              <SceneReferenceChecklist
                aria-label="AI-агенты NPC"
                emptyLabel="Сначала добавьте персонажей в проект."
                items={characters}
                labelPrefix="AI-агент"
                onToggle={updateNpcAgentReference}
                selectedText={form.npcAgentsText}
              />
              {renderValidationError(validationErrors.npcAgentsText)}
              {renderInlineProposal('npcAgentsText')}
            </div>
            <label className={styles.field}>
              <span>Стартовая ситуация</span>
              <textarea
                aria-label="Стартовая ситуация"
                className={styles.descriptionArea}
                onChange={(event) => {
                  updateForm({ openingSituation: event.currentTarget.value });
                  clearValidationError('openingSituation');
                }}
                rows={8}
                value={form.openingSituation}
              />
              {renderValidationError(validationErrors.openingSituation)}
              {renderInlineProposal('openingSituation')}
            </label>
            <label className={styles.field}>
              <span>Возможные развития</span>
              <textarea
                aria-label="Возможные развития"
                onChange={(event) =>
                  updateForm({ possibleDevelopmentsText: event.currentTarget.value })
                }
                rows={5}
                value={form.possibleDevelopmentsText}
              />
              {renderInlineProposal('possibleDevelopmentsText')}
            </label>
          </section>

          <section className={styles.block}>
            <header>
              <h2>Роль игрока</h2>
              <p>Роль задается для этой сцены. Ее можно будет изменить позже уже по ходу сцены.</p>
            </header>
            <div className={styles.twoColumns}>
              <label className={styles.field}>
                <span>Режим роли</span>
                <select
                  aria-label="Режим роли игрока"
                  onChange={(event) => updateRoleMode(event.currentTarget.value as SceneRoleMode)}
                  value={form.playerRoleMode}
                >
                  {roleModeOptions.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </select>
                {renderInlineProposal('playerRoleMode')}
              </label>
              <label className={styles.field}>
                <span>Персонаж игрока</span>
                <select
                  aria-label="Персонаж игрока"
                  disabled={form.playerRoleMode !== 'character'}
                  onChange={(event) => updateRoleCharacter(event.currentTarget.value)}
                  value={form.playerRoleEntityId ?? ''}
                >
                  <option value="">Без привязки</option>
                  {characters.map((character) => (
                    <option key={character.id} value={character.id}>
                      {formatStoryEntityRef(character)}
                    </option>
                  ))}
                </select>
                {renderInlineProposal('playerRoleEntityId')}
              </label>
            </div>
            <label className={styles.field}>
              <span>Название роли</span>
              <TextInput
                aria-label="Название роли игрока"
                onChange={(event) => updateForm({ playerRoleLabel: event.currentTarget.value })}
                value={form.playerRoleLabel}
              />
              {renderInlineProposal('playerRoleLabel')}
            </label>
            <label className={styles.field}>
              <span>Инструкции роли</span>
              <textarea
                aria-label="Инструкции роли игрока"
                onChange={(event) =>
                  updateForm({ playerRoleInstructions: event.currentTarget.value })
                }
                rows={4}
                value={form.playerRoleInstructions}
              />
              {renderInlineProposal('playerRoleInstructions')}
            </label>
          </section>
        </form>

        <aside aria-label="Сводка сцены" className={styles.sidebar}>
          <SceneSummary form={form} phase={scenePhase} roleModeLabel={selectedRoleMode.label} />
          <section className={styles.sideBlock}>
            <span className={styles.kicker}>
              <Eye size={15} aria-hidden="true" />
              Участники
            </span>
            <h2>Кто на сцене</h2>
            <p>{describeParticipantText(form.participantsText, characters)}</p>
          </section>
          <section className={styles.sideBlock}>
            <span className={styles.kicker}>
              <Bot size={15} aria-hidden="true" />
              AI
            </span>
            <h2>Ассистент сцены</h2>
            <p>
              {selectedRoleCharacter
                ? `Игрок сейчас привязан к персонажу: ${formatStoryEntityRef(selectedRoleCharacter)}.`
                : selectedRoleMode.summary}
            </p>
          </section>
        </aside>
      </main>
    );
  }

  function handleFormSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void handleSaveScene();
  }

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

function DeleteSceneDialog({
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

function SceneReferenceChecklist({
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

function ActorControllerControls({
  characters,
  onChange,
  playerRoleEntityId,
  playerRoleMode,
}: {
  readonly characters: readonly CharacterEntity[];
  readonly onChange: (character: CharacterEntity, controller: 'ai-personal' | 'player') => void;
  readonly playerRoleEntityId: string | null;
  readonly playerRoleMode: SceneRoleMode;
}): JSX.Element | null {
  if (characters.length === 0) {
    return null;
  }

  return (
    <div aria-label="Контроллеры участников" className={styles.actorControllers} role="group">
      {characters.map((character) => {
        const formattedRef = formatStoryEntityRef(character);
        const isPlayerControlled =
          playerRoleMode === 'character' && playerRoleEntityId === character.id;

        return (
          <div className={styles.actorControllerRow} key={character.id}>
            <strong>{formattedRef}</strong>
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
            </div>
          </div>
        );
      })}
    </div>
  );
}

function SceneSummary({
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

function SummaryRow({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <div className={styles.summaryRow}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function SceneInlineProposal({
  change,
  onChangeStatus,
}: {
  readonly change: SceneProfileProposalChange;
  readonly onChangeStatus: (changeId: string, accepted: boolean) => void;
}): JSX.Element {
  return (
    <div className={styles.inlineProposal}>
      <div>
        <strong>AI предлагает</strong>
        <p>{change.displayNextValue ?? change.nextValue ?? 'пусто'}</p>
        {change.validationError ? (
          <StatusChip dotLabel={change.validationError} role="alert" tone="warning">
            {change.validationError}
          </StatusChip>
        ) : null}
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

function SceneProfileProposalPreview({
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
    <section aria-label="Предложенные правки сцены" className={styles.proposal} role="region">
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
            <div className={styles.proposalDiff}>
              <p className={styles.proposalBefore}>
                <span>Было</span>
                {change.displayPreviousValue ?? change.previousValue ?? 'пусто'}
              </p>
              <p className={styles.proposalAfter}>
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

function createSceneForm(
  session: StorySceneSession,
  characters: readonly CharacterEntity[] = [],
): StorySceneForm {
  return {
    ...deriveStoryScenePreparationDraft(session, characters),
    title: session.title,
  };
}

function createAssistantProfile({
  characters,
  form,
  locations,
  project,
  sceneId,
}: {
  readonly characters: readonly CharacterEntity[];
  readonly form: StorySceneForm;
  readonly locations: readonly LocationEntity[];
  readonly project: StoryProject;
  readonly sceneId: string;
}): StorySceneAssistantProfile {
  const playerRoleCharacter =
    form.playerRoleEntityId === null
      ? null
      : (characters.find((character) => character.id === form.playerRoleEntityId) ?? null);

  return {
    entityReferenceDirectory: formatStoryEntityReferenceDirectory([...characters, ...locations]),
    location: form.location,
    npcAgentsText: form.npcAgentsText,
    openingSituation: form.openingSituation,
    participantsText: form.participantsText,
    playerRoleRefSlug: playerRoleCharacter?.refSlug ?? null,
    playerRoleInstructions: form.playerRoleInstructions,
    playerRoleLabel: form.playerRoleLabel,
    playerRoleMode: form.playerRoleMode,
    possibleDevelopmentsText: form.possibleDevelopmentsText,
    projectTitle: project.title,
    sceneId,
    softLengthNote: form.softLengthNote,
    softLengthValue: form.softLengthValue,
    title: form.title,
    availableCharacters: characters.map((character) => ({
      label: character.label,
      refSlug: character.refSlug,
      summary: character.summary,
    })),
    availableLocations: locations.map((location) => ({
      label: location.label,
      refSlug: location.refSlug,
      summary: location.summary,
    })),
  };
}

function renderValidationError(code: string | undefined): JSX.Element | null {
  if (!code) {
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

function updateSceneReferenceText(value: string, refSlug: string, selected: boolean): string {
  const references = parseStorySceneTextList(value).filter((item) => item !== refSlug);

  if (!selected) {
    return references.join('\n');
  }

  return [...references, refSlug].join('\n');
}

function isSceneReferenceSelected(value: string, entity: CharacterEntity): boolean {
  const references = parseStorySceneTextList(value);

  return (
    references.includes(entity.refSlug) ||
    references.includes(entity.id) ||
    references.includes(entity.label)
  );
}

function getSelectedParticipantCharacters(
  participantsText: string,
  characters: readonly CharacterEntity[],
): CharacterEntity[] {
  const charactersById = new Map(characters.map((character) => [character.id, character]));
  const charactersByRefSlug = new Map(
    characters.map((character) => [character.refSlug, character]),
  );
  const charactersByLabel = new Map(characters.map((character) => [character.label, character]));
  const selectedCharacters: CharacterEntity[] = [];
  const selectedIds = new Set<string>();

  for (const reference of parseStorySceneTextList(participantsText)) {
    const character =
      charactersByRefSlug.get(reference) ??
      charactersById.get(reference) ??
      charactersByLabel.get(reference);

    if (character === undefined || selectedIds.has(character.id)) {
      continue;
    }

    selectedIds.add(character.id);
    selectedCharacters.push(character);
  }

  return selectedCharacters;
}

function describeParticipantText(
  participantsText: string,
  characters: readonly CharacterEntity[],
): string {
  const namesById = new Map(
    characters.map((character) => [character.id, formatStoryEntityRef(character)]),
  );
  const namesByRefSlug = new Map(
    characters.map((character) => [character.refSlug, formatStoryEntityRef(character)]),
  );
  const participants = parseStorySceneTextList(participantsText).map(
    (item) => namesByRefSlug.get(item) ?? namesById.get(item) ?? unknownStoryEntityReferenceLabel,
  );

  return participants.length > 0 ? participants.join(', ') : 'Участники пока не заданы.';
}

function describeScenePhase(phase: string): string {
  switch (phase) {
    case 'completed':
      return 'Завершена';
    case 'playing':
      return 'Идет';
    case 'ready':
      return 'Готова';
    default:
      return 'Черновик';
  }
}

function getStoryScenePhase(session: StorySceneSession | null): string {
  const story = getStorySettings(session);

  return typeof story?.phase === 'string' ? story.phase : 'draft';
}

function isStorySceneSession(session: StorySceneSession): boolean {
  const story = getStorySettings(session);

  return story?.sessionKind === 'scene';
}

function getStorySettings(session: StorySceneSession | null): Record<string, unknown> | null {
  const settings = session?.settings;

  if (!isRecord(settings) || !isRecord(settings.story)) {
    return null;
  }

  return settings.story;
}

function createSceneAssistantChatKey(sceneId: string): string {
  const normalized = sceneId
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');

  return `story-scene-${normalized || 'scene'}`;
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }

  return fallback;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
