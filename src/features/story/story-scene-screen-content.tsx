import { type FormEvent, type JSX } from 'react';
import { Bot, Eye, Play } from 'lucide-react';
import { type StoryScenePreparationValidationErrors } from '@features/projects/story-scene-preparation-model';
import { formatStoryEntityRef } from '@shared/story-entity-refs';
import { Button, TextInput } from '@shared/ui';
import styles from './StoryCharacterScreen.module.css';
import { buildStorySceneAgentClarityRows } from './story-scene-agent-clarity-model';
import {
  describeParticipantText,
  getSelectedParticipantCharacters,
  roleModeOptions,
  type CharacterAgent,
  type CharacterEntity,
  type LocationEntity,
  type SceneRoleMode,
} from './story-scene-screen-model';
import {
  ActorControllerControls,
  SceneInlineProposal,
  SceneProfileProposalPreview,
  SceneReferenceChecklist,
  SceneSummary,
  SceneValidationError,
} from './story-scene-screen-ui';
import type {
  SceneProfileProposal,
  SceneProposalField,
  StorySceneForm,
} from './story-scene-proposals';

export type StorySceneScreenLoadStatus =
  | 'error'
  | 'loaded'
  | 'loading'
  | 'not-found'
  | 'template-required';

type StorySceneScreenContentProps = {
  readonly agents: readonly CharacterAgent[];
  readonly characters: readonly CharacterEntity[];
  readonly form: StorySceneForm | null;
  readonly isEditable: boolean;
  readonly loadStatus: StorySceneScreenLoadStatus;
  readonly locations: readonly LocationEntity[];
  readonly onActorControllerChange: (
    character: CharacterEntity,
    controller: 'ai-personal' | 'player',
  ) => void;
  readonly onAllProposalChangesStatus: (accepted: boolean) => void;
  readonly onClearValidationError: (field: keyof StoryScenePreparationValidationErrors) => void;
  readonly onFormSubmit: () => void;
  readonly onNpcAgentReferenceChange: (refSlug: string, selected: boolean) => void;
  readonly onOpenScene?: ((sceneId: string) => Promise<void> | void) | undefined;
  readonly onParticipantReferenceChange: (refSlug: string, selected: boolean) => void;
  readonly onProposalChangeStatus: (changeId: string, accepted: boolean) => void;
  readonly onRoleCharacterChange: (characterId: string) => void;
  readonly onRoleModeChange: (playerRoleMode: SceneRoleMode) => void;
  readonly onUpdateForm: (patch: Partial<StorySceneForm>) => void;
  readonly proposal: SceneProfileProposal | null;
  readonly sceneId: string;
  readonly scenePhase: string;
  readonly validationErrors: StoryScenePreparationValidationErrors;
};

export function StorySceneScreenContent({
  agents,
  characters,
  form,
  isEditable,
  loadStatus,
  locations,
  onActorControllerChange,
  onAllProposalChangesStatus,
  onClearValidationError,
  onFormSubmit,
  onNpcAgentReferenceChange,
  onOpenScene,
  onParticipantReferenceChange,
  onProposalChangeStatus,
  onRoleCharacterChange,
  onRoleModeChange,
  onUpdateForm,
  proposal,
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
    characterAgents: agents,
    characters,
    npcAgentsText: form.npcAgentsText,
    participantsText: form.participantsText,
    playerRoleEntityId: form.playerRoleEntityId,
    playerRoleMode: form.playerRoleMode,
  });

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

  function renderInlineProposal(field: SceneProposalField): JSX.Element | null {
    const change = proposal?.changes.find((item) => item.field === field);

    if (change === undefined) {
      return null;
    }

    return <SceneInlineProposal change={change} onChangeStatus={onProposalChangeStatus} />;
  }

  function handleFormSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    onFormSubmit();
  }

  return (
    <main className={styles.layout}>
      <form aria-label="Форма сцены" className={styles.form} onSubmit={handleFormSubmit}>
        {proposal !== null ? (
          <SceneProfileProposalPreview
            onAllChangesStatus={onAllProposalChangesStatus}
            onChangeStatus={onProposalChangeStatus}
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
              onChange={(event) => onUpdateForm({ title: event.currentTarget.value })}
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
                  onUpdateForm({ location: event.currentTarget.value });
                  onClearValidationError('location');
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
              <SceneValidationError code={validationErrors.location} />
              {renderInlineProposal('location')}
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
              {renderInlineProposal('softLengthValue')}
            </label>
          </div>
          <label className={styles.field}>
            <span>Заметка по длине</span>
            <TextInput
              aria-label="Заметка по длине"
              onChange={(event) => onUpdateForm({ softLengthNote: event.currentTarget.value })}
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
              onToggle={onParticipantReferenceChange}
              selectedText={form.participantsText}
            />
            <SceneValidationError code={validationErrors.participantsText} />
            {renderInlineProposal('participantsText')}
          </div>
          <ActorControllerControls
            agentRows={agentRows}
            characters={selectedParticipantCharacters}
            onChange={onActorControllerChange}
            playerRoleEntityId={form.playerRoleEntityId}
            playerRoleMode={form.playerRoleMode}
          />
          <div className={styles.field}>
            <span>Дополнительные AI-персонажи</span>
            <p>
              Участники с контроллером AI уже действуют как AI-персонажи сцены. Этот список
              добавляет персонажей в AI-состав сцены; отдельные модели для персонажей здесь не
              выбираются.
            </p>
            <SceneReferenceChecklist
              aria-label="Дополнительные AI-персонажи"
              emptyLabel="Сначала добавьте персонажей в проект."
              items={characters}
              labelPrefix="AI-персонаж"
              onToggle={onNpcAgentReferenceChange}
              selectedText={form.npcAgentsText}
            />
            <SceneValidationError code={validationErrors.npcAgentsText} />
            {renderInlineProposal('npcAgentsText')}
          </div>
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
            {renderInlineProposal('openingSituation')}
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
                onChange={(event) => onRoleModeChange(event.currentTarget.value as SceneRoleMode)}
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
                onChange={(event) => onRoleCharacterChange(event.currentTarget.value)}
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
              onChange={(event) => onUpdateForm({ playerRoleLabel: event.currentTarget.value })}
              value={form.playerRoleLabel}
            />
            {renderInlineProposal('playerRoleLabel')}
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
