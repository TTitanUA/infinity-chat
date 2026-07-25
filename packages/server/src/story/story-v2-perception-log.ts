import type { StoryScenePerceptionLogEntry } from '@shared/story-scene-memory';
import type { StoryNpcPrivateProposal } from '@shared/story-scene-memory';
import {
  MAX_STORY_SCENE_PERCEPTION_DELTAS_PER_TURN,
  type StoryMechanicsState,
  type StoryMechanicsStateDelta,
} from '@shared/story-state';

/**
 * Плумбинг окна восприятия НПС хода v2 (task #21 / план §2, §5 — `00plans/story-turn-loop-v2-plan.md`).
 *
 * Это две половины петли «ход N пишет → ход N+1 читает» для приватного канала «noticed»:
 *   - read-back: `buildStoryV2PerceptionLogByEntityId` поднимает окно из снапшота сцены в приватный
 *     слой памяти активных НПС (его агент видит в промпте);
 *   - write-back: `buildStoryV2PerceptionDeltas` + `withStoryV2PerceptionDeltas` детерминированно
 *     складывают `NpcPrivateProposal.perceptionDeltas` в дельту сцены (append/окно — в
 *     `mergeStorySceneState`). Восприятие — не LLM-экстракт, поэтому собирается чистым кодом.
 */

// Жёсткий потолок дельта-схемы снапшота (`storyMechanicsSceneDeltaSchema.perceptionDeltas.max(32)`).
const STORY_V2_PERCEPTION_DELTAS_PER_TURN_CAP = 32;

export type StoryV2PerceptionDelta = {
  readonly entityId: string;
  readonly turnIndex: number;
  readonly text: string;
};

// read-back: только НПС-агенты (управляемые ИИ) получают приватный слой пайплайна, поэтому окна
// игрока и статистов не поднимаем.
export function buildStoryV2PerceptionLogByEntityId(
  aiPersonalEntityIds: readonly string[],
  perceptionLog: StoryMechanicsState['scene']['perceptionLog'],
): Map<string, readonly StoryScenePerceptionLogEntry[]> {
  const byEntityId = new Map<string, readonly StoryScenePerceptionLogEntry[]>();

  if (perceptionLog === undefined) {
    return byEntityId;
  }

  for (const entityId of aiPersonalEntityIds) {
    const entries = perceptionLog[entityId];

    if (entries !== undefined && entries.length > 0) {
      byEntityId.set(
        entityId,
        entries.map((entry) => ({ turnIndex: entry.turnIndex, text: entry.text })),
      );
    }
  }

  return byEntityId;
}

// write-back: наблюдения НПС этого хода → приращения окна. На каждого НПС не более
// MAX_STORY_SCENE_PERCEPTION_DELTAS_PER_TURN свежих, общий потолок — лимит дельта-схемы.
export function buildStoryV2PerceptionDeltas(
  npcPrivateProposals: readonly StoryNpcPrivateProposal[],
  turnIndex: number,
): StoryV2PerceptionDelta[] {
  const safeTurnIndex = Number.isFinite(turnIndex) && turnIndex >= 0 ? turnIndex : 0;
  const out: StoryV2PerceptionDelta[] = [];

  for (const proposal of npcPrivateProposals) {
    let perNpc = 0;

    for (const perception of proposal.perceptionDeltas) {
      if (
        out.length >= STORY_V2_PERCEPTION_DELTAS_PER_TURN_CAP ||
        perNpc >= MAX_STORY_SCENE_PERCEPTION_DELTAS_PER_TURN
      ) {
        break;
      }

      const text = perception.text.trim();

      if (text.length === 0) {
        continue;
      }

      out.push({ entityId: proposal.entityId, turnIndex: safeTurnIndex, text: text.slice(0, 400) });
      perNpc += 1;
    }

    if (out.length >= STORY_V2_PERCEPTION_DELTAS_PER_TURN_CAP) {
      break;
    }
  }

  return out;
}

