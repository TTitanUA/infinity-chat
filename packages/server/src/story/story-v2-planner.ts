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

export type StoryReactorCandidates = {
  // Все present-НПС — кандидаты, из которых планировщик выбирает реагирующих.
  readonly presentNpcEntityIds: string[];
  // Детерминированный пол: к кому игрок обратился по имени — они реагируют всегда.
  readonly addressedEntityIds: string[];
};

// Мягкое сравнение имён: регистр + ё→е. Склонения/уменьшительные осознанно НЕ ловим здесь —
// это лишь гарантированный пол (addressed). Реальный выбор «кто реагирует» делает планировщик,
// который видит всё видимое действие, поэтому консервативный матч безопасен (не ложно-включает).
function normalizeStoryMatchText(value: string): string {
  return value.toLocaleLowerCase('ru').replace(/ё/gu, 'е');
}

// Кандидаты на реакцию: present-набор (из кого выбирать) + addressed-пол (кого включить всегда).
export function selectStoryReactorCandidates(input: {
  readonly npcs: readonly StoryFocusNpc[];
  readonly present: readonly string[];
  readonly visibleAction: string;
}): StoryReactorCandidates {
  const presentSet = new Set(input.present);
  const presentNpcs = input.npcs.filter((npc) => presentSet.has(npc.entityId));
  const action = normalizeStoryMatchText(input.visibleAction);
  const addressed = presentNpcs.filter((npc) =>
    npc.names.some((name) => {
      const normalized = normalizeStoryMatchText(name.trim());

      return normalized.length >= 3 && action.includes(normalized);
    }),
  );

  return {
    presentNpcEntityIds: presentNpcs.map((npc) => npc.entityId),
    addressedEntityIds: addressed.map((npc) => npc.entityId),
  };
}

const STORY_INITIATIVE_RANK: Record<StoryInitiativeScale, number> = { high: 0, med: 1, low: 2 };

// Кого взять, когда планировщик никого не выбрал и никто не назван: один с самой высокой
// инициативой (стабильный тай-брейк — порядок present). Сцена получает ровно одного реактора,
// а не всю толпу.
function pickStoryTopInitiative(
  presentIds: readonly string[],
  initiativeById: ReadonlyMap<string, StoryInitiativeScale>,
): string | undefined {
  return [...presentIds].sort(
    (left, right) =>
      STORY_INITIATIVE_RANK[initiativeById.get(left) ?? 'med'] -
      STORY_INITIATIVE_RANK[initiativeById.get(right) ?? 'med'],
  )[0];
}

export async function runStoryScenePlanner(input: {
  readonly adapter: ProviderAdapter;
  readonly providerId: string;
  readonly model: string;
  readonly settings: JsonValue;
  readonly plannerView: StoryPlannerSceneView;
  readonly stimulus: StoryPublicPlayerStimulus;
  // Все present-НПС — кандидаты; планировщик выбирает из них реагирующих (dag) и порядок.
  readonly presentNpcs: readonly StoryActiveNpc[];
  // Адресованные по имени — гарантированный пол (войдут в реакторов всегда).
  readonly addressedEntityIds?: readonly string[];
  readonly signal?: AbortSignal;
  readonly captureTrace?: (trace: StoryStageTrace) => void;
}): Promise<StoryPlannerOutput> {
  const presentIds = input.presentNpcs.map((npc) => npc.entityId);
  const addressedEntityIds = (input.addressedEntityIds ?? []).filter((id) =>
    presentIds.includes(id),
  );
  const initiativeById = new Map<string, StoryInitiativeScale>(
    input.presentNpcs.map((npc) => [npc.entityId, npc.initiative ?? 'med']),
  );

  // Один present-НПС или меньше — выбирать/order'ить нечего, не тратим вызов.
  if (presentIds.length <= 1) {
    return {
      dag: presentIds.map((entityId) => ({ npcEntityId: entityId, dependsOn: [] })),
      beatHint: null,
    };
  }

  const baseMessages = buildStoryPlannerMessages({
    plannerView: input.plannerView,
    stimulus: input.stimulus,
    presentNpcs: input.presentNpcs,
    addressedEntityIds,
  });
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
    const parsed = storyPlannerOutputSchema.safeParse(
      sanitizeStoryPlannerRaw(extractStoryJsonObject(completion.content)),
    );

    if (parsed.success) {
      return normalizeStoryReactorPlan(parsed.data, presentIds, addressedEntityIds, initiativeById);
    }

    lastError = parsed.error;
  }

  throw new StoryPlannerError(
    `Планировщик сцены не вернул валидный DAG после ${STORY_PLANNER_MAX_ATTEMPTS} попыток.`,
    { cause: lastError },
  );
}

// Верхняя граница реакторов на ход. Толпа не должна говорить вся сразу (жалоба #3); явное
// обращение к нескольким НПС поднимает кап ровно до их числа.
const STORY_REACTOR_BASE_CAP = 2;

