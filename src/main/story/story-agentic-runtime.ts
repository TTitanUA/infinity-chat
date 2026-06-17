import type { StoryScenePreparation } from '@shared/story-settings';

export type { StoryAgenticInputSplit } from '@shared/story-agentic-input';

export type StoryAgenticActor = {
  readonly entityId: string;
  readonly controller: 'player' | 'ai-personal';
  readonly roleLabel: string;
  readonly instructions: string;
};

/**
 * Чтение актёров сцены из подготовки. После v2 (см. `00plans/story-turn-loop-v2-plan.md`) это
 * единственное, что осталось от старого agentic-модуля: планировщик/композитор/character-agent-пасс
 * снесены вместе со старым ходом, а актёрский парсинг переиспользует пайплайн v2.
 */
export function hasStoryAgenticActors(sceneSetup: StoryScenePreparation): boolean {
  return readStoryAgenticActors(sceneSetup).length > 0;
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
  };
}

function getString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
