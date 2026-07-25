import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import type { JsonValue } from '@shared/ipc';
import {
  STORY_SCENE_MAX_REACTORS_DEFAULT,
  STORY_SCENE_MAX_REACTORS_MAX,
  STORY_SCENE_MAX_REACTORS_MIN,
  type StoryInitiativeScale,
} from '@shared/story-scene-settings';
import {
  storyPlannerOutputSchema,
  type StoryPlannerDagNode,
  type StoryPlannerOutput,
} from '@shared/story-scene-memory';
import type { StoryPlannerSceneView, StoryPublicPlayerStimulus } from '@shared/story-turn-firewall';
import type { StoryNpcAgenda } from '@shared/story-state';
import { extractStoryJsonObject, toStoryStageTrace, type StoryStageTrace } from './story-llm-json';
import type { StorySalienceTag } from './story-salience';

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
  // Ф1 turn-taking: сколько «ходов» НПС молчит (null = не говорил в сцене). Рендерится в промпт планировщика.
  readonly turnsSinceLastSpoke?: number | null;
  // Ф6 turn-taking: стимул задел цель/секрет НПС (пре-пасс салиентности). В промпт идёт ТОЛЬКО вид
  // мотива (цель/секрет), текст — для наблюдаемости/тестов, в промпт не рендерится (firewall).
  readonly salientInterest?: StorySalienceTag | null;
  // B4/А0 (автономия): стоячая повестка НПС (счётчики целей/застой/драйв) — стимул-НЕзависимый повод
  // действовать. Только метаданные, приватный текст цели/драйва в промпт не идёт (firewall, как Ф6).
  readonly agenda?: StoryNpcAgenda | null;
  // Осознание сцены (Волна 1): наблюдаемые состояния НПС компакт-тегами (`ранен (тяжёлое)`).
  // Планнер раньше был слеп к физике и мог дать слово «без сознания».
  readonly conditionTags?: readonly string[];
  // Скрытое присутствие: НПС скрыт в сцене (подслушивает). Планировщик (GM-сторона) это знает и
  // не даёт ему слова в открытом диалоге — только скрытную реакцию или сознательное раскрытие.
  readonly concealed?: boolean;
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

// Приватный асайд (`(Приватно <Адресат>: ...)`) даёт адресата СЫРОЙ строкой — резолвим её в present-
// НПС детерминированным стемминг-матчем (без LLM). Склонения кириллицы регулярны настолько, что
// «отбросить пару последних букв» ловит большинство падежей: «Эльзе»/«Эльзу»/«Эльзой» → «Эльза».
// Мин. длина стема 3 — короче шум ложно матчит (порог тот же, что в normalizeStoryMatchText).
const STORY_ASIDE_STEM_MIN_LENGTH = 3;

function stemStoryAsideWord(word: string): string {
  const normalized = normalizeStoryMatchText(word).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');

  return normalized.slice(0, Math.max(STORY_ASIDE_STEM_MIN_LENGTH, normalized.length - 2));
}

// Резолв сырого адресата приватного асайда в present-НПС: сравниваем стемы (см. stemStoryAsideWord)
// в обе стороны, чтобы ловить и склонение адресата («Эльзе» → «Эльза»), и сокращённое имя НПС.
// Возвращает ВСЕ подошедшие entityId (обычно один); падёж не различаем — это не более чем
// детерминированный, консервативный матч, а не LLM-резолв.
export function resolveStoryAsideAddressee(
  addresseeRaw: string,
  npcs: readonly { readonly entityId: string; readonly names: readonly string[] }[],
): string[] {
  const addresseeStem = stemStoryAsideWord(addresseeRaw);

  if (addresseeStem.length < STORY_ASIDE_STEM_MIN_LENGTH) {
    return [];
  }

  const matched = npcs.filter((npc) =>
    npc.names.some((name) => {
      const nameStem = stemStoryAsideWord(name);

      return (
        nameStem.length >= STORY_ASIDE_STEM_MIN_LENGTH &&
        (addresseeStem.startsWith(nameStem) || nameStem.startsWith(addresseeStem))
      );
    }),
  );

  return matched.map((npc) => npc.entityId);
}