// Приводим выход планировщика к контракту реакторов: dag = подмножество present, которое реально
// реагирует. Адресованные включаются всегда; если планировщик никого не выбрал — берём одного по
// инициативе (сцена не молчит, но и не галдит); кап ограничивает число говорящих; зависимости —
// только внутри реакторов, без self-петель/дублей; циклы разрываем в плоский набор.
export function normalizeStoryReactorPlan(
  parsed: StoryPlannerOutput,
  presentIds: readonly string[],
  addressedIds: readonly string[],
  initiativeById: ReadonlyMap<string, StoryInitiativeScale>,
): StoryPlannerOutput {
  const present = new Set(presentIds);
  const addressed = [...new Set(addressedIds.filter((id) => present.has(id)))];

  // Выбор планировщика (в порядке dag), только внутри present, без дублей.
  const chosen: string[] = [];
  const chosenSet = new Set<string>();

  for (const node of parsed.dag) {
    if (present.has(node.npcEntityId) && !chosenSet.has(node.npcEntityId)) {
      chosenSet.add(node.npcEntityId);
      chosen.push(node.npcEntityId);
    }
  }

  // Адресованные — впереди (переживают кап), затем выбор планировщика.
  const ordered = [...addressed];

  for (const id of chosen) {
    if (!ordered.includes(id)) {
      ordered.push(id);
    }
  }

  // Пол: хотя бы один реактор, когда present ≥ 2, но планировщик/адресация дали пусто.
  if (ordered.length === 0) {
    const top = pickStoryTopInitiative(presentIds, initiativeById);

    if (top !== undefined) {
      ordered.push(top);
    }
  }

  const cap = Math.max(STORY_REACTOR_BASE_CAP, addressed.length);
  const react = ordered.slice(0, cap);
  const reactSet = new Set(react);
  const byId = new Map(
    parsed.dag.filter((node) => reactSet.has(node.npcEntityId)).map((node) => [node.npcEntityId, node]),
  );

  const nodes: StoryPlannerDagNode[] = react.map((entityId) => {
    const node = byId.get(entityId);
    const dependsOn = [
      ...new Set((node?.dependsOn ?? []).filter((dep) => dep !== entityId && reactSet.has(dep))),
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

function isStoryPlannerRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Локалка любит подмешивать лишние ключи (особенно класть beatHint ВНУТРЬ узлов dag), а схема
// планировщика strict — это роняло парс и весь ход с непрозрачной ошибкой. Срезаем выход до
// контракта: на узлах оставляем только {npcEntityId, dependsOn, initiative}, а beatHint поднимаем
// (top-level, иначе первый встреченный внутри узла). Best-effort на границе LLM, как в агенте НПС.
export function sanitizeStoryPlannerRaw(raw: unknown): unknown {
  if (!isStoryPlannerRecord(raw)) {
    return raw;
  }

  let nodeBeatHint: string | null = null;
  const dag = Array.isArray(raw.dag)
    ? raw.dag.map((node) => {
        if (!isStoryPlannerRecord(node)) {
          return node;
        }

        if (nodeBeatHint === null && typeof node.beatHint === 'string') {
          nodeBeatHint = node.beatHint;
        }

        return {
          npcEntityId: node.npcEntityId,
          ...(node.dependsOn !== undefined ? { dependsOn: node.dependsOn } : {}),
          ...(node.initiative !== undefined ? { initiative: node.initiative } : {}),
        };
      })
    : raw.dag;

  return {
    ...(dag !== undefined ? { dag } : {}),
    beatHint: typeof raw.beatHint === 'string' ? raw.beatHint : nodeBeatHint,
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
  readonly presentNpcs: readonly StoryActiveNpc[];
  readonly addressedEntityIds: readonly string[];
}): ProviderChatMessage[] {
  const { plannerView, stimulus, presentNpcs, addressedEntityIds } = input;
  const addressed = new Set(addressedEntityIds);

  return [
    {
      role: 'system',
      content: [
        'запрос планировщика интерактивной сцены',
        'Ты планировщик. Не пиши прозу и не играй за персонажей.',
        'Из присутствующих НПС выбери, кто РЕАЛЬНО реагирует в этот ход, и упорядочь их.',
        'Реагируют обычно один-два, а не все сразу: в живой сцене большинство молчит или остаётся на фоне. Включай НПС, только если у него есть весомый повод действовать или говорить прямо сейчас.',
        'Кто не реагирует — НЕ добавляй его в dag (он промолчит). Каждый узел dag = один реагирующий НПС.',
        'НПС, отмеченных [адресован], игрок назвал напрямую — их включай обязательно.',
        'dependsOn[B]=[A] означает «B реагирует после того, как услышал публичный выход A». Нет ребра — НПС независимы.',
        'initiative=true — у НПС есть пространство проявить инициативу (рекомендация, не приказ).',
        'Уровень инициативы (low/med/high) — мягкий приор: high скорее берёт слово, low молчит, если повода нет.',
        'beatHint — короткая подсказка «куда двигать сцену», необязательна.',
        'OOC — авторская директива на ход (учитывай, кому реагировать и в каком порядке), но это не действие персонажа.',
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
        'НПС в сцене (выбери реагирующих и упорядочь dag):',
        ...presentNpcs.map(
          (npc) =>
            `- ${npc.entityId} (${npc.label}) [инициатива: ${npc.initiative ?? 'med'}]${
              addressed.has(npc.entityId) ? ' [адресован]' : ''
            }`,
        ),
      ].join('\n'),
    },
  ];
}

function formatStoryList(values: readonly string[]): string {
  return values.length === 0 ? 'none' : values.join(' | ');
}
