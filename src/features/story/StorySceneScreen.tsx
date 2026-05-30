import { useEffect, useMemo, useState, type FormEvent, type JSX } from 'react';
import { ArrowLeft, Bot, Check, Eye, Play, Save, ScrollText, X } from 'lucide-react';
import { selectActiveOverlay, useUiStore } from '@app/state';
import {
  buildStoryScenePreparationPayload,
  deriveStoryScenePreparationDraft,
  parseStorySceneTextList,
  validateStoryScenePreparationDraft,
  type StoryScenePreparationDraft,
  type StoryScenePreparationValidationErrors,
} from '@features/projects/story-scene-preparation-model';
import type { IpcResponse } from '@shared/ipc';
import { Button, IconButton, StatusChip, TextInput } from '@shared/ui';
import {
  StorySceneAssistantDrawer,
  type StorySceneAssistantProfile,
} from './StorySceneAssistantDrawer';
import styles from './StoryCharacterScreen.module.css';
import type { SceneProfilePatchToolCall } from './story-scene-assistant-tools';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
type StorySceneSession = NonNullable<IpcResponse<'sessions:get'>>;
type CharacterEntity = IpcResponse<'storyCodex:listEntities'>[number];
type LocationEntity = IpcResponse<'storyCodex:listEntities'>[number];
type CharacterAgent = IpcResponse<'storyCharacterAgents:list'>[number];
type LoadStatus = 'error' | 'loaded' | 'loading' | 'not-found' | 'template-required';
type SaveStatus = 'error' | 'idle' | 'saved' | 'saving';
type SceneRoleMode = StoryScenePreparationDraft['playerRoleMode'];

type StorySceneScreenProps = {
  readonly onBackToProject: () => Promise<void> | void;
  readonly onOpenScene?: ((sceneId: string) => Promise<void> | void) | undefined;
  readonly projectId: string;
  readonly sceneId: string;
};

type StorySceneForm = StoryScenePreparationDraft & {
  readonly title: string;
};

type SceneProfileProposal = {
  readonly changes: readonly SceneProfileProposalChange[];
  readonly summary: string;
};

type SceneProfileProposalChange = {
  readonly field: SceneProposalField;
  readonly id: string;
  readonly label: string;
  readonly nextValue: string | null;
  readonly previousValue: string | null;
};

