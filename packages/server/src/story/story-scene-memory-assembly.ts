import type { StorySceneSharedMemory } from '@shared/story-scene-memory';
import type { StorySceneDirection } from '@shared/story-scene-settings';
import {
  resolveStorySceneConcealedPresent,
  resolveStoryScenePresent,
  type StoryMechanicsSceneState,
  type StorySceneOpenQuestion,
} from '@shared/story-state';

/**
 * Сборка общего (shared) слоя памяти сцены — read-model на ход.
 *
 * Структурное состояние берём из снапшота сцены, тон/темп — из статичной настройки сцены
 * (sceneDirection). present с фоллбэком на participants для старых снапшотов, где живого
 * present ещё нет.
 */

// Открытые вопросы копятся (хранилище до 24) и редко закрываются, поэтому в промпты НПС/писателя/
// планировщика и в пул кандидатов утекала вся пачка устаревших нитей (см. аудит #C/#G). В
// read-model отдаём только недавние открытые — самые релевантные сцене сейчас. Это потолок показа,
// не правка хранилища.
export const STORY_PROMPT_MAX_OPEN_QUESTIONS = 6;

// Хвост структурных изменений сцены (пришёл/ушёл/сменилось место) в read-model: журнал в снапшоте
// длиннее, но потребителям хода нужны только свежие перемены.
export const STORY_PROMPT_MAX_SCENE_CHANGES = 3;

function selectRecentStoryOpenQuestions(
  questions: readonly StorySceneOpenQuestion[],
): StorySceneOpenQuestion[] {
  const open = questions.filter((question) => question.status === 'open');

  return open.length <= STORY_PROMPT_MAX_OPEN_QUESTIONS
    ? open
    : open.slice(open.length - STORY_PROMPT_MAX_OPEN_QUESTIONS);
}

export function buildStorySceneSharedMemory(input: {
  readonly scene: StoryMechanicsSceneState;
  readonly sceneDirection: StorySceneDirection;
}): StorySceneSharedMemory {
  const { scene, sceneDirection } = input;
  // Единый резолвер present (см. resolveStoryScenePresent): явный пустой present уважаем как
  // «никто не реагирует», фоллбэк на participants — только для легаси-снапшотов без present.
  const present = resolveStoryScenePresent(scene);

  return {
    location: scene.location,
    timeBlock: scene.timeBlock,
    present,
    concealedPresent: resolveStorySceneConcealedPresent(scene),
    currentThread: scene.currentThread ?? null,
    tone: sceneDirection.toneTags.length > 0 ? sceneDirection.toneTags.join(', ') : null,
    tempo: sceneDirection.tempo === 'auto' ? null : sceneDirection.tempo,
    objectStates: scene.objectStates ?? [],
    positions: scene.positions ?? [],
    openQuestions: selectRecentStoryOpenQuestions(scene.openQuestions ?? []),
    beats: scene.beats ?? [],
    conditions: scene.conditions ?? {},
    objective: scene.objective ?? null,
    sceneChanges: (scene.sceneChanges ?? []).slice(-STORY_PROMPT_MAX_SCENE_CHANGES),
  };
}
