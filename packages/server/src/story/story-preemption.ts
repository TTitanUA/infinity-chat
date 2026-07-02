import type { StoryActiveNpc } from './story-v2-planner';

/**
 * B4/А3 (мягкая преэмпция автономии). После хода — ДЕТЕРМИНИРОВАННЫЙ сигнал, что у present-НПС «кипит
 * повестка», но слова ему в этот ход не досталось. Клиент подсвечивает это на кнопке «переждать»
 * (бейдж «X рвётся высказаться»); это НЕ автоплей — игрок сам решает дать сцене ход (журнал плана П5:
 * никакого runaway self-play; П1: без клока/SSE). Никаких новых LLM-вызовов — считается из уже
 * собранных сигналов (agenda-застой А2 + повисший вопрос Ф5).
 *
 * Firewall: в нудж идут ТОЛЬКО метаданные — entityId, публичный label и вид повода (enum). Приватный
 * текст цели/секрета/вопроса сюда НЕ входит (как в А0/А2/Ф6).
 */

export type StoryPreemptionReason = 'agenda' | 'question';

export type StoryPreemptionNudge = {
  readonly entityId: string;
  readonly label: string;
  readonly reason: StoryPreemptionReason;
};

// Порог застоя цели (в ходах, шкала turnCount) для нуджа: НПС не двигал активную цель ≥ стольких ходов
// и смолчал в этот ход → «кипит». Повисший СВОЙ вопрос (Ф5) даёт нудж независимо от застоя.
export const STORY_PREEMPTION_MIN_STALENESS = 2;

/**
 * Выбирает самого «кипящего» молчащего present-НПС (или null). Кандидат — present-НПС, которому в этот
 * ход НЕ досталось слова (не реактор), у которого либо застой активной цели ≥ порога, либо повис свой
 * вопрос. Повисший вопрос приоритетнее застоя; при равенстве — больший застой; при полном равенстве —
 * первый в порядке present (детерминированно). Чистая функция (тестируется отдельно).
 */
export function computeStoryPreemptionNudge(input: {
  readonly presentNpcs: readonly StoryActiveNpc[];
  readonly reactorEntityIds: readonly string[];
  readonly danglingQuestionEntityIds: readonly string[];
}): StoryPreemptionNudge | null {
  const reactorSet = new Set(input.reactorEntityIds);
  const danglingSet = new Set(input.danglingQuestionEntityIds);

  let best: { readonly nudge: StoryPreemptionNudge; readonly score: number } | null = null;

  for (const npc of input.presentNpcs) {
    // Реактору этого хода слово досталось — его не подсвечиваем.
    if (reactorSet.has(npc.entityId)) {
      continue;
    }

    const staleness = npc.agenda?.turnsSinceGoalProgress ?? 0;
    const hasDangling = danglingSet.has(npc.entityId);

    if (!hasDangling && staleness < STORY_PREEMPTION_MIN_STALENESS) {
      continue;
    }

    // Повисший вопрос — более сильный повод («незакрытая нить»), чем накопленный застой.
    const reason: StoryPreemptionReason = hasDangling ? 'question' : 'agenda';
    const score = (hasDangling ? 1_000_000 : 0) + staleness;

    if (best === null || score > best.score) {
      best = { nudge: { entityId: npc.entityId, label: npc.label, reason }, score };
    }
  }

  return best === null ? null : best.nudge;
}
