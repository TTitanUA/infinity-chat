import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import type { JsonValue } from '@shared/ipc';
import type { StoryInitiativeScale } from '@shared/story-character-agents';
import {
  storyPlannerOutputSchema,
  type StoryPlannerDagNode,
  type StoryPlannerOutput,
} from '@shared/story-scene-memory';
import type { StoryPlannerSceneView, StoryPublicPlayerStimulus } from '@shared/story-turn-firewall';
import { extractStoryJsonObject, toStoryStageTrace, type StoryStageTrace } from './story-llm-json';

/**
 * Планировщик хода v2 (см. `00plans/story-turn-loop-v2-plan.md` → «Контракт планировщика»).
 *
 * Он максимально тупой: активный набор НПС детерминирован кодом (focus), режим dedicated/shared —
 * авторская настройка. Планировщик решает ТОЛЬКО последовательность — отдаёт её как DAG
 * (узел = НПС, ребро B←A = «B должен услышать публичный выход A») плюс beatHint. Падение —
 * fail-hard после retry×3 (дирижёр останавливает ход).
 */

export const STORY_PLANNER_MAX_ATTEMPTS = 3;

export class StoryPlannerError extends Error {
  constructor(message: string, options?: { readonly cause?: unknown }) {
    super(message, options);
    this.name = 'StoryPlannerError';
  }
}

export type StoryActiveNpc = {
  readonly entityId: string;
  readonly label: string;
  readonly initiative?: StoryInitiativeScale;
};

type StoryFocusNpc = {
  readonly entityId: string;
  readonly names: readonly string[];
  readonly initiative?: StoryInitiativeScale;
};

// Детерминированный фокус (Ф6.2 — мягкий приор инициативы, не жёсткий оверрайд):
// активны упомянутые в видимом действии + все present с initiative='high' (берут слово сами).
// Если никто не упомянут и нет high — активны present без 'low' (а если все low — все present,
// сцена не должна замолкать).
export function selectActiveStoryNpcEntityIds(input: {
  readonly npcs: readonly StoryFocusNpc[];
  readonly present: readonly string[];
  readonly visibleAction: string;
}): string[] {
  const presentSet = new Set(input.present);
  const presentNpcs = input.npcs.filter((npc) => presentSet.has(npc.entityId));

  if (presentNpcs.length <= 1) {
    return presentNpcs.map((npc) => npc.entityId);
  }

  const actionLower = input.visibleAction.toLowerCase();
  const isMentioned = (npc: StoryFocusNpc): boolean =>
    npc.names.some(
      (name) => name.trim().length >= 3 && actionLower.includes(name.trim().toLowerCase()),
    );
  const initiativeOf = (npc: StoryFocusNpc): StoryInitiativeScale => npc.initiative ?? 'med';
  const alwaysActive = presentNpcs.filter(
    (npc) => isMentioned(npc) || initiativeOf(npc) === 'high',
  );

  if (alwaysActive.length > 0) {
    return alwaysActive.map((npc) => npc.entityId);
  }

  const nonLow = presentNpcs.filter((npc) => initiativeOf(npc) !== 'low');

  return (nonLow.length > 0 ? nonLow : presentNpcs).map((npc) => npc.entityId);
}

export async function runStoryScenePlanner(input: {
  readonly adapter: ProviderAdapter;
  readonly providerId: string;
  readonly model: string;
  readonly settings: JsonValue;
  readonly plannerView: StoryPlannerSceneView;
  readonly stimulus: StoryPublicPlayerStimulus;
  readonly activeNpcs: readonly StoryActiveNpc[];
  readonly signal?: AbortSignal;
  readonly captureTrace?: (trace: StoryStageTrace) => void;
}): Promise<StoryPlannerOutput> {
  const activeIds = input.activeNpcs.map((npc) => npc.entityId);

  // Один НПС или меньше — order'ить нечего, не тратим вызов на тривиальный DAG.
  if (activeIds.length <= 1) {
    return {
      dag: activeIds.map((entityId) => ({ npcEntityId: entityId, dependsOn: [] })),
      beatHint: null,
    };
  }

  const baseMessages = buildStoryPlannerMessages(input);
  let lastError: unknown;

  for (let attempt = 1; attempt <= STORY_PLANNER_MAX_ATTEMPTS; attempt += 1) {
    const messages =
      attempt === 1
        ? baseMessages
        : [...baseMessages, { role: 'system' as const, content: STORY_PLANNER_RETRY_HINT }];
    const completion = await input.adapter.completeChat({
      providerId: input.providerId,
      model: input.model,
      messages,
      settings: input.settings,
      signal: input.signal ?? new AbortController().signal,
    });
    input.captureTrace?.(toStoryStageTrace(messages, completion.content));
    const parsed = storyPlannerOutputSchema.safeParse(extractStoryJsonObject(completion.content));

    if (parsed.success) {
      return normalizeStoryPlannerOutput(parsed.data, activeIds);
    }

    lastError = parsed.error;
  }

  throw new StoryPlannerError(
    `Планировщик сцены не вернул валидный DAG после ${STORY_PLANNER_MAX_ATTEMPTS} попыток.`,
    { cause: lastError },
  );
}

