import type { StoryScenePreparation } from '@shared/story-settings';
import {
  storyInitiativeScaleValues,
  storyVoiceScaleValues,
  type StoryInitiativeScale,
  type StoryVoiceScale,
} from '@shared/story-scene-settings';

export type { StoryAgenticInputSplit } from '@shared/story-agentic-input';

export type StoryAgenticActor = {
  readonly entityId: string;
  readonly controller: 'player' | 'ai-personal';
  readonly roleLabel: string;
  readonly instructions: string;
  // Per-scene оркестрационные ручки актёра (переехали с удалённой карточки персонажа-агента).
  readonly initiative: StoryInitiativeScale;
  readonly voice: StoryVoiceScale;
  readonly boundaries: readonly string[];
};

/**
 * Чтение актёров сцены из подготовки. После v2 (см. `00plans/story-turn-loop-v2-plan.md`) это
 * единственное, что осталось от старого agentic-модуля: планировщик/композитор/character-agent-пасс
 * снесены вместе со старым ходом, а актёрский парсинг переиспользует пайплайн v2.
 */
export function hasStoryAgenticActors(sceneSetup: StoryScenePreparation): boolean {
  return readStoryAgenticActors(sceneSetup).length > 0;
}

/**
 * Есть ли в сцене хотя бы один НПС-актёр (`ai-personal`) — тот, кто МОЖЕТ инициировать действие сам.
 * B4/А1: ambient-ход (сцена сама) имеет смысл только при наличии такого НПС; сцена из одного игрока
 * агентна (`hasStoryAgenticActors` = true), но двигать её ambient-ходом некому.
 */
export function hasStoryAiPersonalActors(sceneSetup: StoryScenePreparation): boolean {
  return readStoryAgenticActors(sceneSetup).some((actor) => actor.controller === 'ai-personal');
}

export function readStoryAgenticActors(sceneSetup: StoryScenePreparation): StoryAgenticActor[] {
  const actors = (sceneSetup as { readonly actors?: unknown }).actors;

  if (!Array.isArray(actors)) {
    return [];
  }

  return actors
    .map((actor) => normalizeStoryAgenticActor(actor))
    .filter((actor): actor is StoryAgenticActor => actor !== null);
}

function normalizeStoryAgenticActor(value: unknown): StoryAgenticActor | null {
  if (!isRecord(value)) {
    return null;
  }

  const entityId = getString(value.entityId);
  const controller = value.controller;

  if (entityId.length === 0 || (controller !== 'player' && controller !== 'ai-personal')) {
    return null;
  }

  return {
    entityId,
    controller,
    roleLabel: getString(value.roleLabel),
    instructions: getString(value.instructions),
    initiative: readInitiative(value.initiative),
    voice: readVoice(value.voice),
    boundaries: readStringList(value.boundaries),
  };
}

function getString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function readInitiative(value: unknown): StoryInitiativeScale {
  return typeof value === 'string' &&
    (storyInitiativeScaleValues as readonly string[]).includes(value)
    ? (value as StoryInitiativeScale)
    : 'med';
}

function readVoice(value: unknown): StoryVoiceScale {
  return typeof value === 'string' && (storyVoiceScaleValues as readonly string[]).includes(value)
    ? (value as StoryVoiceScale)
    : 'natural';
}

function readStringList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return [
    ...new Set(
      value.map((item) => (typeof item === 'string' ? item.trim() : '')).filter(Boolean),
    ),
  ];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