// Вкладываем восприятие в дельту сцены 9a, чтобы за ход рождался один снапшот. Если LLM-экстракт
// ничего не изменил (sceneDelta === null), но наблюдения есть — собираем минимальную валидную дельту.
export function withStoryV2PerceptionDeltas(
  sceneDelta: StoryMechanicsStateDelta | null,
  perceptionDeltas: readonly StoryV2PerceptionDelta[],
): StoryMechanicsStateDelta | null {
  if (perceptionDeltas.length === 0) {
    return sceneDelta;
  }

  if (sceneDelta === null) {
    return {
      version: 1,
      stats: [],
      flags: [],
      scene: { perceptionDeltas: [...perceptionDeltas] },
      debug: { mechanicsUsed: ['scene-perception-v2'], rationale: '' },
    };
  }

  return {
    ...sceneDelta,
    scene: { ...(sceneDelta.scene ?? {}), perceptionDeltas: [...perceptionDeltas] },
  };
}

// Скрытое присутствие: fallback-дельта скрытости при фейле 9a-экстракта. Детерминированные
// раскрытия («скрытый публично заговорил») не должны теряться вместе с упавшим LLM-экстрактом —
// иначе раскрывшийся в прозе персонаж остался бы «скрытым» в снапшоте. Применяется ТОЛЬКО когда
// LLM-часть дельты отсутствует (сам экстракт кладёт скрытость через buildStorySceneConcealmentDelta).
export function withStoryV2ConcealmentFallback(
  sceneDelta: StoryMechanicsStateDelta | null,
  concealment: {
    readonly concealedEntityIds: readonly string[];
    readonly revealedEntityIds: readonly string[];
  } | null,
  turnIndex: number,
  labelOf: (entityId: string) => string,
): StoryMechanicsStateDelta | null {
  if (concealment === null || concealment.revealedEntityIds.length === 0) {
    return sceneDelta;
  }

  const revealed = new Set(concealment.revealedEntityIds);
  const sceneAdditions = {
    concealedPresent: concealment.concealedEntityIds.filter((entityId) => !revealed.has(entityId)),
    sceneChanges: concealment.revealedEntityIds.map((entityId) => ({
      turnIndex,
      kind: 'character-revealed' as const,
      detail: `${labelOf(entityId)} обнаруживает себя — оказывается, всё это время был здесь.`,
      entityId,
    })),
  };

  if (sceneDelta === null) {
    return {
      version: 1,
      stats: [],
      flags: [],
      scene: sceneAdditions,
      debug: { mechanicsUsed: ['scene-concealment-v2'], rationale: '' },
    };
  }

  return {
    ...sceneDelta,
    scene: { ...(sceneDelta.scene ?? {}), ...sceneAdditions },
  };
}

// Ф1 turn-taking: вкладываем «кто говорил в этот ход» + продвижение счётчика ходов в дельту сцены
// (один снапшот за ход, как perceptionDeltas). `nextTurnCount` двигает scene.turnCount ровно на +1 за
// ход (write-back передаёт currentTurnCount+1), чтобы шкала turnsSinceLastSpoke считала реальные ходы,
// а не биты. Счётчик двигаем даже если в ход никто не говорил (иначе окно молчания «замерзает»).
export function withStoryV2SpokeDeltas(
  sceneDelta: StoryMechanicsStateDelta | null,
  spokeDeltas: readonly { readonly entityId: string; readonly turnIndex: number }[],
  nextTurnCount?: number,
): StoryMechanicsStateDelta | null {
  const sceneAdditions = {
    ...(spokeDeltas.length > 0 ? { spokeDeltas: [...spokeDeltas] } : {}),
    ...(nextTurnCount === undefined ? {} : { turnCount: nextTurnCount }),
  };

  // Нечего вкладывать (никто не говорил и счётчик не двигаем) — отдаём дельту как есть.
  if (Object.keys(sceneAdditions).length === 0) {
    return sceneDelta;
  }

  if (sceneDelta === null) {
    return {
      version: 1,
      stats: [],
      flags: [],
      scene: sceneAdditions,
      debug: { mechanicsUsed: ['scene-spoke-v2'], rationale: '' },
    };
  }

  return {
    ...sceneDelta,
    scene: { ...(sceneDelta.scene ?? {}), ...sceneAdditions },
  };
}
