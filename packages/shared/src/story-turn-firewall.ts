import {
  storyNpcPublicOutputSchema,
  type StoryNpcPublicOutput,
  type StoryPlayerInput,
  type StorySceneMemory,
  type StoryScenePrivateMemory,
  type StorySceneSharedMemory,
} from './story-scene-memory';
import type { StorySceneBeat, StorySceneCondition, StorySceneOpenQuestion } from './story-state';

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

// --- Скрытое присутствие: срез shared для ОТКРЫТЫХ потребителей ---------------
// Скрытый (подслушивающий) участник сцены не должен существовать в картине мира открытого НПС:
// он вырезается из present/positions/conditions, а записи структурной памяти (биты, нить, вопросы,
// журнал перемен), упоминающие его по имени, отбрасываются лексическим скрабом — иначе бит
// «Тихон затаился за бочками», извлечённый из прозы, шепнул бы соседям то, чего они не видели.
// Планировщик и писатель — GM-стороны, им отдаётся полный shared; скрытый НПС видит всё.
export function concealStorySceneSharedMemoryForOpenNpc(input: {
  readonly shared: StorySceneSharedMemory;
  readonly concealedEntityIds: readonly string[];
  // Все имена/алиасы скрытых (для лексического скраба текстовых записей). Пустой список — скраб
  // не выполняется (вырезаются только структурные сигналы по entityId).
  readonly concealedNames: readonly string[];
}): StorySceneSharedMemory {
  const { shared } = input;
  const concealed = new Set(input.concealedEntityIds);

  if (concealed.size === 0) {
    return shared;
  }

  const mentionsConcealed = buildStoryConcealedMentionMatcher(input.concealedNames);
  const conditions: Record<string, readonly StorySceneCondition[]> = {};

  for (const [entityId, entries] of Object.entries(shared.conditions)) {
    if (!concealed.has(entityId)) {
      conditions[entityId] = entries;
    }
  }

  return {
    ...shared,
    present: shared.present.filter((entityId) => !concealed.has(entityId)),
    concealedPresent: [],
    positions: shared.positions.filter((entry) => !concealed.has(entry.entityId)),
    conditions,
    beats: shared.beats.filter((beat) => !mentionsConcealed(beat.text)),
    openQuestions: shared.openQuestions.filter((question) => !mentionsConcealed(question.text)),
    currentThread:
      shared.currentThread !== null && mentionsConcealed(shared.currentThread)
        ? null
        : shared.currentThread,
    ...(shared.sceneChanges === undefined
      ? {}
      : { sceneChanges: shared.sceneChanges.filter((entry) => !mentionsConcealed(entry.detail)) }),
  };
}

/**
 * Матчер «текст упоминает скрытого»: нормализованный (нижний регистр, ё→е) поиск подстроки по
 * каждому имени/алиасу И по его отдельным токенам (≥ 3 символов) с усечённым стемом (без
 * последнего символа, для токенов ≥ 4) — русские склонения меняют хвост слова («Тимофей» →
 * «наблюдение Тимофея»), и матч только по полной форме имени пропускал такие упоминания (живой
 * лик beatHint 2026-07-25). Сознательно грубый в сторону ложных срабатываний: лишний спрятанный
 * от НПС бит безопасен, пропущенное имя скрытого — нет.
 */
export function buildStoryConcealedMentionMatcher(
  names: readonly string[],
): (text: string) => boolean {
  const needles = new Set<string>();

  for (const name of names) {
    const normalized = normalizeStoryConcealedMentionText(name);

    if (normalized.length >= 2) {
      needles.add(normalized);
    }

    for (const token of normalized.split(/[^\p{L}\p{N}-]+/u)) {
      if (token.length < 3) {
        continue;
      }

      needles.add(token);

      if (token.length >= 4) {
        needles.add(token.slice(0, -1));
      }
    }
  }

  if (needles.size === 0) {
    return () => false;
  }

  const needleList = [...needles];

  return (text: string) => {
    const normalized = normalizeStoryConcealedMentionText(text);

    return needleList.some((needle) => normalized.includes(needle));
  };
}

function normalizeStoryConcealedMentionText(value: string): string {
  return value.trim().toLocaleLowerCase('ru').replace(/ё/gu, 'е');
}

function emptyToNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim();

  return trimmed === undefined || trimmed.length === 0 ? null : trimmed;
}
