import {
  storyNpcPublicOutputSchema,
  type StoryNpcPublicOutput,
  type StoryPlayerInput,
  type StorySceneMemory,
  type StoryScenePrivateMemory,
  type StorySceneSharedMemory,
} from './story-scene-memory';
import type { StorySceneBeat, StorySceneOpenQuestion } from './story-state';

/**
 * Firewall пайплайна хода v2 (см. `00plans/story-turn-loop-v2-plan.md` → «Firewall — инвариант»).
 *
 * Каждый потребитель промпта видит только разрешённый ему срез. Границы — это чистые функции
 * здесь: проекция выхода НПС до строго публичного, публичный стимул игрока (без `(Я:)`),
 * и нарезка памяти сцены по слайсам. Инвариант держится конструкцией типов, а не «на вере».
 */

// Сколько последних битов сцены видит планировщик (он решает только последовательность,
// ему не нужен весь лог).
export const STORY_PLANNER_RECENT_BEATS = 12;

// --- Публичный стимул игрока -------------------------------------------------
// Видят все стадии. `(Я:)` (playerSelfReport) сюда НЕ попадает — это приватный канал,
// он идёт только в экстракцию приватной памяти персонажа игрока (шаг 9b).
export type StoryPublicPlayerStimulus = {
  readonly visibleAction: string;
  readonly oocDirective: string;
};

export function toStoryPublicPlayerStimulus(input: StoryPlayerInput): StoryPublicPlayerStimulus {
  return {
    visibleAction: input.playerAction,
    oocDirective: input.oocDirective,
  };
}

// --- Проекция выхода НПС до строго публичного --------------------------------
// Единственное, что пересекает firewall к другим НПС и писателю. Strict-парс отбрасывает
// `publicIntent`, `intent`, `feeling`, `noticed`, `imageIntent`, `psycheSignals` и любое
// прочее полу-приватное: лишние ключи → ошибка схемы, а нормализованный результат держит
// строго `{ entityId, action, line, visibleEmotion }`.
export function toStoryNpcPublicOutput(input: {
  readonly entityId: string;
  readonly action?: string | null;
  readonly line?: string | null;
  readonly visibleEmotion?: string | null;
}): StoryNpcPublicOutput {
  return storyNpcPublicOutputSchema.parse({
    entityId: input.entityId,
    action: emptyToNull(input.action),
    line: emptyToNull(input.line),
    visibleEmotion: emptyToNull(input.visibleEmotion),
  });
}

// --- Несенситивная приватка для shared-вызова НПС ----------------------------
// В общий (shared) вызов фоновых НПС идёт только несенситивная память каждого: восприятие
// (perceptionLog) и связи (relationshipDeltas). Глубокая приватка — психика и цели — остаётся
// исключительно в изолированном dedicated-вызове этого же НПС.
export function selectNonSensitivePrivateMemory(
  self: StoryScenePrivateMemory,
): StoryScenePrivateMemory {
  return {
    entityId: self.entityId,
    perceptionLog: self.perceptionLog,
    relationshipDeltas: self.relationshipDeltas,
    psyche: [],
    goals: [],
  };
}

// --- Срезы памяти сцены по потребителям --------------------------------------
export type StoryPlannerSceneView = {
  readonly location: string;
  readonly present: readonly string[];
  readonly currentThread: string | null;
  readonly tone: string | null;
  readonly tempo: string | null;
  readonly recentBeats: readonly StorySceneBeat[];
  readonly openQuestions: readonly StorySceneOpenQuestion[];
};

export type StoryNpcSceneView = {
  readonly shared: StorySceneSharedMemory;
  readonly self: StoryScenePrivateMemory;
};

export type StoryWriterSceneView = {
  readonly shared: StorySceneSharedMemory;
};

// Планировщик: только публичный shared-срез + хвост битов; никакой приватки.
export function selectStoryPlannerSceneView(
  shared: StorySceneSharedMemory,
): StoryPlannerSceneView {
  return {
    location: shared.location,
    present: shared.present,
    currentThread: shared.currentThread,
    tone: shared.tone,
    tempo: shared.tempo,
    recentBeats: shared.beats.slice(-STORY_PLANNER_RECENT_BEATS),
    openQuestions: shared.openQuestions.filter((question) => question.status === 'open'),
  };
}

// Писатель: только shared-срез. Приватка (NpcPrivateProposal, приватные слои, `(Я:)`) сюда
// структурно не доходит — тип не несёт приватных полей.
export function selectStoryWriterSceneView(shared: StorySceneSharedMemory): StoryWriterSceneView {
  return { shared };
}

// Dedicated-НПС: изолирован, видит свой полный приватный слой.
export function selectStoryDedicatedNpcSceneView(
  memory: StorySceneMemory,
  entityId: string,
): StoryNpcSceneView | null {
  const self = memory.private[entityId];

  return self === undefined ? null : { shared: memory.shared, self };
}

// Shared-НПС: видит только несенситивную часть собственной приватки.
export function selectStorySharedNpcSceneView(
  memory: StorySceneMemory,
  entityId: string,
): StoryNpcSceneView | null {
  const self = memory.private[entityId];

  return self === undefined
    ? null
    : { shared: memory.shared, self: selectNonSensitivePrivateMemory(self) };
}

function emptyToNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim();

  return trimmed === undefined || trimmed.length === 0 ? null : trimmed;
}
