import { Pin, PinOff, Plus, RotateCcw, Save, Trash2 } from 'lucide-react';
import { useState, type JSX } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import type { StoryInitiativeScale, StoryVoiceScale } from '@shared/story-scene-settings';
import {
  Badge,
  Button,
  EmptyState,
  IconButton,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
  SegmentedControl,
  StatusChip,
  TextInput,
} from '@shared/ui';
import {
  gmAddConditionEdit,
  gmAddGoalEdit,
  gmClearConditionEdit,
  gmCloseGoalEdit,
  gmSetPositionEdit,
  type GmSceneEdit,
} from './story-gm-panel-model';
import {
  buildSceneClearAllConditionsEdit,
  buildSceneConcealedPresenceEdit,
  buildScenePerceptionReplaceEdit,
  buildScenePresenceEdit,
  formatSceneChangeLabel,
  isSceneEntityConcealed,
  isSceneEntityPresent,
  removeScenePerceptionEntry,
  scenePerceptionDraftDiffers,
  selectAddableSceneCharacters,
  selectSceneChangesNewestFirst,
  selectSceneCodexLocations,
  selectSceneEntityConditions,
  selectSceneEntityGoals,
  selectSceneEntityPerception,
  selectSceneEntityPositions,
  setScenePerceptionText,
  toggleScenePerceptionPin,
  STORY_SCENE_ACTOR_INITIATIVE_OPTIONS,
  STORY_SCENE_ACTOR_VOICE_OPTIONS,
  type SceneCodexOption,
  type SceneControlNpc,
  type ScenePerceptionEntry,
} from './story-scene-control-model';
import styles from './StorySceneControlDialog.module.css';

type LiveSceneState = IpcResponse<'storyScenes:getLiveSceneState'>;
type MemoryItem = IpcResponse<'memory:listProjectMemory'>[number];

const TITLE_ID = 'story-scene-control-title';

const liveKey = (sessionId: string): readonly unknown[] => ['story-scene-control-live', sessionId];
const memoryKey = (projectId: string, sessionId: string): readonly unknown[] => [
  'story-scene-control-memory',
  projectId,
  sessionId,
];

type SceneControlTab = 'characters' | 'scene';