type SceneProposalField =
  | 'location'
  | 'npcAgentsText'
  | 'openingSituation'
  | 'participantsText'
  | 'playerRoleEntityId'
  | 'playerRoleInstructions'
  | 'playerRoleLabel'
  | 'playerRoleMode'
  | 'possibleDevelopmentsText'
  | 'softLengthNote'
  | 'softLengthValue'
  | 'title';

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
  const [form, setForm] = useState<StorySceneForm | null>(null);
  const [locations, setLocations] = useState<readonly LocationEntity[]>([]);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [project, setProject] = useState<StoryProject | null>(null);
  const [proposal, setProposal] = useState<SceneProfileProposal | null>(null);
  const [saveErrorMessage, setSaveErrorMessage] = useState('');
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [session, setSession] = useState<StorySceneSession | null>(null);
  const [validationErrors, setValidationErrors] =
    useState<StoryScenePreparationValidationErrors>({});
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
        setForm(createSceneForm(loadedSession));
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

  function updateForm(patch: Partial<StorySceneForm>): void {
    setForm((current) => (current === null ? current : { ...current, ...patch }));
    setSaveErrorMessage('');
    setSaveStatus('idle');
  }

  function updateRoleMode(playerRoleMode: SceneRoleMode): void {
    const option = roleModeOptions.find((item) => item.id === playerRoleMode) ?? roleModeOptions[0]!;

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
      await ensureSelectedCharacterAgentsEnabled({
        agents,
        projectId,
        selectedEntityIds: (buildStoryScenePreparationPayload(form).npcAgents ?? []).map(
          (agent) => agent.entityId,
        ),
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

    const nextErrors = requireValid ? validateStoryScenePreparationDraft(form) : {};

    setValidationErrors(nextErrors);

    if (Object.keys(nextErrors).length > 0) {
      setSaveErrorMessage('Заполните обязательные поля сцены.');
      setSaveStatus('error');
      return null;
    }

    setSaveErrorMessage('');
    setSaveStatus('saving');

    try {
      const preparation = buildStoryScenePreparationPayload(form);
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
      setForm(createSceneForm(savedSession));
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

    const nextProposal = createSceneProfileProposal(toolCall, form);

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

      if (change !== undefined && accepted) {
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
        setForm((currentForm) =>
          currentForm === null
            ? currentForm
            : currentProposal.changes.reduce(applySceneProposalChange, currentForm),
        );
        setSaveErrorMessage('');
        setSaveStatus('idle');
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
                Подготовка сцены закрыта. Роль игрока во время сцены меняется на экране самой
                сцены.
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
                <TextInput
                  aria-label="Место сцены"
                  list="story-scene-locations"
                  onChange={(event) => {
                    updateForm({ location: event.currentTarget.value });
                    clearValidationError('location');
                  }}
                  value={form.location}
                />
                <datalist id="story-scene-locations">
                  {locations.map((location) => (
                    <option key={location.id} value={location.label} />
                  ))}
                </datalist>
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
            <label className={styles.field}>
              <span>Участники</span>
              <textarea
                aria-label="Участники сцены"
                onChange={(event) => {
                  updateForm({ participantsText: event.currentTarget.value });
                  clearValidationError('participantsText');
                }}
                rows={4}
                value={form.participantsText}
              />
              {renderValidationError(validationErrors.participantsText)}
              {renderInlineProposal('participantsText')}
            </label>
            <label className={styles.field}>
              <span>AI-агенты NPC</span>
              <textarea
                aria-label="AI-агенты NPC"
                onChange={(event) => updateForm({ npcAgentsText: event.currentTarget.value })}
                rows={3}
                value={form.npcAgentsText}
              />
              {renderInlineProposal('npcAgentsText')}
            </label>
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
              <p>
                Роль задается для этой сцены. Ее можно будет изменить позже уже по ходу сцены.
              </p>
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
                      {character.label}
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
                ? `Игрок сейчас привязан к персонажу: ${selectedRoleCharacter.label}.`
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
        <p>{change.nextValue ?? 'пусто'}</p>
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

function SceneProfileProposalPreview({
  onAllChangesStatus,
  onChangeStatus,
  proposal,
}: {
  readonly onAllChangesStatus: (accepted: boolean) => void;
  readonly onChangeStatus: (changeId: string, accepted: boolean) => void;
  readonly proposal: SceneProfileProposal;
}): JSX.Element {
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
                {change.previousValue ?? 'пусто'}
              </p>
              <p className={styles.proposalAfter}>
                <span>Стало</span>
                {change.nextValue ?? 'пусто'}
              </p>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function createSceneForm(session: StorySceneSession): StorySceneForm {
  return {
    ...deriveStoryScenePreparationDraft(session),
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
  return {
    location: form.location,
    npcAgentsText: form.npcAgentsText,
    openingSituation: form.openingSituation,
    participantsText: form.participantsText,
    playerRoleEntityId: form.playerRoleEntityId,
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
      id: character.id,
      label: character.label,
      summary: character.summary,
    })),
    availableLocations: locations.map((location) => ({
      id: location.id,
      label: location.label,
      summary: location.summary,
    })),
  };
}

function createSceneProfileProposal(
  toolCall: SceneProfilePatchToolCall,
  form: StorySceneForm,
): SceneProfileProposal | null {
  const changes: SceneProfileProposalChange[] = [];
  const patch = toolCall.patch;

  addProposalChange(changes, {
    field: 'title',
    label: 'Название',
    nextValue: patch.title,
    previousValue: form.title,
  });
  addProposalChange(changes, {
    field: 'location',
    label: 'Место',
    nextValue: patch.location,
    previousValue: form.location,
  });
  addProposalChange(changes, {
    field: 'participantsText',
    label: 'Участники',
    nextValue: patch.participantsText,
    previousValue: form.participantsText,
  });
  addProposalChange(changes, {
    field: 'npcAgentsText',
    label: 'AI-агенты NPC',
    nextValue: patch.npcAgentsText,
    previousValue: form.npcAgentsText,
  });
  addProposalChange(changes, {
    field: 'openingSituation',
    label: 'Стартовая ситуация',
    nextValue: patch.openingSituation,
    previousValue: form.openingSituation,
  });
  addProposalChange(changes, {
    field: 'possibleDevelopmentsText',
    label: 'Возможные развития',
    nextValue: patch.possibleDevelopmentsText,
    previousValue: form.possibleDevelopmentsText,
  });
  addProposalChange(changes, {
    field: 'softLengthValue',
    label: 'Мягкая длина',
    nextValue: patch.softLengthValue,
    previousValue: form.softLengthValue,
  });
  addProposalChange(changes, {
    field: 'softLengthNote',
    label: 'Заметка по длине',
    nextValue: patch.softLengthNote,
    previousValue: form.softLengthNote,
  });
  addProposalChange(changes, {
    field: 'playerRoleMode',
    label: 'Режим роли',
    nextValue: patch.playerRoleMode,
    previousValue: form.playerRoleMode,
  });
  addProposalChange(changes, {
    field: 'playerRoleEntityId',
    label: 'Персонаж игрока',
    nextValue: patch.playerRoleEntityId,
    previousValue: form.playerRoleEntityId,
  });
  addProposalChange(changes, {
    field: 'playerRoleLabel',
    label: 'Название роли',
    nextValue: patch.playerRoleLabel,
    previousValue: form.playerRoleLabel,
  });
  addProposalChange(changes, {
    field: 'playerRoleInstructions',
    label: 'Инструкции роли',
    nextValue: patch.playerRoleInstructions,
    previousValue: form.playerRoleInstructions,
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
  changes: SceneProfileProposalChange[],
  {
    field,
    label,
    nextValue,
    previousValue,
  }: {
    readonly field: SceneProposalField;
    readonly label: string;
    readonly nextValue: string | null | undefined;
    readonly previousValue: string | null;
  },
): void {
  if (nextValue === undefined) {
    return;
  }

  const normalizedNext = nextValue === null ? null : nextValue.trim();
  const normalizedPrevious = previousValue === null ? null : previousValue.trim();

  if (normalizedNext === normalizedPrevious) {
    return;
  }

  changes.push({
    field,
    id: `${field}-${changes.length}`,
    label,
    nextValue: normalizedNext,
    previousValue: normalizedPrevious,
  });
}

function applySceneProposalChange(
  form: StorySceneForm,
  change: SceneProfileProposalChange,
): StorySceneForm {
  if (change.field === 'playerRoleEntityId') {
    return {
      ...form,
      playerRoleEntityId: change.nextValue === null || change.nextValue === '' ? null : change.nextValue,
    };
  }

  if (change.field === 'playerRoleMode') {
    const nextMode = normalizeRoleMode(change.nextValue);

    return nextMode === null ? form : { ...form, playerRoleMode: nextMode };
  }

  return {
    ...form,
    [change.field]: change.nextValue ?? '',
  };
}

function normalizeRoleMode(value: string | null): SceneRoleMode | null {
  if (value === 'character' || value === 'custom' || value === 'director' || value === 'observer') {
    return value;
  }

  return null;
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
        : 'Опишите стартовую ситуацию.';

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

function describeParticipantText(
  participantsText: string,
  characters: readonly CharacterEntity[],
): string {
  const namesById = new Map(characters.map((character) => [character.id, character.label]));
  const participants = parseStorySceneTextList(participantsText).map(
    (item) => namesById.get(item) ?? item,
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
