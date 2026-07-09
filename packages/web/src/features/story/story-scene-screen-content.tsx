import { type FormEvent, type JSX } from 'react';
import { Bot, Eye, Play } from 'lucide-react';
import {
  evaluateStoryScenePreparationReadiness,
  type StoryScenePreparationDraft,
  type StoryScenePreparationValidationErrors,
} from '@features/projects/story-scene-preparation-model';
import { formatStoryEntityRef } from '@shared/story-entity-refs';
import { Button, TextInput } from '@shared/ui';
import styles from './StoryCharacterScreen.module.css';
import { buildStorySceneAgentClarityRows } from './story-scene-agent-clarity-model';
import {
  describeParticipantText,
  getSelectedParticipantCharacters,
  roleModeOptions,
  type CharacterEntity,
  type LocationEntity,
} from './story-scene-screen-model';
import {
  ActorControllerControls,
  SceneReadinessChecklist,
  SceneReferenceChecklist,
  SceneSummary,
  SceneValidationError,
} from './story-scene-screen-ui';

// Ф7c: снесённый story-scene-proposals.ts (diff предложений drawer'а) держал этот тип рядом со
// схемой формы — единственный оставшийся потребитель типа переносит его сюда же.
export type StorySceneForm = StoryScenePreparationDraft & {
  readonly title: string;
};

export type StorySceneScreenLoadStatus =
  | 'error'
  | 'loaded'
  | 'loading'
  | 'not-found'
  | 'template-required';

type StorySceneScreenContentProps = {
  readonly characters: readonly CharacterEntity[];
  readonly form: StorySceneForm | null;
  readonly isEditable: boolean;
  readonly loadStatus: StorySceneScreenLoadStatus;
  readonly locations: readonly LocationEntity[];
  readonly onActorControllerChange: (
    character: CharacterEntity,
    controller: 'ai-personal' | 'player',
  ) => void;
  readonly onConfigureActor: (character: CharacterEntity) => void;
  readonly onClearValidationError: (field: keyof StoryScenePreparationValidationErrors) => void;
  readonly onFormSubmit: () => void;
  readonly onOpenScene?: ((sceneId: string) => Promise<void> | void) | undefined;
  readonly onParticipantReferenceChange: (refSlug: string, selected: boolean) => void;
  readonly onRoleCharacterChange: (characterId: string) => void;
  readonly onUpdateForm: (patch: Partial<StorySceneForm>) => void;
  readonly sceneId: string;
  readonly scenePhase: string;
  readonly validationErrors: StoryScenePreparationValidationErrors;
};