export function StorySceneControlDialog({
  npcs,
  onCastChanged,
  onClose,
  playerRoleEntityId = null,
  projectId,
  sessionId,
}: {
  readonly npcs: readonly SceneControlNpc[];
  // Каст сцены сменился (добавлен персонаж) — отдаём обновлённую сессию наверх, чтобы список
  // управляемых персонажей (samplingNpcs живёт из настроек сессии) не остался протухшим.
  readonly onCastChanged?:
    | ((session: IpcResponse<'storyScenes:addSceneCharacter'>['session']) => void)
    | undefined;
  readonly onClose: () => void;
  readonly playerRoleEntityId?: string | null;
  readonly projectId: string;
  readonly sessionId: string;
}): JSX.Element {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<SceneControlTab>('characters');
  const [selectedEntityId, setSelectedEntityId] = useState<string>(npcs[0]?.entityId ?? '');

  const selected = npcs.find((npc) => npc.entityId === selectedEntityId) ?? npcs[0];
  const activeEntityId = selected?.entityId ?? '';

  const liveStateQuery = useQuery({
    queryFn: () => window.infinity.storyScenes.getLiveSceneState({ projectId, sessionId }),
    queryKey: liveKey(sessionId),
  });
  const memoryQuery = useQuery({
    queryFn: () => window.infinity.memory.listProjectMemory({ projectId, sessionId }),
    queryKey: memoryKey(projectId, sessionId),
  });

  const editMutation = useMutation({
    mutationFn: (edit: GmSceneEdit) =>
      window.infinity.storyScenes.applyGmStateEdit({
        projectId,
        sessionId,
        ...(edit.present === undefined ? {} : { present: [...edit.present] }),
        ...(edit.concealedPresent === undefined
          ? {}
          : { concealedPresent: [...edit.concealedPresent] }),
        ...(edit.positions === undefined ? {} : { positions: [...edit.positions] }),
        ...(edit.conditionDeltas === undefined ? {} : { conditionDeltas: [...edit.conditionDeltas] }),
        ...(edit.goalDeltas === undefined ? {} : { goalDeltas: [...edit.goalDeltas] }),
        ...(edit.perceptionReplace === undefined
          ? {}
          : {
              perceptionReplace: Object.fromEntries(
                Object.entries(edit.perceptionReplace).map(([id, entries]) => [
                  id,
                  entries.map((entry) => ({ ...entry })),
                ]),
              ),
            }),
      }),
    onSuccess: (next) => {
      queryClient.setQueryData(liveKey(sessionId), next);
    },
  });
  const changeLocationMutation = useMutation({
    mutationFn: (location: string) =>
      window.infinity.storyScenes.changeSceneLocation({ projectId, sessionId, location }),
    onSuccess: (next) => {
      queryClient.setQueryData(liveKey(sessionId), next);
    },
  });
  const addCharacterMutation = useMutation({
    mutationFn: (entityId: string) =>
      window.infinity.storyScenes.addSceneCharacter({ projectId, sessionId, entityId }),
    onSuccess: (result, entityId) => {
      queryClient.setQueryData(liveKey(sessionId), result.live);
      // Каст сцены живёт в настройках сессии — отдаём свежую сессию наверх. Родитель обновляет и
      // sessionOverride (откуда пересчитывается список управляемых), и кэш сессии, иначе новый
      // персонаж «висел» бы в сцене невидимым.
      onCastChanged?.(result.session);
      // Сразу выделяем добавленного персонажа в списке.
      setSelectedEntityId(entityId);
    },
  });
  const tuningMutation = useMutation({
    mutationFn: (vars: { initiative: StoryInitiativeScale; voice: StoryVoiceScale }) =>
      window.infinity.storyScenes.updateSceneActorTuning({
        entityId: activeEntityId,
        initiative: vars.initiative,
        projectId,
        sessionId,
        voice: vars.voice,
      }),
    // Инициатива/голос живут в настройках сессии (sceneSetup.actors), как и каст — та же ниточка
    // onCastChanged обновляет sessionOverride наверху, откуда samplingNpcs пересчитает новые значения.
    onSuccess: (session) => onCastChanged?.(session),
  });
  const memoryUpdateMutation = useMutation({
    mutationFn: (input: IpcRequest<'memory:update'>) => window.infinity.memory.update(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: memoryKey(projectId, sessionId) });
    },
  });
  const memoryDeleteMutation = useMutation({
    mutationFn: (id: string) => window.infinity.memory.delete({ id }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: memoryKey(projectId, sessionId) });
    },
  });

  const live = liveStateQuery.data ?? null;
  const busy = editMutation.isPending;

  return (
    <ModalBackdrop>
      <ModalDialog className={styles.dialog} labelledBy={TITLE_ID}>
        <ModalHeader
          closeLabel="Закрыть"
          onClose={onClose}
          title="Пульт сцены"
          titleId={TITLE_ID}
        />
        <ModalBody className={styles.body}>
          <div className={styles.tabs}>
            <SegmentedControl
              ariaLabel="Раздел пульта сцены"
              onSelect={(id) => setTab(id as SceneControlTab)}
              segments={[
                { id: 'characters', label: 'Персонажи' },
                { id: 'scene', label: 'Сцена' },
              ]}
              selectedId={tab}
            />
          </div>

          {tab === 'scene' ? (
            liveStateQuery.isPending ? (
              <p className={styles.emptyNote}>Загрузка состояния сцены…</p>
            ) : liveStateQuery.isError || live === null ? (
              <StatusChip dotLabel="Ошибка" role="alert" tone="warning">
                Не удалось загрузить состояние сцены.
              </StatusChip>
            ) : live.snapshotId === null ? (
              <EmptyState
                description="Локация и мировое время появятся после первого хода — сыграйте ход, затем вернитесь."
                title="Сцена ещё не начата"
              />
            ) : (
              <SceneStageSection
                busy={changeLocationMutation.isPending}
                error={changeLocationMutation.isError ? 'Не удалось сменить локацию.' : null}
                live={live}
                onChangeLocation={(location) => changeLocationMutation.mutate(location)}
              />
            )
          ) : (
            <div className={styles.layout}>
              <nav aria-label="Персонажи сцены" className={styles.npcList}>
                {npcs.map((npc) => {
                  const present = live !== null && isSceneEntityPresent(live.present, npc.entityId);

                  return (
                    <button
                      aria-pressed={npc.entityId === activeEntityId}
                      className={styles.npcButton}
                      data-active={npc.entityId === activeEntityId}
                      key={npc.entityId}
                      onClick={() => setSelectedEntityId(npc.entityId)}
                      type="button"
                    >
                      <span className={styles.npcLabel}>{npc.label}</span>
                      <span className={styles.npcMeta} data-present={present}>
                        {present ? 'в кадре' : 'вне сцены'}
                      </span>
                    </button>
                  );
                })}

                {npcs.length === 0 ? (
                  <p className={styles.emptyNote}>В сцене пока нет управляемых персонажей.</p>
                ) : null}

                {live !== null && live.snapshotId !== null ? (
                  <AddCharacterControl
                    busy={addCharacterMutation.isPending}
                    error={addCharacterMutation.isError ? 'Не удалось добавить персонажа.' : null}
                    onAdd={(entityId) => addCharacterMutation.mutate(entityId)}
                    options={selectAddableSceneCharacters(live, [
                      ...npcs.map((npc) => npc.entityId),
                      ...(playerRoleEntityId === null ? [] : [playerRoleEntityId]),
                    ])}
                  />
                ) : null}
              </nav>

              <section aria-label={selected?.label ?? 'Персонаж'} className={styles.detail}>
                {selected === undefined ? (
                  <EmptyState
                    description="Добавьте персонажа в сцену через «+» слева, чтобы управлять им."
                    title="Нет выбранного персонажа"
                  />
                ) : (
                  <>
                    <h3 className={styles.detailTitle}>{selected.label}</h3>

                    {liveStateQuery.isPending ? (
                      <p className={styles.emptyNote}>Загрузка состояния сцены…</p>
                    ) : liveStateQuery.isError || live === null ? (
                      <StatusChip dotLabel="Ошибка" role="alert" tone="warning">
                        Не удалось загрузить состояние сцены.
                      </StatusChip>
                    ) : live.snapshotId === null ? (
                      <p className={styles.emptyNote}>
                        Состояние сцены появится после первого хода — сыграйте ход, затем вернитесь.
                      </p>
                    ) : (
                      <>
                        {editMutation.isError ? (
                          <StatusChip dotLabel="Ошибка" role="alert" tone="warning">
                            Не удалось применить правку состояния.
                          </StatusChip>
                        ) : null}

                        <PresenceSection
                          busy={busy}
                          entityId={activeEntityId}
                          live={live}
                          onApply={(edit) => editMutation.mutate(edit)}
                        />

                        <BehaviorSection
                          busy={tuningMutation.isPending}
                          error={tuningMutation.isError}
                          initiative={selected.initiative}
                          key={`behavior:${activeEntityId}`}
                          onApply={(next) => tuningMutation.mutate(next)}
                          voice={selected.voice}
                        />

                        <PositionSection
                          busy={busy}
                          entityId={activeEntityId}
                          key={`position:${activeEntityId}`}
                          live={live}
                          onApply={(edit) => editMutation.mutate(edit)}
                        />

                        <ConditionSection
                          busy={busy}
                          entityId={activeEntityId}
                          key={`condition:${activeEntityId}`}
                          live={live}
                          onApply={(edit) => editMutation.mutate(edit)}
                        />

                        <GoalSection
                          busy={busy}
                          entityId={activeEntityId}
                          key={`goal:${activeEntityId}`}
                          live={live}
                          onApply={(edit) => editMutation.mutate(edit)}
                        />

                        <ScenePerceptionSection
                          busy={busy}
                          entityId={activeEntityId}
                          initialEntries={selectSceneEntityPerception(live, activeEntityId)}
                          key={`perception:${activeEntityId}:${live.snapshotId}`}
                          onApply={(edit) => editMutation.mutate(edit)}
                        />

                        <DurableMemorySection
                          busy={memoryUpdateMutation.isPending || memoryDeleteMutation.isPending}
                          items={memoryQuery.data ?? []}
                          onDelete={(id) => memoryDeleteMutation.mutate(id)}
                          onTogglePin={(item) =>
                            memoryUpdateMutation.mutate({ id: item.id, pinned: !item.pinned })
                          }
                        />
                      </>
                    )}
                  </>
                )}
              </section>
            </div>
          )}
        </ModalBody>
        <ModalFooter>
          <Button onClick={onClose} variant="secondary">
            Готово
          </Button>
        </ModalFooter>
      </ModalDialog>
    </ModalBackdrop>
  );
}

