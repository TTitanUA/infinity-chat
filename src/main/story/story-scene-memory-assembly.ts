import type { StorySceneSharedMemory } from '@shared/story-scene-memory';
import type { StorySceneDirection } from '@shared/story-scene-settings';
import type { StoryMechanicsSceneState } from '@shared/story-state';

/**
 * Сборка общего (shared) слоя памяти сцены — read-model на ход.
 *
 * Структурное состояние берём из снапшота сцены, тон/темп — из статичной настройки сцены
 * (sceneDirection). present с фоллбэком на participants для старых снапшотов, где живого
 * present ещё нет.
 */
export function buildStorySceneSharedMemory(input: {
  readonly scene: StoryMechanicsSceneState;
  readonly sceneDirection: StorySceneDirection;
}): StorySceneSharedMemory {
  const { scene, sceneDirection } = input;
  const present =
    scene.present !== undefined && scene.present.length > 0
      ? [...scene.present]
      : [...scene.participants];

  return {
    location: scene.location,
    timeBlock: scene.timeBlock,
    present,
    currentThread: scene.currentThread ?? null,
    tone: sceneDirection.toneTags.length > 0 ? sceneDirection.toneTags.join(', ') : null,
    tempo: sceneDirection.tempo === 'auto' ? null : sceneDirection.tempo,
    objectStates: scene.objectStates ?? [],
    positions: scene.positions ?? [],
    openQuestions: scene.openQuestions ?? [],
    beats: scene.beats ?? [],
    conditions: scene.conditions ?? {},
  };
}
