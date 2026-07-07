import { useState, type JSX } from 'react';
import { Bot, X } from 'lucide-react';
import type { JsonValue } from '@shared/ipc';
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
import { StoryCharacterSceneSetupChat } from './StoryCharacterSceneSetupChat';
import type { StoryCharacterSceneSetupProfile } from './story-character-scene-setup-assistant-prompt';
import type { CharacterSceneSetupPatchToolCall } from './story-character-scene-setup-assistant-tools';
import { applyCharacterSceneSetupPatch } from './story-character-scene-setup-proposals';
import styles from './StoryCharacterScreen.module.css';
import type { CharacterEntity, StoryProject } from './story-scene-screen-model';

function toPromptAttributeRecord(value: JsonValue): Record<string, JsonValue> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return {};
  }

  // value сужен до JSON-объекта; readonly-index-сигнатура JsonValue не совпадает с мутабельным
  // Record по типам, поэтому приводим явно (промпт только читает атрибуты).
  return value as Record<string, JsonValue>;
}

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
  project,
  projectId,
  sceneEntityIds,
  sceneId,
}: StorySceneActorSetupDialogProps): JSX.Element {
  const [goals, setGoals] = useState(goalsText);
  const [pose, setPose] = useState(position.pose);
  const [conditions, setConditions] = useState(conditionsText);
  const [initiative, setInitiative] = useState<StoryInitiativeScale>(initiativeProp);
  const [voice, setVoice] = useState<StoryVoiceScale>(voiceProp);
  const [boundaries, setBoundaries] = useState(boundariesText);
  // Кнопка «AI» открывает ЧАТ С САМИМ ПЕРСОНАЖЕМ (отыгрыш со скоупом знаний как у НПС + данные
  // подготовки сцены), а не панель соавтора — восстановление после Ф7c-сноса по запросу автора
  // (2026-07-07). Чат рендерится ВНУТРИ этой модалки, поэтому лежит над её бэкдропом (регресс
  // z-index был из-за глобальной панели соавтора под модалкой).
  const [assistantOpen, setAssistantOpen] = useState(false);

  const formattedRef = formatStoryEntityRef(character);

  // Дедуп-ключ сессии чата на связку сцена+актёр (переживает переоткрытие диалога).
  const assistantChatKey = `story-scene-${sceneId}-actor-${character.id}`
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/gu, '-');

  // Живой срез полей диалога → профиль подготовки для промпта персонажа. Пересобирается на каждый
  // рендер, чтобы чат видел актуальные цели/позу/состояние (persistSetupSystemPrompt читает ref).
  const assistantProfile: StoryCharacterSceneSetupProfile = {
    characterAttributes: toPromptAttributeRecord(character.attributes),
    characterLabel: character.label,
    characterName: character.name ?? character.label,
    characterRefSlug: character.refSlug,
    characterSummary: character.summary,
    conditionsText: conditions,
    goalsText: goals,
    location,
    openingSituation,
    positionPose: pose,
    projectTitle: project.title,
    // Пер-сценовые ручки актёра (c8d8916f): границы + человекочитаемые инициатива/многословность,
    // чтобы персонаж в чате знал ВСЕ данные своей подготовки, а не только цели/позу/состояние.
    boundariesText: boundaries,
    initiativeLabel:
      STORY_ACTOR_INITIATIVE_OPTIONS.find((option) => option.value === initiative)?.label ?? initiative,
    voiceLabel: STORY_ACTOR_VOICE_OPTIONS.find((option) => option.value === voice)?.label ?? voice,
  };

  // Персонаж предложил правку подготовки (patch-tool) — применяем в поля диалога
  // (цели/поза/состояние/границы).
  function handleAssistantProposal(toolCall: CharacterSceneSetupPatchToolCall): void {
    const next = applyCharacterSceneSetupPatch(
      { boundariesText: boundaries, conditionsText: conditions, goalsText: goals, pose },
      toolCall.patch,
    );

    setGoals(next.goalsText);
    setConditions(next.conditionsText);
    setPose(next.pose);
    setBoundaries(next.boundariesText);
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
            <IconButton
              aria-expanded={assistantOpen}
              aria-pressed={assistantOpen}
              label="Чат с персонажем"
              onClick={() => setAssistantOpen((open) => !open)}
            >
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
      {assistantOpen ? (
        <div className={styles.actorSetupAssistantLayer}>
          <StoryCharacterSceneSetupChat
            chatKey={assistantChatKey}
            entityId={character.id}
            onClose={() => setAssistantOpen(false)}
            onProposal={handleAssistantProposal}
            profile={assistantProfile}
            project={project}
            projectId={projectId}
            sceneEntityIds={sceneEntityIds}
            sceneId={sceneId}
          />
        </div>
      ) : null}
    </>
  );
}