const STORY_INITIATIVE_RANK: Record<StoryInitiativeScale, number> = { high: 0, med: 1, low: 2 };

// Ф4 turn-taking: сколько НПС максимум держим «на фоне» (невербальная реакция без вызова агента).
const STORY_BACKGROUND_CAP = 4;

// B4/А1 (автономия): в ambient-ходе (сцена сама) держим МАЛО инициаторов — сцену двигают 1–2 НПС с
// самой сильной повесткой, а не толпа. Кап применяется поверх настройки maxReactors (берётся минимум).
export const STORY_AMBIENT_INITIATOR_CAP = 2;

// Ф7 turn-taking (schisming): с какого числа present-участников сцена «достаточно большая», чтобы
// предложить планировщику дробить её на параллельные разговоры. Меньше — нудж не показываем (в малой
// сцене он только сбивал бы локальную модель).
export const STORY_SCHISMING_MIN_PRESENT = 5;

const STORY_SCHISMING_RULE =
  'Участников много — сцена естественно распадается на параллельные разговоры. Ты можешь разбить реагирующих на независимые группы: внутри группы свяжи их через dependsOn (они слышат и отвечают друг другу), но НЕ связывай разные группы между собой — они говорят о своём одновременно. Не обязательно, только если так живее, чем один общий разговор.';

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
  // Осознание сцены (Волна 1): читаемый состав для строки present (лейблы, игрок помечен
  // «(игрок)») — сырые UUID для локалки нечитаемы, и игрок в промпте нигде не был расшифрован.
  readonly presentLabels?: readonly string[];
  // Адресованные по имени — гарантированный пол (войдут в реакторов всегда).
  readonly addressedEntityIds?: readonly string[];
  // № 4/B2: потолок числа реакторов на ход (настройка сцены `sceneDirection.maxReactors`, дефолт 3).
  readonly maxReactors?: number;
  // B4/А1 (автономия): ambient-ход — добавляет ambient-нудж в промпт (отбор инициатора по повестке).
  readonly ambient?: boolean;
  // Скрытое присутствие: действие игрока невидимо для открытых персонажей (см. buildStoryPlannerMessages).
  readonly stimulusConcealedFromScene?: boolean;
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
      stimulusRead: null,
      background: [],
    };
  }

  const baseMessages = buildStoryPlannerMessages({
    plannerView: input.plannerView,
    stimulus: input.stimulus,
    presentNpcs: input.presentNpcs,
    ...(input.presentLabels === undefined ? {} : { presentLabels: input.presentLabels }),
    addressedEntityIds,
    ...(input.ambient === true ? { ambient: true } : {}),
    ...(input.stimulusConcealedFromScene === true ? { stimulusConcealedFromScene: true } : {}),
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
    input.captureTrace?.(
      toStoryStageTrace(messages, completion.content, {
        providerId: input.providerId,
        model: input.model,
      }),
    );
    const parsed = storyPlannerOutputSchema.safeParse(
      sanitizeStoryPlannerRaw(extractStoryJsonObject(completion.content)),
    );

    if (parsed.success) {
      return normalizeStoryReactorPlan(
        parsed.data,
        presentIds,
        addressedEntityIds,
        initiativeById,
        input.maxReactors,
        new Set(
          input.presentNpcs.filter((npc) => npc.concealed === true).map((npc) => npc.entityId),
        ),
      );
    }

    lastError = parsed.error;
  }

  throw new StoryPlannerError(
    `Планировщик сцены не вернул валидный DAG после ${STORY_PLANNER_MAX_ATTEMPTS} попыток.`,
    { cause: lastError },
  );
}