// Вкладка «Сцена»: управление самой сценой (локация + мировое время + журнал изменений). Состав
// персонажей сюда НЕ входит — он на вкладке «Персонажи».
function SceneStageSection({
  busy,
  error,
  live,
  onChangeLocation,
}: {
  readonly busy: boolean;
  readonly error: string | null;
  readonly live: LiveSceneState;
  readonly onChangeLocation: (location: string) => void;
}): JSX.Element {
  const locations = selectSceneCodexLocations(live);
  const changes = selectSceneChangesNewestFirst(live);
  const [locationDraft, setLocationDraft] = useState(live.location);

  const trimmedLocation = locationDraft.trim();
  const canChangeLocation =
    trimmedLocation.length > 0 && trimmedLocation !== live.location && !busy;

  return (
    <section className={styles.stageSection}>
      <h4 className={styles.sectionTitle}>Локация</h4>
      <p className={styles.hint}>Текущая: {live.location || '—'}</p>
      <div className={styles.form}>
        {locations.length > 0 ? (
          <select
            aria-label="Локация из кодекса"
            className={styles.stageSelect}
            disabled={busy}
            onChange={(event) => {
              if (event.target.value.length > 0) {
                setLocationDraft(event.target.value);
              }
            }}
            value=""
          >
            <option value="">Из кодекса…</option>
            {locations.map((location) => (
              <option key={location.entityId} value={location.label}>
                {location.label}
              </option>
            ))}
          </select>
        ) : null}
        <TextInput
          aria-label="Новая локация"
          onChange={(event) => setLocationDraft(event.target.value)}
          placeholder="Где теперь происходит сцена"
          value={locationDraft}
        />
        <Button disabled={!canChangeLocation} onClick={() => onChangeLocation(trimmedLocation)}>
          Сменить
        </Button>
      </div>

      {error ? (
        <StatusChip dotLabel="Ошибка" role="alert" tone="warning">
          {error}
        </StatusChip>
      ) : null}

      <h4 className={styles.sectionTitle}>Мировое время</h4>
      <p className={styles.hint}>
        Текущее: {live.timeBlock?.trim() ? live.timeBlock : '—'}
      </p>
      <p className={styles.hint}>
        Внутримировое время суток сцены. Меняется автоматически по ходу повествования (наступил
        вечер, прошло несколько часов).
      </p>

      {changes.length > 0 ? (
        <>
          <h4 className={styles.sectionTitle}>Журнал изменений сцены</h4>
          <ul className={styles.list}>
            {changes.map((entry, index) => (
              <li className={styles.emptyNote} key={`${entry.turnIndex}:${index}`}>
                {formatSceneChangeLabel(entry)}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}

// Добавление персонажа в сцену — живёт в самом списке имён (вкладка «Персонажи»), внизу навигации.
function AddCharacterControl({
  busy,
  error,
  onAdd,
  options,
}: {
  readonly busy: boolean;
  readonly error: string | null;
  readonly onAdd: (entityId: string) => void;
  readonly options: readonly SceneCodexOption[];
}): JSX.Element {
  const [characterToAdd, setCharacterToAdd] = useState('');

  return (
    <div className={styles.addCharacter}>
      {options.length === 0 ? (
        <p className={styles.emptyNote}>Все персонажи проекта уже в сцене.</p>
      ) : (
        <div className={styles.addCharacterRow}>
          <select
            aria-label="Персонаж для добавления"
            className={styles.addCharacterSelect}
            disabled={busy}
            onChange={(event) => setCharacterToAdd(event.target.value)}
            value={characterToAdd}
          >
            <option value="">Добавить персонажа…</option>
            {options.map((character) => (
              <option key={character.entityId} value={character.entityId}>
                {character.label}
              </option>
            ))}
          </select>
          <IconButton
            disabled={busy || characterToAdd.length === 0}
            label="Добавить персонажа в сцену"
            onClick={() => {
              onAdd(characterToAdd);
              setCharacterToAdd('');
            }}
          >
            <Plus aria-hidden="true" size={16} />
          </IconButton>
        </div>
      )}
      {error ? (
        <StatusChip dotLabel="Ошибка" role="alert" tone="warning">
          {error}
        </StatusChip>
      ) : null}
    </div>
  );
}

function PresenceSection({
  busy,
  entityId,
  live,
  onApply,
}: {
  readonly busy: boolean;
  readonly entityId: string;
  readonly live: LiveSceneState;
  readonly onApply: (edit: GmSceneEdit) => void;
}): JSX.Element {
  const present = isSceneEntityPresent(live.present, entityId);
  const concealed = isSceneEntityConcealed(live.concealedPresent, entityId);

  return (
    <section className={styles.section}>
      <h4 className={styles.sectionTitle}>Присутствие</h4>
      <label className={styles.presenceRow}>
        <input
          checked={present}
          disabled={busy}
          onChange={(event) =>
            onApply(
              buildScenePresenceEdit(
                live.present,
                live.concealedPresent,
                entityId,
                event.target.checked,
              ),
            )
          }
          type="checkbox"
        />
        В кадре (участвует в сцене)
      </label>
      <p className={styles.hint}>
        Ручной контрол поверх OOC-присутствия: уберите галочку, чтобы персонаж не реагировал, пока вы
        не вернёте его.
      </p>
      {present ? (
        <label className={styles.presenceRow}>
          <input
            checked={concealed}
            disabled={busy}
            onChange={(event) =>
              onApply(
                buildSceneConcealedPresenceEdit(
                  live.concealedPresent,
                  entityId,
                  event.target.checked,
                ),
              )
            }
            type="checkbox"
          />
          Скрыт (подслушивает)
        </label>
      ) : null}
      {present ? (
        <p className={styles.hint}>
          Персонаж физически в сцене, но не обнаружен: слышит происходящее, но открытые НПС о нём не
          знают, пока его не раскроют.
        </p>
      ) : null}
    </section>
  );
}

// Оркестрационные ручки хода — initiative/voice патчат sceneSetup.actors (не live-снапшот), поэтому
// эффект виден со СЛЕДУЮЩЕГО хода, а не мгновенно в текущем состоянии сцены.
function BehaviorSection({
  busy,
  error,
  initiative,
  onApply,
  voice,
}: {
  readonly busy: boolean;
  readonly error: boolean;
  readonly initiative: StoryInitiativeScale;
  readonly onApply: (next: { initiative: StoryInitiativeScale; voice: StoryVoiceScale }) => void;
  readonly voice: StoryVoiceScale;
}): JSX.Element {
  const initiativeSegments = STORY_SCENE_ACTOR_INITIATIVE_OPTIONS.map((option) => ({
    disabled: busy,
    id: option.value,
    label: option.label,
  }));
  const voiceSegments = STORY_SCENE_ACTOR_VOICE_OPTIONS.map((option) => ({
    disabled: busy,
    id: option.value,
    label: option.label,
  }));

  return (
    <section className={styles.section}>
      <h4 className={styles.sectionTitle}>Инициатива и голос</h4>
      <div className={styles.form}>
        <span className={styles.hint}>Инициатива</span>
        <SegmentedControl
          ariaLabel="Инициатива"
          onSelect={(id) => onApply({ initiative: id as StoryInitiativeScale, voice })}
          segments={initiativeSegments}
          selectedId={initiative}
        />
      </div>
      <div className={styles.form}>
        <span className={styles.hint}>Многословность</span>
        <SegmentedControl
          ariaLabel="Многословность"
          onSelect={(id) => onApply({ initiative, voice: id as StoryVoiceScale })}
          segments={voiceSegments}
          selectedId={voice}
        />
      </div>
      <p className={styles.hint}>
        Влияет на то, как охотно НПС берёт слово и насколько длинно отвечает. Применяется со
        следующего хода.
      </p>
      {error ? (
        <StatusChip dotLabel="Ошибка" role="alert" tone="warning">
          Не удалось применить инициативу/голос.
        </StatusChip>
      ) : null}
    </section>
  );
}

function PositionSection({
  busy,
  entityId,
  live,
  onApply,
}: {
  readonly busy: boolean;
  readonly entityId: string;
  readonly live: LiveSceneState;
  readonly onApply: (edit: GmSceneEdit) => void;
}): JSX.Element {
  const positions = selectSceneEntityPositions(live, entityId);
  const current = positions[0];
  const [pose, setPose] = useState(current?.pose ?? '');
  const canSubmit = pose.trim().length > 0 && !busy;

  return (
    <section className={styles.section}>
      <h4 className={styles.sectionTitle}>Поза / расположение</h4>
      <div className={styles.form}>
        <TextInput
          aria-label="Поза"
          onChange={(event) => setPose(event.target.value)}
          placeholder="Поза (например, сидит у окна)"
          value={pose}
        />
        <Button disabled={!canSubmit} onClick={() => onApply(gmSetPositionEdit(entityId, pose))}>
          Задать
        </Button>
      </div>
    </section>
  );
}

function ConditionSection({
  busy,
  entityId,
  live,
  onApply,
}: {
  readonly busy: boolean;
  readonly entityId: string;
  readonly live: LiveSceneState;
  readonly onApply: (edit: GmSceneEdit) => void;
}): JSX.Element {
  const conditions = selectSceneEntityConditions(live, entityId);
  const [tag, setTag] = useState('');
  const [severity, setSeverity] = useState('');
  const canSubmit = tag.trim().length > 0 && !busy;

  return (
    <section className={styles.section}>
      <div className={styles.sectionHeader}>
        <h4 className={styles.sectionTitle}>Состояние</h4>
        {conditions.length > 0 ? (
          <Button
            disabled={busy}
            onClick={() => onApply(buildSceneClearAllConditionsEdit(entityId, conditions))}
            variant="ghost"
          >
            Снять все
          </Button>
        ) : null}
      </div>
      <ul className={styles.list}>
        {conditions.map((condition) => (
          <li className={styles.row} key={condition.tag}>
            <span className={styles.rowBody}>
              {condition.tag}
              {condition.severity ? ` (${condition.severity})` : ''}
            </span>
            <Button
              disabled={busy}
              onClick={() => onApply(gmClearConditionEdit(entityId, condition.tag))}
              variant="ghost"
            >
              Снять
            </Button>
          </li>
        ))}
        {conditions.length === 0 ? <li className={styles.emptyNote}>Нет состояний.</li> : null}
      </ul>
      <div className={styles.form}>
        <TextInput
          aria-label="Тег состояния"
          onChange={(event) => setTag(event.target.value)}
          placeholder="Состояние (ранен, испуган…)"
          value={tag}
        />
        <TextInput
          aria-label="Степень"
          onChange={(event) => setSeverity(event.target.value)}
          placeholder="Степень (необязательно)"
          value={severity}
        />
        <Button
          disabled={!canSubmit}
          onClick={() => {
            onApply(gmAddConditionEdit(entityId, tag, severity));
            setTag('');
            setSeverity('');
          }}
        >
          Добавить
        </Button>
      </div>
    </section>
  );
}

function GoalSection({
  busy,
  entityId,
  live,
  onApply,
}: {
  readonly busy: boolean;
  readonly entityId: string;
  readonly live: LiveSceneState;
  readonly onApply: (edit: GmSceneEdit) => void;
}): JSX.Element {
  const goals = selectSceneEntityGoals(live, entityId);
  const [text, setText] = useState('');
  const canSubmit = text.trim().length > 0 && !busy;

  return (
    <section className={styles.section}>
      <h4 className={styles.sectionTitle}>Цели в сцене</h4>
      <ul className={styles.list}>
        {goals.map((goal) => (
          <li className={styles.row} key={goal.id}>
            <span className={styles.rowBody}>
              {goal.text}
              {goal.status === 'active' ? '' : ` [${goal.status}]`}
            </span>
            <Button disabled={busy} onClick={() => onApply(gmCloseGoalEdit(entityId, goal.id))} variant="ghost">
              Закрыть
            </Button>
          </li>
        ))}
        {goals.length === 0 ? <li className={styles.emptyNote}>Нет целей.</li> : null}
      </ul>
      <div className={styles.form}>
        <TextInput
          aria-label="Новая цель"
          onChange={(event) => setText(event.target.value)}
          placeholder="Цель персонажа в сцене"
          value={text}
        />
        <Button
          disabled={!canSubmit}
          onClick={() => {
            onApply(gmAddGoalEdit(entityId, text));
            setText('');
          }}
        >
          Добавить
        </Button>
      </div>
    </section>
  );
}

function ScenePerceptionSection({
  busy,
  entityId,
  initialEntries,
  onApply,
}: {
  readonly busy: boolean;
  readonly entityId: string;
  readonly initialEntries: readonly ScenePerceptionEntry[];
  readonly onApply: (edit: GmSceneEdit) => void;
}): JSX.Element {
  const [draft, setDraft] = useState<ScenePerceptionEntry[]>(() =>
    initialEntries.map((entry) => ({ ...entry })),
  );
  const dirty = scenePerceptionDraftDiffers(draft, initialEntries);

  return (
    <section className={styles.section}>
      <h4 className={styles.sectionTitle}>Память сцены (восприятие)</h4>
      <p className={styles.hint}>
        Что персонаж подметил в этой сцене. Правьте, удаляйте или закрепляйте записи — закреплённые не
        вытесняются из окна.
      </p>
      <ul className={styles.list}>
        {draft.map((entry, index) => (
          <li className={styles.perceptionEntry} key={`${index}:${entry.turnIndex}`}>
            <textarea
              aria-label={`Запись восприятия ${index + 1}`}
              className={styles.perceptionText}
              disabled={busy}
              onChange={(event) => setDraft(setScenePerceptionText(draft, index, event.target.value))}
              value={entry.text}
            />
            <div className={styles.perceptionMeta}>
              <span className={styles.hint}>ход {entry.turnIndex}</span>
              <div className={styles.perceptionActions}>
                <IconButton
                  label={entry.pinned === true ? 'Открепить' : 'Закрепить'}
                  onClick={() => setDraft(toggleScenePerceptionPin(draft, index))}
                >
                  {entry.pinned === true ? (
                    <PinOff aria-hidden="true" size={15} />
                  ) : (
                    <Pin aria-hidden="true" size={15} />
                  )}
                </IconButton>
                <IconButton
                  label="Удалить запись"
                  onClick={() => setDraft(removeScenePerceptionEntry(draft, index))}
                >
                  <Trash2 aria-hidden="true" size={15} />
                </IconButton>
              </div>
            </div>
          </li>
        ))}
        {draft.length === 0 ? <li className={styles.emptyNote}>Окно восприятия пусто.</li> : null}
      </ul>
      <div className={styles.saveRow}>
        <Button
          onClick={() => setDraft([...draft, { pinned: true, text: '', turnIndex: 0 }])}
          variant="ghost"
        >
          <Plus aria-hidden="true" size={15} />
          Добавить запись
        </Button>
        <Button
          disabled={!dirty || busy}
          onClick={() => onApply(buildScenePerceptionReplaceEdit(entityId, draft))}
        >
          <Save aria-hidden="true" size={15} />
          Сохранить память
        </Button>
        <Button
          disabled={!dirty || busy}
          onClick={() => setDraft(initialEntries.map((entry) => ({ ...entry })))}
          variant="ghost"
        >
          <RotateCcw aria-hidden="true" size={15} />
          Сбросить
        </Button>
      </div>
    </section>
  );
}

function DurableMemorySection({
  busy,
  items,
  onDelete,
  onTogglePin,
}: {
  readonly busy: boolean;
  readonly items: readonly MemoryItem[];
  readonly onDelete: (id: string) => void;
  readonly onTogglePin: (item: MemoryItem) => void;
}): JSX.Element {
  return (
    <section className={styles.section}>
      <h4 className={styles.sectionTitle}>Долговременная память сессии</h4>
      <p className={styles.hint}>
        Записи памяти сессии: закрепляйте важные или убирайте лишние. Память не привязана к одному
        персонажу.
      </p>
      <ul className={styles.list}>
        {items.map((item) => (
          <li className={styles.row} key={item.id}>
            <span className={styles.rowBody}>
              {item.pinned ? (
                <Badge tone="info">пин</Badge>
              ) : null}{' '}
              {item.content}
            </span>
            <div className={styles.perceptionActions}>
              <IconButton
                disabled={busy}
                label={item.pinned ? 'Открепить' : 'Закрепить'}
                onClick={() => onTogglePin(item)}
              >
                {item.pinned ? <PinOff aria-hidden="true" size={15} /> : <Pin aria-hidden="true" size={15} />}
              </IconButton>
              <IconButton disabled={busy} label="Удалить запись памяти" onClick={() => onDelete(item.id)}>
                <Trash2 aria-hidden="true" size={15} />
              </IconButton>
            </div>
          </li>
        ))}
        {items.length === 0 ? <li className={styles.emptyNote}>Память сессии пуста.</li> : null}
      </ul>
    </section>
  );
}
