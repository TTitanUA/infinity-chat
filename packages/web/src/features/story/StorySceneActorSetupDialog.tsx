import { useState, type JSX } from 'react';
import { Bot, Sparkles, X } from 'lucide-react';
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
  StatusChip,
  TextInput,
} from '@shared/ui';
import type { StoryScenePreparationPositionDraft } from '@features/projects/story-scene-preparation-model';
import { StoryCharacterSceneSetupDrawer } from './StoryCharacterSceneSetupDrawer';
import type { StoryCharacterSceneSetupProfile } from './story-character-scene-setup-assistant-prompt';
import type { CharacterSceneSetupPatchToolCall } from './story-character-scene-setup-assistant-tools';
import {
  appendUniqueLines,
  applyCharacterSceneSetupPatch,
} from './story-character-scene-setup-proposals';
import styles from './StoryCharacterScreen.module.css';
import type { CharacterEntity, StoryProject } from './story-scene-screen-model';

export type StorySceneActorSetupValues = {
  readonly conditionsText: string;
  readonly goalsText: string;
  readonly position: StoryScenePreparationPositionDraft;
};

function toPromptAttributeRecord(attributes: unknown): Record<string, JsonValue> {
  return typeof attributes === 'object' && attributes !== null && !Array.isArray(attributes)
    ? (attributes as Record<string, JsonValue>)
    : {};
}

type DraftStatus = 'error' | 'idle' | 'loading';

export type StorySceneActorSetupDialogProps = {
  readonly character: CharacterEntity;
  readonly conditionsText: string;
  readonly goalsText: string;
  readonly location: string;
  readonly onClose: () => void;
  readonly onSave: (values: StorySceneActorSetupValues) => void;
  readonly openingSituation: string;
  readonly position: StoryScenePreparationPositionDraft;
  readonly project: StoryProject;
  readonly projectId: string;
  readonly sceneId: string;
};

export function StorySceneActorSetupDialog({
  character,
  conditionsText,
  goalsText,
  location,
  onClose,
  onSave,
  openingSituation,
  position,
  project,
  projectId,
  sceneId,
}: StorySceneActorSetupDialogProps): JSX.Element {
  const [goals, setGoals] = useState(goalsText);
  const [where, setWhere] = useState(position.where);
  const [pose, setPose] = useState(position.pose);
  const [conditions, setConditions] = useState(conditionsText);
  const [draftStatus, setDraftStatus] = useState<DraftStatus>('idle');
  const [assistantOpen, setAssistantOpen] = useState(false);

  const formattedRef = formatStoryEntityRef(character);
  const assistantChatKey = `story-scene-${sceneId}-actor-${character.id}`
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/gu, '-');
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
    positionWhere: where,
    projectTitle: project.title,
  };

  async function handleDraftGoals(): Promise<void> {
    setDraftStatus('loading');

    try {
      const result = await window.infinity.storyScenes.draftInitialGoals({
        projectId,
        sessionId: sceneId,
        location,
        openingSituation,
        characters: [
          { entityId: character.id, label: character.label, summary: character.summary },
        ],
      });

      const draftedGoals = result.goalsByEntityId[character.id] ?? [];

      if (draftedGoals.length === 0) {
        setDraftStatus('error');
        return;
      }

      setGoals((current) => appendUniqueLines(current, draftedGoals));
      setDraftStatus('idle');
    } catch {
      setDraftStatus('error');
    }
  }

  function handleAssistantProposal(toolCall: CharacterSceneSetupPatchToolCall): void {
    const next = applyCharacterSceneSetupPatch(
      { conditionsText: conditions, goalsText: goals, pose, where },
      toolCall.patch,
    );

    setGoals(next.goalsText);
    setConditions(next.conditionsText);
    setWhere(next.where);
    setPose(next.pose);
  }

  function handleSave(): void {
    onSave({
      conditionsText: conditions,
      goalsText: goals,
      position: { where, pose },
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
              label="AI ассистент подготовки персонажа"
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
            <div className={styles.actorSetupActions}>
              <Button
                disabled={draftStatus === 'loading'}
                onClick={() => void handleDraftGoals()}
                type="button"
                variant="secondary"
              >
                <Sparkles size={15} aria-hidden="true" />
                {draftStatus === 'loading' ? 'Генерирую...' : 'Сгенерировать'}
              </Button>
              {draftStatus === 'error' ? (
                <StatusChip dotLabel="Не удалось сгенерировать" role="alert" tone="warning">
                  Не удалось сгенерировать
                </StatusChip>
              ) : null}
            </div>
          </label>

          <div className={styles.twoColumns}>
            <label className={styles.field}>
              <span>Позиция: где</span>
              <TextInput
                aria-label={`Где находится ${formattedRef}`}
                onChange={(event) => setWhere(event.currentTarget.value)}
                placeholder="напр.: у окна"
                value={where}
              />
            </label>
            <label className={styles.field}>
              <span>Позиция: поза</span>
              <TextInput
                aria-label={`Поза ${formattedRef}`}
                onChange={(event) => setPose(event.currentTarget.value)}
                placeholder="напр.: сидит, скрестив руки"
                value={pose}
              />
            </label>
          </div>

          <label className={styles.field}>
            <span>Состояние (теги)</span>
            <textarea
              aria-label={`Состояние ${formattedRef}`}
              className={styles.descriptionArea}
              onChange={(event) => setConditions(event.currentTarget.value)}
              placeholder="По тегу на строку: настроение, одежда, состояние (напр.: встревожен, в деловом костюме, лёгкая рана)"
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
          <StoryCharacterSceneSetupDrawer
            chatKey={assistantChatKey}
            entityId={character.id}
            onClose={() => setAssistantOpen(false)}
            onProposal={handleAssistantProposal}
            profile={assistantProfile}
            project={project}
            projectId={projectId}
            sceneId={sceneId}
          />
        </div>
      ) : null}
    </>
  );
}
