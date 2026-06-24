import type { IpcRequest, IpcResponse } from '@shared/ipc';
import { storyInitiativeScaleValues, type StoryInitiativeScale } from '@shared/story-character-agents';
import type {
  StorySceneChangeEntry,
  StorySceneCondition,
  StorySceneGoal,
  StoryScenePersistedPerceptionLogEntry,
  StoryScenePosition,
} from '@shared/story-state';
import type { GmSceneEdit } from './story-gm-panel-model';

/**
 * Pure view-model for the scene control panel («пульт сцены»). The dialog owns React state +
 * react-query; everything here is pure data shaping so it can be unit-tested in isolation.
 *
 * Writes go through the SAME `storyScenes:applyGmStateEdit` path as the GM panel (message-less
 * snapshot revision, merged like 9a/9b extract): presence/perception are encoded as `GmSceneEdit`
 * payloads. Initiative is a per-character orchestration knob (`storyCharacterAgents:update`), not
 * scene state — editing it affects the planner immediately, globally for the character.
 */

type LiveSceneState = IpcResponse<'storyScenes:getLiveSceneState'>;
type CharacterAgent = IpcResponse<'storyCharacterAgents:list'>[number];
type CharacterAgentConfig = IpcRequest<'storyCharacterAgents:update'>['config'];

export type SceneControlNpc = {
  readonly entityId: string;
  readonly label: string;
};

export type ScenePerceptionEntry = StoryScenePersistedPerceptionLogEntry;

export const STORY_INITIATIVE_SCALE_VALUES = storyInitiativeScaleValues;

export const STORY_INITIATIVE_OPTIONS: readonly {
  readonly value: StoryInitiativeScale;
  readonly label: string;
}[] = [
  { value: 'low', label: 'Низкая' },
  { value: 'med', label: 'Средняя' },
  { value: 'high', label: 'Высокая' },
];

// ── Presence ────────────────────────────────────────────────────────────────────────────────────

export function isSceneEntityPresent(present: readonly string[], entityId: string): boolean {
  return present.includes(entityId);
}

// Toggle a character in/out of the «в кадре» set, returning a GM edit that replaces the whole list.
export function buildScenePresenceEdit(
  present: readonly string[],
  entityId: string,
  shouldBePresent: boolean,
): GmSceneEdit {
  const without = present.filter((id) => id !== entityId);

  return { present: shouldBePresent ? [...without, entityId] : without };
}

// ── Initiative ──────────────────────────────────────────────────────────────────────────────────

export function findSceneAgent(
  agents: readonly CharacterAgent[],
  entityId: string,
): CharacterAgent | undefined {
  return agents.find((agent) => agent.entityId === entityId);
}

// Build the full character-agent config for an initiative change (the update channel takes the whole
// orchestration config, so we carry the other knobs through unchanged).
export function buildSceneInitiativeConfig(
  agent: CharacterAgent,
  initiative: StoryInitiativeScale,
): CharacterAgentConfig {
  return {
    enabled: agent.enabled,
    displayName: agent.displayName,
    initiative,
    voice: agent.voice,
    goals: [...agent.goals],
    boundaries: [...agent.boundaries],
  };
}

// ── Perception window (scene-private memory) ────────────────────────────────────────────────────

export function setScenePerceptionText(
  entries: readonly ScenePerceptionEntry[],
  index: number,
  text: string,
): ScenePerceptionEntry[] {
  return entries.map((entry, position) => (position === index ? { ...entry, text } : entry));
}

export function toggleScenePerceptionPin(
  entries: readonly ScenePerceptionEntry[],
  index: number,
): ScenePerceptionEntry[] {
  return entries.map((entry, position) =>
    position === index ? { ...entry, pinned: entry.pinned !== true } : entry,
  );
}

export function removeScenePerceptionEntry(
  entries: readonly ScenePerceptionEntry[],
  index: number,
): ScenePerceptionEntry[] {
  return entries.filter((_, position) => position !== index);
}