// № 4/B2: верхняя граница реакторов на ход. Толпа не должна говорить вся сразу (жалоба #3), но и
// флэт-2 резал релевантных НПС в сценах на 3+. Теперь база = настройка сцены `maxReactors` (дефолт
// 3), адресованные по имени переживают кап всегда, а сам потолок не опускается ниже числа
// адресованных. Планировщик и так сам ограничивает выбор — это лишь щедрый бэкстоп против «дампа».
export function resolveStoryReactorCap(input: {
  readonly presentCount: number;
  readonly addressedCount: number;
  readonly maxReactors?: number;
}): number {
  const base = Math.min(
    Math.max(input.maxReactors ?? STORY_SCENE_MAX_REACTORS_DEFAULT, STORY_SCENE_MAX_REACTORS_MIN),
    STORY_SCENE_MAX_REACTORS_MAX,
  );

  return Math.min(input.presentCount, Math.max(base, input.addressedCount));
}

// Приводим выход планировщика к контракту реакторов: dag = подмножество present, которое реально
// реагирует. Адресованные включаются всегда; если планировщик никого не выбрал — берём одного по
// инициативе (сцена не молчит, но и не галдит); кап ограничивает число говорящих; зависимости —
// только внутри реакторов, без self-петель/дублей; циклы разрываем в плоский набор.
export function normalizeStoryReactorPlan(
  parsed: StoryPlannerOutput,
  presentIds: readonly string[],
  addressedIds: readonly string[],
  initiativeById: ReadonlyMap<string, StoryInitiativeScale>,
  maxReactors?: number,
  // Скрытое присутствие: скрытых нельзя смыслово адресовать / брать fallback-реактором / ставить в
  // background (никто в сцене о них не знает). В dag по явному выбору планировщика они допустимы.
  concealedIds: ReadonlySet<string> = new Set(),
): StoryPlannerOutput {
  const present = new Set(presentIds);
  const addressed = [...new Set(addressedIds.filter((id) => present.has(id)))];
  const addressedSet = new Set(addressed);
  // Ф2: смысловые адресаты (present, не совпадают с именными) — МЯГКИЙ пол: идут после именных, но
  // кап НЕ поднимают (в отличие от именных). Кривой id отфильтрован present-set.
  const semanticTargets = [
    ...new Set(
      (parsed.stimulusRead?.targets ?? []).filter(
        (id) => present.has(id) && !addressedSet.has(id) && !concealedIds.has(id),
      ),
    ),
  ];

  // Выбор планировщика (в порядке dag), только внутри present, без дублей.
  const chosen: string[] = [];
  const chosenSet = new Set<string>();

  for (const node of parsed.dag) {
    if (present.has(node.npcEntityId) && !chosenSet.has(node.npcEntityId)) {
      chosenSet.add(node.npcEntityId);
      chosen.push(node.npcEntityId);
    }
  }

  // Именные адресаты — впереди (переживают кап); затем смысловые адресаты (мягкий пол, кап не
  // поднимают); затем выбор планировщика.
  const ordered = [...addressed];

  for (const id of semanticTargets) {
    if (!ordered.includes(id)) {
      ordered.push(id);
    }
  }

  for (const id of chosen) {
    if (!ordered.includes(id)) {
      ordered.push(id);
    }
  }

  // Пол: хотя бы один реактор, когда present ≥ 2, но планировщик/адресация дали пусто.
  // Скрытый fallback-реактором не берётся (он бы «промолчал» ход) — только когда открытых нет вовсе.
  if (ordered.length === 0) {
    const openIds = presentIds.filter((id) => !concealedIds.has(id));
    const top = pickStoryTopInitiative(openIds.length > 0 ? openIds : presentIds, initiativeById);

    if (top !== undefined) {
      ordered.push(top);
    }
  }

  const cap = resolveStoryReactorCap({
    presentCount: presentIds.length,
    addressedCount: addressed.length,
    ...(maxReactors === undefined ? {} : { maxReactors }),
  });
  const react = ordered.slice(0, cap);
  const reactSet = new Set(react);
  // Ф4: фоновые НПС — из выбора планировщика, только present, НЕ реакторы (не в dag), дедуп, кап.
  // Скрытые не в счёт: фон — заметная невербальная реакция.
  const background = [
    ...new Set(
      (parsed.background ?? []).filter(
        (id) => present.has(id) && !reactSet.has(id) && !concealedIds.has(id),
      ),
    ),
  ].slice(0, STORY_BACKGROUND_CAP);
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
    stimulusRead:
      parsed.stimulusRead === null || parsed.stimulusRead === undefined
        ? null
        : {
            speechAct: parsed.stimulusRead.speechAct,
            targets: [
              ...new Set((parsed.stimulusRead.targets ?? []).filter((id) => present.has(id))),
            ],
          },
    background,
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

  const stimulusRead = sanitizeStoryStimulusRead(raw.stimulusRead);
  const background = sanitizeStoryBackground(raw.background);

  return {
    ...(dag !== undefined ? { dag } : {}),
    beatHint: typeof raw.beatHint === 'string' ? raw.beatHint : nodeBeatHint,
    ...(stimulusRead === undefined ? {} : { stimulusRead }),
    ...(background === undefined ? {} : { background }),
  };
}