export function StorySceneScreenContent({
  characters,
  form,
  isEditable,
  loadStatus,
  locations,
  onActorControllerChange,
  onClearValidationError,
  onConfigureActor,
  onFormSubmit,
  onOpenScene,
  onParticipantReferenceChange,
  onRoleCharacterChange,
  onUpdateForm,
  sceneId,
  scenePhase,
  validationErrors,
}: StorySceneScreenContentProps): JSX.Element {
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

  const selectedRoleMode =
    roleModeOptions.find((option) => option.id === form.playerRoleMode) ?? roleModeOptions[0]!;
  const selectedRoleCharacter =
    form.playerRoleEntityId === null
      ? null
      : (characters.find((character) => character.id === form.playerRoleEntityId) ?? null);
  const selectedParticipantCharacters = getSelectedParticipantCharacters(
    form.participantsText,
    characters,
  );
  const agentRows = buildStorySceneAgentClarityRows({
    characters,
    participantsText: form.participantsText,
    playerRoleEntityId: form.playerRoleEntityId,
    playerRoleMode: form.playerRoleMode,
  });
  const readinessItems = evaluateStoryScenePreparationReadiness(form, characters);

  if (!isEditable) {
    // В эту ветку попадают ready/playing/completed (isEditable = только draft). Ready-сцена ещё
    // НЕ начата — «Сцена уже запущена» была бы ложью (ловилось со списка сцен: секция «Готовы к
    // игре» вела на этот заголовок); для неё честный текст про готовность, для остальных — прежний.
    const isReadyToPlay = scenePhase === 'ready';

    return (
      <main className={styles.layout}>
        <section className={styles.block}>
          <header>
            <h2>{isReadyToPlay ? 'Сцена готова к игре' : 'Сцена уже запущена'}</h2>
            <p>
              {isReadyToPlay
                ? 'Подготовка подтверждена и закрыта. Откройте сцену, чтобы начать игру — роль игрока меняется на экране самой сцены.'
                : 'Подготовка сцены закрыта. Роль игрока во время сцены меняется на экране самой сцены.'}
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

  // Back-compat: старые сцены могли хранить только свободный текст `location` без привязки к
  // сущности (locationEntityId === null) и без совпадения по имени с текущим списком локаций.
  // В этом случае показываем легаси-значение отдельным пунктом, чтобы оно не терялось молча.
  const hasLegacyLocationOption =
    form.locationEntityId === null &&
    form.location.trim().length > 0 &&
    !locations.some((location) => location.label === form.location);
  const LEGACY_LOCATION_OPTION_VALUE = '__legacy_location__';
  const locationSelectValue = hasLegacyLocationOption
    ? LEGACY_LOCATION_OPTION_VALUE
    : (form.locationEntityId ?? '');

  function handleFormSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    onFormSubmit();
  }

  return (
    <main className={styles.layout}>
      <form aria-label="Форма сцены" className={styles.form} onSubmit={handleFormSubmit}>
        <section className={styles.block}>
          <header>
            <h2>Карточка сцены</h2>
            <p>Название, место, участники и стартовая ситуация будущего игрового эпизода.</p>
          </header>
          <label className={styles.field}>
            <span>Название</span>
            <TextInput
              aria-label="Название сцены"
              onChange={(event) => onUpdateForm({ title: event.currentTarget.value })}
              value={form.title}
            />
          </label>
          <div className={styles.twoColumns}>
            <label className={styles.field}>
              <span>Место</span>
              <select
                aria-label="Место сцены"
                onChange={(event) => {
                  const pickedId = event.currentTarget.value;

                  if (pickedId === '' || pickedId === LEGACY_LOCATION_OPTION_VALUE) {
                    onUpdateForm({ location: '', locationEntityId: null });
                    onClearValidationError('location');
                    return;
                  }

                  const picked = locations.find((location) => location.id === pickedId);
                  onUpdateForm({
                    location: picked?.label ?? '',
                    locationEntityId: pickedId,
                  });
                  onClearValidationError('location');
                }}
                value={locationSelectValue}
              >
                <option value="">Не выбрано</option>
                {locations.map((location) => (
                  <option key={location.id} value={location.id}>
                    {formatStoryEntityRef(location)}
                  </option>
                ))}
                {hasLegacyLocationOption ? (
                  <option value={LEGACY_LOCATION_OPTION_VALUE}>{form.location}</option>
                ) : null}
              </select>
              <SceneValidationError code={validationErrors.location} />
            </label>
            <label className={styles.field}>
              <span>Мягкая длина</span>
              <TextInput
                aria-label="Мягкая длина сцены"
                min={0}
                onChange={(event) => onUpdateForm({ softLengthValue: event.currentTarget.value })}
                type="number"
                value={form.softLengthValue}
              />
            </label>
          </div>
          <label className={styles.field}>
            <span>Заметка по длине</span>
            <TextInput
              aria-label="Заметка по длине"
              onChange={(event) => onUpdateForm({ softLengthNote: event.currentTarget.value })}
              value={form.softLengthNote}
            />
          </label>
          <div className={styles.field}>
            <span>Участники</span>
            <SceneReferenceChecklist
              aria-label="Участники сцены"
              emptyLabel="Сначала добавьте персонажей в проект."
              items={characters}
              labelPrefix="Участник"
              onToggle={onParticipantReferenceChange}
              selectedText={form.participantsText}
            />
            <SceneValidationError code={validationErrors.participantsText} />
          </div>
          <ActorControllerControls
            agentRows={agentRows}
            characters={selectedParticipantCharacters}
            onChange={onActorControllerChange}
            onConfigureActor={onConfigureActor}
            playerRoleEntityId={form.playerRoleEntityId}
            playerRoleMode={form.playerRoleMode}
          />
          <label className={styles.field}>
            <span>Стартовая ситуация</span>
            <textarea
              aria-label="Стартовая ситуация"
              className={styles.descriptionArea}
              onChange={(event) => {
                onUpdateForm({ openingSituation: event.currentTarget.value });
                onClearValidationError('openingSituation');
              }}
              rows={8}
              value={form.openingSituation}
            />
            <SceneValidationError code={validationErrors.openingSituation} />
          </label>
          <label className={styles.field}>
            <span>Возможные развития</span>
            <textarea
              aria-label="Возможные развития"
              onChange={(event) =>
                onUpdateForm({ possibleDevelopmentsText: event.currentTarget.value })
              }
              rows={5}
              value={form.possibleDevelopmentsText}
            />
          </label>
        </section>

        <section className={styles.block}>
          <header>
            <h2>Роль игрока</h2>
            <p>Роль задается для этой сцены. Ее можно будет изменить позже уже по ходу сцены.</p>
          </header>
          <div className={styles.twoColumns}>
            <label className={styles.field}>
              <span>Персонаж игрока</span>
              <select
                aria-label="Персонаж игрока"
                onChange={(event) => onRoleCharacterChange(event.currentTarget.value)}
                value={form.playerRoleEntityId ?? ''}
              >
                <option value="">Без привязки (режиссёр)</option>
                {characters.map((character) => (
                  <option key={character.id} value={character.id}>
                    {formatStoryEntityRef(character)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className={styles.field}>
            <span>Название роли</span>
            <TextInput
              aria-label="Название роли игрока"
              onChange={(event) => onUpdateForm({ playerRoleLabel: event.currentTarget.value })}
              value={form.playerRoleLabel}
            />
          </label>
          <label className={styles.field}>
            <span>Инструкции роли</span>
            <textarea
              aria-label="Инструкции роли игрока"
              onChange={(event) =>
                onUpdateForm({ playerRoleInstructions: event.currentTarget.value })
              }
              rows={4}
              value={form.playerRoleInstructions}
            />
          </label>
        </section>
      </form>

      <aside aria-label="Сводка сцены" className={styles.sidebar}>
        <SceneReadinessChecklist items={readinessItems} />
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