// Authoritatively rewrite the owner's perception window. Empty-text entries are dropped (the
// contract requires non-empty text), and pinned flags are preserved only when set.
export function buildScenePerceptionReplaceEdit(
  entityId: string,
  entries: readonly ScenePerceptionEntry[],
): GmSceneEdit {
  const cleaned = entries
    .map((entry) => ({
      turnIndex: entry.turnIndex,
      text: entry.text.trim(),
      ...(entry.pinned === true ? { pinned: true } : {}),
    }))
    .filter((entry) => entry.text.length > 0);

  return { perceptionReplace: { [entityId]: cleaned } };
}

export function scenePerceptionDraftDiffers(
  draft: readonly ScenePerceptionEntry[],
  saved: readonly ScenePerceptionEntry[],
): boolean {
  if (draft.length !== saved.length) {
    return true;
  }

  return draft.some((entry, index) => {
    const other = saved[index];

    return (
      other === undefined ||
      entry.turnIndex !== other.turnIndex ||
      entry.text.trim() !== other.text.trim() ||
      (entry.pinned === true) !== (other.pinned === true)
    );
  });
}

// ── Scene stage (add character / change location / change log) ────────────────────────────────────

export type SceneCodexOption = {
  readonly entityId: string;
  readonly label: string;
};

// Персонажи проекта, которых ещё нет в касте сцены — кандидаты на «добавить персонажа». Исключаем
// уже добавленных (actors) и роль игрока: их передают через excludeEntityIds.
export function selectAddableSceneCharacters(
  live: LiveSceneState,
  excludeEntityIds: readonly string[],
): SceneCodexOption[] {
  const inScene = new Set(excludeEntityIds);

  return live.entities
    .filter((entity) => entity.kindId === 'character' && !inScene.has(entity.entityId))
    .map((entity) => ({ entityId: entity.entityId, label: entity.label }));
}

// Локации кодекса для дропдауна смены локации.
export function selectSceneCodexLocations(live: LiveSceneState): SceneCodexOption[] {
  return live.entities
    .filter((entity) => entity.kindId === 'location')
    .map((entity) => ({ entityId: entity.entityId, label: entity.label }));
}

// Журнал изменений сцены, новые сверху (для показа в пульте).
export function selectSceneChangesNewestFirst(live: LiveSceneState): StorySceneChangeEntry[] {
  return [...live.sceneChanges].reverse();
}

export function formatSceneChangeLabel(entry: StorySceneChangeEntry): string {
  return `${entry.detail} · ход ${entry.turnIndex}`;
}

// ── State selectors ─────────────────────────────────────────────────────────────────────────────

export function selectSceneEntityPositions(
  live: LiveSceneState,
  entityId: string,
): StoryScenePosition[] {
  return live.positions.filter((position) => position.entityId === entityId);
}

export function selectSceneEntityConditions(
  live: LiveSceneState,
  entityId: string,
): StorySceneCondition[] {
  return [...(live.conditions[entityId] ?? [])];
}

// Снять ВСЕ состояния персонажа разом (ручная чистка накопившегося «зоопарка»): по clear-дельте на
// каждый текущий тег. Пустой список тегов → пустая дельта (мутация просто не меняет состояние).
export function buildSceneClearAllConditionsEdit(
  entityId: string,
  conditions: readonly StorySceneCondition[],
): GmSceneEdit {
  return {
    conditionDeltas: conditions.map((condition) => ({
      entityId,
      op: 'clear' as const,
      tag: condition.tag,
    })),
  };
}

export function selectSceneEntityGoals(live: LiveSceneState, entityId: string): StorySceneGoal[] {
  return [...(live.goals[entityId] ?? [])];
}

export function selectSceneEntityPerception(
  live: LiveSceneState,
  entityId: string,
): ScenePerceptionEntry[] {
  return [...(live.perceptionLog[entityId] ?? [])].map((entry) => ({ ...entry }));
}