const STORY_STIMULUS_SPEECH_ACTS = new Set([
  'question',
  'accusation',
  'request',
  'greeting',
  'statement',
  'other',
]);

// Ф2: локалка кладёт в stimulusRead мусор/лишние ключи (schema strict) — срезаем до {speechAct,
// targets}: кривой speechAct → 'other', targets → только строки. Не-объект/отсутствие → undefined
// (схема даст null). Фильтр targets ∩ present делает normalizeStoryReactorPlan (там есть present-set).
function sanitizeStoryStimulusRead(
  raw: unknown,
): { speechAct: string; targets: string[] } | undefined {
  if (!isStoryPlannerRecord(raw)) {
    return undefined;
  }

  const speechAct =
    typeof raw.speechAct === 'string' && STORY_STIMULUS_SPEECH_ACTS.has(raw.speechAct)
      ? raw.speechAct
      : 'other';
  const targets = Array.isArray(raw.targets)
    ? raw.targets.filter((entry): entry is string => typeof entry === 'string')
    : [];

  return { speechAct, targets };
}

// Ф4: background может прийти как ["id"] или как [{npcEntityId:"id"}] (план описывал объекты) — берём
// id из обеих форм, прочее отбрасываем. Не-массив/отсутствие → undefined (схема оставит поле пустым).
function sanitizeStoryBackground(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) {
    return undefined;
  }

  return raw
    .map((entry) => {
      if (typeof entry === 'string') {
        return entry;
      }

      return isStoryPlannerRecord(entry) && typeof entry.npcEntityId === 'string'
        ? entry.npcEntityId
        : null;
    })
    .filter((id): id is string => id !== null);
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

// Ф7 turn-taking (schisming): связные компоненты реактор-DAG (dependsOn как НЕориентированные рёбра) =
// параллельные разговоры. Планировщик, разбивая большую сцену, связывает собеседников внутри группы и
// НЕ связывает группы между собой ⇒ каждая связная компонента = отдельная нить. Порядок компонент и
// членов — по появлению в dag (детерминированно). Чистая функция над выходом планировщика.
export function computeStoryConversationClusters(
  dag: readonly StoryPlannerDagNode[],
): string[][] {
  const ids = dag.map((node) => node.npcEntityId);
  const idSet = new Set(ids);
  const parent = new Map<string, string>(ids.map((id) => [id, id]));

  const find = (start: string): string => {
    let root = start;

    for (
      let next = parent.get(root);
      next !== undefined && next !== root;
      next = parent.get(root)
    ) {
      root = next;
    }

    return root;
  };
  const union = (left: string, right: string): void => {
    const rootLeft = find(left);
    const rootRight = find(right);

    if (rootLeft !== rootRight) {
      parent.set(rootLeft, rootRight);
    }
  };

  for (const node of dag) {
    for (const dep of node.dependsOn) {
      if (idSet.has(dep)) {
        union(node.npcEntityId, dep);
      }
    }
  }

  const byRoot = new Map<string, string[]>();

  for (const id of ids) {
    const root = find(id);
    const members = byRoot.get(root);

    if (members === undefined) {
      byRoot.set(root, [id]);
    } else {
      members.push(id);
    }
  }

  // Порядок компонент — по минимальному индексу их члена в dag (стабильно и детерминированно).
  return [...byRoot.values()].sort(
    (left, right) =>
      Math.min(...left.map((id) => ids.indexOf(id))) -
      Math.min(...right.map((id) => ids.indexOf(id))),
  );
}