// Приводим выход планировщика к контракту: узлы = ровно активный набор (лишние выкидываем,
// недостающих добавляем независимыми), зависимости — только на активных, без self-петель и
// дубликатов; циклы (логически невозможное «A слышит B и B слышит A») разрываем в плоский набор.
export function normalizeStoryPlannerOutput(
  parsed: StoryPlannerOutput,
  activeIds: readonly string[],
): StoryPlannerOutput {
  const active = new Set(activeIds);
  const byId = new Map(
    parsed.dag.filter((node) => active.has(node.npcEntityId)).map((node) => [node.npcEntityId, node]),
  );

  const nodes: StoryPlannerDagNode[] = activeIds.map((entityId) => {
    const node = byId.get(entityId);
    const dependsOn = [
      ...new Set((node?.dependsOn ?? []).filter((dep) => dep !== entityId && active.has(dep))),
    ];

    return {
      npcEntityId: entityId,
      dependsOn,
      ...(node?.initiative !== undefined ? { initiative: node.initiative } : {}),
    };
  });

  return {
    dag: storyPlannerHasCycle(nodes) ? nodes.map((node) => ({ ...node, dependsOn: [] })) : nodes,
    beatHint: parsed.beatHint,
  };
}

function storyPlannerHasCycle(nodes: readonly StoryPlannerDagNode[]): boolean {
  const dependsOn = new Map(nodes.map((node) => [node.npcEntityId, node.dependsOn]));
  const state = new Map<string, 'visiting' | 'done'>();

  const visit = (id: string): boolean => {
    const current = state.get(id);

    if (current === 'visiting') {
      return true;
    }
    if (current === 'done') {
      return false;
    }

    state.set(id, 'visiting');

    for (const dep of dependsOn.get(id) ?? []) {
      if (visit(dep)) {
        return true;
      }
    }

    state.set(id, 'done');

    return false;
  };

  return nodes.some((node) => visit(node.npcEntityId));
}

const STORY_PLANNER_RETRY_HINT =
  'Прошлый ответ не распарсился. Верни строго валидный JSON по схеме без markdown и пояснений.';

function buildStoryPlannerMessages(input: {
  readonly plannerView: StoryPlannerSceneView;
  readonly stimulus: StoryPublicPlayerStimulus;
  readonly activeNpcs: readonly StoryActiveNpc[];
}): ProviderChatMessage[] {
  const { plannerView, stimulus, activeNpcs } = input;

  return [
    {
      role: 'system',
      content: [
        'запрос планировщика интерактивной сцены',
        'Ты планировщик последовательности. Не пиши прозу и не играй за персонажей.',
        'Активный набор НПС задан — менять его нельзя. Реши ТОЛЬКО порядок: кто кого должен услышать.',
        'dependsOn[B]=[A] означает «B реагирует после того, как услышал публичный выход A». Нет ребра — НПС независимы.',
        'initiative=true — у НПС есть пространство проявить инициативу (рекомендация, не приказ).',
        'У каждого НПС указан уровень инициативы (low/med/high) — мягкий приор: high скорее берёт слово и идёт раньше, low уступает. Это рекомендация, не жёсткое правило.',
        'beatHint — короткая подсказка «куда двигать сцену», необязательна.',
        'OOC — авторская директива на ход, учитывай её в порядке/инициативе, но это не действие персонажа.',
        'Верни строго JSON без markdown.',
        'JSON shape: {"dag":[{"npcEntityId":"...","dependsOn":["..."],"initiative":false}],"beatHint":null}',
      ].join('\n'),
    },
    {
      role: 'user',
      content: [
        `location: ${plannerView.location}`,
        `present: ${formatStoryList(plannerView.present)}`,
        `currentThread: ${plannerView.currentThread ?? 'none'}`,
        `tone: ${plannerView.tone ?? 'none'}`,
        `tempo: ${plannerView.tempo ?? 'none'}`,
        `openQuestions: ${formatStoryList(plannerView.openQuestions.map((question) => question.text))}`,
        'recentBeats:',
        plannerView.recentBeats.length === 0
          ? 'none'
          : plannerView.recentBeats.map((beat) => `- ${beat.text}`).join('\n'),
        '',
        `visibleAction: ${stimulus.visibleAction || 'none'}`,
        `oocDirective: ${stimulus.oocDirective || 'none'}`,
        '',
        'activeNpcs (упорядочи именно их):',
        ...activeNpcs.map(
          (npc) => `- ${npc.entityId} (${npc.label}) [инициатива: ${npc.initiative ?? 'med'}]`,
        ),
      ].join('\n'),
    },
  ];
}

function formatStoryList(values: readonly string[]): string {
  return values.length === 0 ? 'none' : values.join(' | ');
}
