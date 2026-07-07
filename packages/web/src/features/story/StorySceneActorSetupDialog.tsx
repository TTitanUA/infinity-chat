import { useState, type JSX } from 'react';
import { Bot, X } from 'lucide-react';
import { formatStoryEntityRef } from '@shared/story-entity-refs';
import {
  Button,
  IconButton,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
  TextInput,
} from '@shared/ui';
import type { StoryInitiativeScale, StoryVoiceScale } from '@shared/story-scene-settings';
import type { StoryScenePreparationPositionDraft } from '@features/projects/story-scene-preparation-model';
import { useCopilotPanelController } from './copilot/copilot-panel-controller';
import styles from './StoryCharacterScreen.module.css';
import type { CharacterEntity, StoryProject } from './story-scene-screen-model';

export type StorySceneActorSetupValues = {
  readonly conditionsText: string;
  readonly goalsText: string;
  readonly position: StoryScenePreparationPositionDraft;
  readonly initiative: StoryInitiativeScale;
  readonly voice: StoryVoiceScale;
  readonly boundariesText: string;
};

const STORY_ACTOR_INITIATIVE_OPTIONS: readonly { readonly value: StoryInitiativeScale; readonly label: string }[] = [
  { value: 'low', label: 'Пассивная' },
  { value: 'med', label: 'Обычная' },
  { value: 'high', label: 'Активная' },
];

const STORY_ACTOR_VOICE_OPTIONS: readonly { readonly value: StoryVoiceScale; readonly label: string }[] = [
  { value: 'terse', label: 'Краткая' },
  { value: 'natural', label: 'Обычная' },
  { value: 'verbose', label: 'Развёрнутая' },
];

export type StorySceneActorSetupDialogProps = {
  readonly character: CharacterEntity;
  readonly conditionsText: string;
  readonly goalsText: string;
  readonly initiative: StoryInitiativeScale;
  readonly voice: StoryVoiceScale;
  readonly boundariesText: string;
  readonly location: string;
  readonly onClose: () => void;
  readonly onSave: (values: StorySceneActorSetupValues) => void;
  readonly openingSituation: string;
  readonly position: StoryScenePreparationPositionDraft;
  readonly project: StoryProject;
  readonly projectId: string;
  readonly sceneEntityIds: readonly string[];
  readonly sceneId: string;
};

export function StorySceneActorSetupDialog({
  character,
  conditionsText,
  goalsText,
  initiative: initiativeProp,
  voice: voiceProp,
  boundariesText,
  location,
  onClose,
  onSave,
  openingSituation,
  position,
}: StorySceneActorSetupDialogProps): JSX.Element {
  const openCopilotPanel = useCopilotPanelController((state) => state.open);
  const [goals, setGoals] = useState(goalsText);
  const [pose, setPose] = useState(position.pose);
  const [conditions, setConditions] = useState(conditionsText);
  const [initiative, setInitiative] = useState<StoryInitiativeScale>(initiativeProp);
  const [voice, setVoice] = useState<StoryVoiceScale>(voiceProp);
  const [boundaries, setBoundaries] = useState(boundariesText);

  const formattedRef = formatStoryEntityRef(character);

  // Ф7c: AI-подготовка актёра теперь идёт через панель соавтора (scene.patch с actors[entityId]) —
  // не синхронный tool-call в этот диалог. Правки актёра применяются как отдельное предложение автору
  // (в панели), а не подхватываются здесь автоматически; автор перечитывает поля диалога после апрува.
  // Место/опенинг сцены — в промпт как контекст, чтобы диспетчер надёжнее нашёл нужную сцену среди
  // возможных нескольких черновиков (явного sceneId панель-контроллер не принимает — см. её тип).
  function handleOpenCopilot(): void {
    const sceneContext = [location, openingSituation].filter((part) => part.trim().length > 0);

    openCopilotPanel({
      threadTitle: `Актёр: ${formattedRef}`,
      prompt: [
        `Помоги с подготовкой персонажа «${formattedRef}» в сцене: задай цели, позу и состояние на старт.`,
        ...(sceneContext.length > 0 ? [`Сцена: ${sceneContext.join('. ')}.`] : []),
        '',
      ].join(' '),
    });
  }

  function handleSave(): void {
    onSave({
      conditionsText: conditions,
      goalsText: goals,
      position: { pose },
      initiative,
      voice,
      boundariesText: boundaries,
    });
    onClose();
  }

  return (
    <>
      <ModalBackdrop>
      <ModalDialog labelledBy="story-actor-setup-title">
        <ModalHeader
          closeLabel="Закрыть"
          onClose={onClose}
          title={`Подготовка: ${formattedRef}`}
          titleId="story-actor-setup-title"
        />
        <ModalBody>
          <div className={styles.actorSetupActions}>
            <p className={styles.message}>
              Цели и стартовое состояние этого персонажа на сцену. Состояние посеется на старте и
              дальше эволюционирует по ходу игры.
            </p>
            <IconButton label="Соавтор" onClick={handleOpenCopilot}>
              <Bot size={17} aria-hidden="true" />
            </IconButton>
          </div>

          <label className={styles.field}>
            <span>Цели на сцену</span>
            <textarea
              aria-label={`Цели на сцену ${formattedRef}`}
              className={styles.descriptionArea}
              onChange={(event) => setGoals(event.currentTarget.value)}
              placeholder="По одной цели на строку (напр.: разговорить героя)"
              rows={4}
              value={goals}
            />
          </label>

          <div className={styles.actorSetupScales}>
            <label className={styles.field}>
              <span>Инициатива в сцене</span>
              <select
                aria-label={`Инициатива ${formattedRef}`}
                onChange={(event) => setInitiative(event.currentTarget.value as StoryInitiativeScale)}
                value={initiative}
              >
                {STORY_ACTOR_INITIATIVE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>

            <label className={styles.field}>
              <span>Многословность реплик</span>
              <select
                aria-label={`Многословность ${formattedRef}`}
                onChange={(event) => setVoice(event.currentTarget.value as StoryVoiceScale)}
                value={voice}
              >
                {STORY_ACTOR_VOICE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className={styles.field}>
            <span>Границы на сцену</span>
            <textarea
              aria-label={`Границы на сцену ${formattedRef}`}
              className={styles.descriptionArea}
              onChange={(event) => setBoundaries(event.currentTarget.value)}
              placeholder="По одному табу на строку (напр.: не раскрывать своё прошлое)"
              rows={3}
              value={boundaries}
            />
          </label>

          <label className={styles.field}>
            <span>Поза / расположение в сцене</span>
            <TextInput
              aria-label={`Поза ${formattedRef}`}
              onChange={(event) => setPose(event.currentTarget.value)}
              placeholder="напр.: сидит у окна, скрестив руки"
              value={pose}
            />
          </label>

          <label className={styles.field}>
            <span>Состояние (теги)</span>
            <textarea
              aria-label={`Состояние ${formattedRef}`}
              className={styles.descriptionArea}
              onChange={(event) => setConditions(event.currentTarget.value)}
              placeholder="Теги через ; (напр.: встревожен; в деловом костюме; лёгкая рана)"
              rows={3}
              value={conditions}
            />
          </label>
        </ModalBody>
        <ModalFooter>
          <Button onClick={onClose} type="button" variant="ghost">
            <X size={16} aria-hidden="true" />
            Отмена
          </Button>
          <Button onClick={handleSave} type="button" variant="primary">
            Сохранить
          </Button>
        </ModalFooter>
      </ModalDialog>
      </ModalBackdrop>
    </>
  );
}