const STORY_PLANNER_RETRY_HINT =
  'Прошлый ответ не распарсился. Верни строго валидный JSON по схеме без markdown и пояснений.';

export function buildStoryPlannerMessages(input: {
  readonly plannerView: StoryPlannerSceneView;
  readonly stimulus: StoryPublicPlayerStimulus;
  readonly presentNpcs: readonly StoryActiveNpc[];
  // Читаемый состав для строки present (лейблы, «(игрок)»); omit — фолбэк на сырые id (back-compat).
  readonly presentLabels?: readonly string[];
  readonly addressedEntityIds: readonly string[];
  // B4/А1 (автономия): ambient-ход — нет реплики игрока, сцену двигают НПС по своей повестке.
  readonly ambient?: boolean;
  // Скрытое присутствие: действие игрока в visibleAction НЕВИДИМО для открытых персонажей сцены
  // (персонаж игрока скрыт — подслушивает/крадётся). Планировщику показываем настоящее действие,
  // но открытые НПС на него реагировать не могут.
  readonly stimulusConcealedFromScene?: boolean;
}): ProviderChatMessage[] {
  const { plannerView, stimulus, presentNpcs, addressedEntityIds } = input;
  const ambient = input.ambient === true;
  const hasConcealed = presentNpcs.some((npc) => npc.concealed === true);
  const addressed = new Set(addressedEntityIds);
  const formatSilenceTag = (turnsSinceLastSpoke: number | null | undefined): string => {
    if (turnsSinceLastSpoke === null || turnsSinceLastSpoke === undefined) {
      return ' [молчит всю сцену]';
    }
    if (turnsSinceLastSpoke <= 1) {
      return ' [говорил в прошлом ходу]';
    }

    return ` [молчит: ${turnsSinceLastSpoke}]`;
  };
  // Ф5: повисший вопрос на автора — открытый вопрос с askedByEntityId (в plannerView только open).
  // 9a пишет openQuestions ПОСЛЕ хода ⇒ вопрос в state с прошлого хода ⇒ автор его так и не закрыл ⇒
  // он повис (не нужно отдельного штампа времени).
  const danglingByEntityId = new Map<string, string>();
  for (const question of plannerView.openQuestions) {
    if (question.askedByEntityId !== undefined && !danglingByEntityId.has(question.askedByEntityId)) {
      danglingByEntityId.set(question.askedByEntityId, question.text);
    }
  }
  const formatDanglingTag = (entityId: string): string => {
    const text = danglingByEntityId.get(entityId);

    return text === undefined ? '' : ` [твой вопрос повис: «${text}»]`;
  };
  // Ф6: салиентность — стимул задел мотив НПС. В промпт идёт только ВИД мотива (цель/секрет), сам
  // приватный текст цели/секрета не рендерим, чтобы он не утёк в beatHint планировщика (→ писатель/НПС).
  const formatSalienceTag = (interest: StorySalienceTag | null | undefined): string => {
    if (interest === null || interest === undefined) {
      return '';
    }

    return interest.kind === 'goal' ? ' [задет: цель]' : ' [задет: секрет]';
  };
  // B4/А0+А2: стоячая повестка НПС — только метаданные (число активных целей + застой в ходах + флаг
  // драйва), приватный текст цели/драйва в промпт НЕ идёт (firewall). Тег показываем, когда есть повод:
  // активные цели или драйв. «застой N» (А2) — сколько ходов самая запущенная цель не двигалась;
  // показываем от 1 (0 = только что двинул, шум).
  const formatAgendaTag = (agenda: StoryNpcAgenda | null | undefined): string => {
    if (agenda === null || agenda === undefined) {
      return '';
    }

    const parts: string[] = [];

    if (agenda.activeGoalCount > 0) {
      const staleness =
        agenda.turnsSinceGoalProgress !== undefined && agenda.turnsSinceGoalProgress >= 1
          ? `, застой ${agenda.turnsSinceGoalProgress}`
          : '';
      parts.push(`целей ${agenda.activeGoalCount}${staleness}`);
    }
    if (agenda.hasDrive) {
      parts.push('драйв');
    }

    return parts.length === 0 ? '' : ` [повестка: ${parts.join(', ')}]`;
  };
  // Осознание сцены (Волна 1): наблюдаемое состояние НПС — планнер учитывает физику при выборе
  // реакторов («без сознания» — не кандидат на бодрую реплику).
  const formatConditionTag = (conditionTags: readonly string[] | undefined): string => {
    if (conditionTags === undefined || conditionTags.length === 0) {
      return '';
    }

    return ` [состояние: ${conditionTags.join(', ')}]`;
  };

  return [
    {
      role: 'system',
      content: [
        'запрос планировщика интерактивной сцены',
        'Ты планировщик. Не пиши прозу и не играй за персонажей.',
        ...(ambient
          ? [
              'ВАЖНО: хода игрока в этот момент НЕТ — сцена движется сама (visibleAction: none). НЕ жди реплики игрока и не выдумывай её за него. Выбери 1–2 НПС с самой сильной СОБСТВЕННОЙ повесткой прямо сейчас — у кого назрела цель ([повестка: …]), повис вопрос ([твой вопрос повис: …]) или кто давно молчит и имеет повод ([молчит: N]) — и пусть они ИНИЦИИРУЮТ действие/реплику к своей цели, а не реагируют на пустоту. Если явного повода нет ни у кого — слово берёт самый инициативный, продвигая свою линию.',
            ]
          : []),
        'Из присутствующих НПС выбери, кто РЕАЛЬНО реагирует в этот ход, и упорядочь их.',
        'Реагируют только те, у кого есть весомый повод действовать или говорить прямо сейчас — обычно немного, не вся сцена разом: в живой сцене большинство молчит или остаётся на фоне. Но не срезай искусственно до одного-двух: включи всех, кто реально вовлечён в этот момент.',
        'Кто не реагирует — НЕ добавляй его в dag (он промолчит). Каждый узел dag = один реагирующий НПС.',
        'НПС, отмеченных [адресован], игрок назвал напрямую — их включай обязательно.',
        'dependsOn[B]=[A] означает «B реагирует после того, как услышал публичный выход A». Нет ребра — НПС независимы.',
        'initiative=true — у НПС есть пространство проявить инициативу (рекомендация, не приказ).',
        'Уровень инициативы (low/med/high) — мягкий приор: high скорее берёт слово, low молчит, если повода нет.',
        'Давно молчащий НПС ([молчит: N]/[молчит всю сцену]) вступает, только если есть весомый повод; но при равном поводе предпочти его недавно говорившему ([говорил в прошлом ходу]) — так слово естественно ротируется, а не залипает на одном.',
        'НПС с пометкой [твой вопрос повис: «…»] задал вопрос, оставшийся без ответа — это веский повод дать ему слово снова, чтобы он вернулся к своей нити (повторил/переформулировал вопрос или отреагировал на то, что его проигнорировали).',
        'НПС с пометкой [задет: цель]/[задет: секрет] — стимул задевает его цель или секрет (скрытую мотивацию): это сильный повод для самовыбора, он скорее вступит — словом (задета цель) или заметным уклонением/защитой (задет секрет). Не раскрывай саму мотивацию в beatHint — это скрытое знание.',
        'НПС с пометкой [повестка: …] — у него есть незакрытая цель или волевой драйв: своя повестка, толкающая действовать даже без прямого повода в стимуле. При равном раскладе предпочти дать слово тому, у кого есть повестка, — он не просто реагирует, а преследует своё. Чем выше «застой N» в повестке, тем дольше его цель не двигалась — тем сильнее повод дать ему слово (особенно когда хода игрока нет), чтобы он продвинул её сам; после того как он возьмёт слово, застой обнулится и очередь естественно перейдёт к другому.',
        'Разбери стимул игрока в stimulusRead: speechAct (question|accusation|request|greeting|statement|other) и targets — id тех present-НПС, к кому стимул обращён ПО СМЫСЛУ, даже без имени (напр. «кто из вас взял ключ?» → все, кто мог; обвинение → обвиняемый). Вопрос/обвинение/просьба обязывают смыслового адресата отреагировать — словом или заметным уклонением; включи его в dag.',
        'background — id present-НПС, которые НЕ берут слово (их НЕТ в dag), но заметно реагируют НЕВЕРБАЛЬНО на фоне (кивок, усмешка, переглядывание). Так двор остаётся живым без реплик. Обычно 0–4; не дублируй с dag.',
        ...(hasConcealed
          ? [
              'НПС с пометкой [СКРЫТ] тайно присутствует в сцене (подслушивает) — остальные о нём НЕ знают. НЕ давай ему слова в открытом диалоге и не ставь его в background: другие не могут ему отвечать или его замечать. Включай его в dag только если происходящее его по-настоящему задевает (он отреагирует скрытно — мыслью, наблюдением) или если ему пора сознательно раскрыться. Не упоминай скрытого в beatHint.',
            ]
          : []),
        ...(input.stimulusConcealedFromScene === true
          ? [
              'ВАЖНО: персонаж игрока в сцене СКРЫТ — открытые персонажи НЕ видят и НЕ слышат его действие из visibleAction (для них его здесь нет). Не выбирай реакторов «в ответ игроку» и не строй адресацию на него: открытые НПС продолжают свою линию сцены, как будто игрока нет. visibleAction учитывай только для скрытых участников.',
            ]
          : []),
        ...(presentNpcs.length >= STORY_SCHISMING_MIN_PRESENT ? [STORY_SCHISMING_RULE] : []),
        'beatHint — короткая подсказка «куда двигать сцену», необязательна.',
        'OOC — авторская директива на ход (учитывай, кому реагировать и в каком порядке), но это не действие персонажа.',
        'Верни строго JSON без markdown.',
        'JSON shape: {"dag":[{"npcEntityId":"...","dependsOn":["..."],"initiative":false}],"beatHint":null,"stimulusRead":{"speechAct":"question","targets":["..."]},"background":["..."]}',
      ].join('\n'),
    },
    {
      role: 'user',
      content: [
        `location: ${plannerView.location}`,
        `present: ${formatStoryList(input.presentLabels ?? plannerView.present)}`,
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
              npc.concealed === true ? ' [СКРЫТ — подслушивает, остальные о нём не знают]' : ''
            }${
              addressed.has(npc.entityId) ? ' [адресован]' : ''
            }${formatSilenceTag(npc.turnsSinceLastSpoke)}${formatDanglingTag(npc.entityId)}${formatSalienceTag(npc.salientInterest)}${formatAgendaTag(npc.agenda)}${formatConditionTag(npc.conditionTags)}`,
        ),
      ].join('\n'),
    },
  ];
}

function formatStoryList(values: readonly string[]): string {
  return values.length === 0 ? 'none' : values.join(' | ');
}
