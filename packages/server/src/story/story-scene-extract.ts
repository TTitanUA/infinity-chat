import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import type { JsonValue } from '@shared/ipc';
import {
  formatStorySceneConditionLines,
  type StoryNpcPublicOutput,
  type StorySceneSharedMemory,
} from '@shared/story-scene-memory';
import type { StoryPublicPlayerStimulus } from '@shared/story-turn-firewall';
import {
  deriveStorySceneGoalId,
  formatStoryScenePositionSummary,
  type StoryMechanicsStateDelta,
  type StorySceneBeat,
  type StorySceneChangeEntry,
  type StorySceneConditionDelta,
  type StorySceneGoalDelta,
  type StorySceneObjectState,
  type StorySceneOpenQuestion,
  type StoryScenePosition,
} from '@shared/story-state';
import { extractStoryJsonObject, toStoryStageTrace, type StoryStageTrace } from './story-llm-json';

/**
 * Сценовый экстракт хода v2 (шаг 9a пайплайна — см. `00plans/story-turn-loop-v2-plan.md`).
 *
 * Фоновый проход после прозы: из финальной прозы + действия игрока + публичных выходов НПС строит
 * дельту общего стейта сцены (location/timeBlock/currentThread/beats/openQuestions/positions/
 * objectStates) и пишет её в снапшот. Это и есть петля «ход N пишет → ход N+1 читает», которая
 * лечит дрейф: beats/openQuestions/позиции накапливаются между ходами, а не теряются.
 *
 * Локалка плохо держит строгий JSON, поэтому парсинг прощающий (любой JSON-объект → дельта,
 * кривые элементы массивов отбрасываются), retry×3 → degrade. Дельта собирается ЧИСТОЙ функцией
 * `buildStorySceneStateDelta` поверх распарсенного черновика — её и покрываем тестами.
 */

export const STORY_SCENE_EXTRACT_MAX_ATTEMPTS = 3;

export type StorySceneExtractionDraft = {
  readonly location: string | null;
  readonly timeBlock: string | null;
  readonly currentThread: string | null;
  readonly beats: readonly string[];
  readonly newQuestions: readonly string[];
  readonly resolvedQuestionIds: readonly string[];
  readonly positions: readonly StorySceneExtractionPositionDraft[];
  readonly objectStates: readonly StorySceneExtractionObjectStateDraft[];
  readonly conditions: readonly StorySceneExtractionConditionDraft[];
  readonly goals: readonly StorySceneExtractionGoalDraft[];
  // Ф5 (G-A): персонажи, явно и окончательно покинувшие локацию в этом ходе (см. buildStorySceneStateDelta
  // → buildStorySceneDeparturesDelta для код-гардов резолва/лексического гейта/неудаляемости игрока).
  readonly departures: readonly StorySceneExtractionDepartureDraft[];
  // Осознание сцены (Волна 2): персонажи, явно вошедшие/вернувшиеся в локацию в этом ходе.
  // Симметрия departures: лексический гейт по маркеру прихода + резолв ТОЛЬКО по известному
  // ростеру сцены (participants ∪ actors) — писатель не может «завести» в present незнакомца.
  readonly arrivals: readonly StorySceneExtractionArrivalDraft[];
  // Скрытое присутствие: кто в этом ходе спрятался/затаился (conceals) и кого из скрытых заметили
  // или кто сам себя выдал (reveals). Лексические гейты + резолв по present/скрытым — в билдере.
  readonly conceals: readonly StorySceneExtractionConcealmentDraft[];
  readonly reveals: readonly StorySceneExtractionConcealmentDraft[];
};

// Позы v2: событие движения/переодевания, а НЕ пере-съёмка позы. Заполнены только реально
// изменившиеся слоты; null — слот не менялся (липнет из прежнего положения).
export type StorySceneExtractionPositionDraft = {
  readonly who: string;
  readonly pose: string | null;
  readonly anchor: string | null;
  readonly outfit: string | null;
};

export type StorySceneExtractionObjectStateDraft = {
  readonly label: string;
  readonly state: string;
};

export type StorySceneExtractionConditionDraft = {
  readonly who: string;
  readonly op: 'add' | 'clear';
  readonly tag: string;
  readonly severity: string | null;
  readonly note: string | null;
  // Видно ли состояние постороннему взглядом (осознание сцены): true → visibility:'observable'
  // (доходит соседям-НПС/планнеру), false → 'internal', null (модель не ответила) → поле не
  // ставим = скрыто по безопасному дефолту.
  readonly visible: boolean | null;
};

export type StorySceneExtractionGoalDraft = {
  readonly who: string;
  readonly op: 'add' | 'close';
  readonly text: string;
};

export type StorySceneExtractionDepartureDraft = {
  readonly who: string;
  readonly reason: string | null;
};

export type StorySceneExtractionArrivalDraft = {
  readonly who: string;
  readonly reason: string | null;
};

export type StorySceneExtractionConcealmentDraft = {
  readonly who: string;
  readonly reason: string | null;
};

export type ExtractStorySceneStateInput = {
  readonly adapter: ProviderAdapter;
  readonly providerId: string;
  readonly model: string;
  readonly settings: JsonValue;
  readonly signal?: AbortSignal;
  readonly shared: StorySceneSharedMemory;
  readonly stimulus: StoryPublicPlayerStimulus;
  readonly npcPublicOutputs: readonly StoryNpcPublicOutput[];
  readonly narratorProse: string;
  readonly entityLabels?: ReadonlyMap<string, string>;
  // entityId → собственное имя персонажа (attributes.name). Нужно, чтобы экстракт говорил с моделью
  // именами из прозы («Артём»), а резолвер who→id умел сопоставлять имя, а не только роль-label.
  readonly entityNames?: ReadonlyMap<string, string>;
  // Текущие активные цели на сцену на холдера (scene.goals → тексты). Показываем экстракту, чтобы он
  // мог закрывать достигнутые/брошенные цели дословной копией текста (Ф4.3). Только для промпта.
  readonly goalsByEntityId?: ReadonlyMap<string, readonly string[]>;
  // Осознание сцены (Волна 2): полный известный ростер сцены (participants ∪ actors) — в промпте
  // рендерится список «за сценой» (кандидаты на arrivals). Omit → блок не печатается.
  readonly rosterEntityIds?: readonly string[];
  readonly captureTrace?: (trace: StoryStageTrace) => void;
};

export type ExtractStorySceneStateResult =
  | { readonly ok: true; readonly draft: StorySceneExtractionDraft; readonly rawText: string }
  | { readonly ok: false; readonly error: string; readonly rawText: string };

export async function extractStorySceneState(
  input: ExtractStorySceneStateInput,
): Promise<ExtractStorySceneStateResult> {
  const baseMessages = buildStorySceneExtractMessages(input);
  let lastContent = '';

  for (let attempt = 1; attempt <= STORY_SCENE_EXTRACT_MAX_ATTEMPTS; attempt += 1) {
    const messages =
      attempt === 1
        ? baseMessages
        : [...baseMessages, { role: 'system' as const, content: STORY_SCENE_EXTRACT_RETRY_HINT }];

    try {
      const completion = await input.adapter.completeChat({
        providerId: input.providerId,
        model: input.model,
        settings: input.settings,
        messages,
        signal: input.signal ?? new AbortController().signal,
      });
      input.captureTrace?.(
        toStoryStageTrace(messages, completion.content, {
          providerId: input.providerId,
          model: input.model,
        }),
      );
      lastContent = completion.content;

      const draft = parseStorySceneExtraction(completion.content);

      if (draft !== null) {
        return { ok: true, draft, rawText: completion.content };
      }
    } catch (error) {
      lastContent = formatStorySceneExtractError(error);
    }
  }

  return {
    ok: false,
    error: 'Сценовый экстракт не вернул валидный JSON за 3 попытки.',
    rawText: lastContent,
  };
}

const STORY_SCENE_EXTRACT_RETRY_HINT =
  'Прошлый ответ не распарсился. Верни строго валидный JSON по схеме без markdown и пояснений.';

/**
 * Прощающий разбор ответа модели: любой JSON-объект → черновик (поля коэрсятся, кривые элементы
 * массивов молча отбрасываются). null — только если JSON-объекта в ответе нет вовсе.
 */
export function parseStorySceneExtraction(rawText: string): StorySceneExtractionDraft | null {
  const extracted = extractStoryJsonObject(rawText);

  if (!isStoryRecord(extracted)) {
    return null;
  }

  return {
    location: coerceNullableString(extracted.location, 200),
    timeBlock: coerceNullableString(extracted.timeBlock, 120),
    currentThread: coerceNullableString(extracted.currentThread, 400),
    beats: coerceStringArray(extracted.beats, 8, 400),
    newQuestions: coerceStringArray(
      extracted.newQuestions ?? extracted.openQuestions,
      8,
      400,
    ),
    resolvedQuestionIds: coerceStringArray(
      extracted.resolvedQuestionIds ?? extracted.resolvedQuestions,
      16,
      80,
    ),
    positions: coercePositionDrafts(extracted.movements ?? extracted.positions),
    objectStates: coerceObjectStateDrafts(extracted.objectStates),
    conditions: coerceConditionDrafts(extracted.conditions),
    goals: coerceGoalDrafts(extracted.goals),
    departures: coerceDepartureDrafts(extracted.departures),
    arrivals: coerceArrivalDrafts(extracted.arrivals ?? extracted.entered ?? extracted.returned),
    conceals: coerceConcealmentDrafts(
      extracted.conceals ?? extracted.hidden ?? extracted.concealments,
    ),
    reveals: coerceConcealmentDrafts(
      extracted.reveals ?? extracted.revealed ?? extracted.discovered,
    ),
  };
}

/**
 * Чистая сборка дельты стейта сцены из черновика. Скаляры заменяют значение при изменении; beats —
 * append с дедупом по тексту; openQuestions — новые (свежие id) + закрытие существующих по id;
 * positions — маппинг имени в entityId (неузнанные отбрасываются); objectStates — upsert по id из
 * метки. Возвращает null, если за ход ничего не изменилось.
 */
export function buildStorySceneStateDelta(input: {
  readonly shared: StorySceneSharedMemory;
  readonly draft: StorySceneExtractionDraft;
  readonly turnIndex: number;
  readonly entityLabels?: ReadonlyMap<string, string>;
  readonly entityNames?: ReadonlyMap<string, string>;
  // Ф5 turn-taking: публичные выходы НПС этого хода — для детерминированной атрибуции «кто задал вопрос».
  readonly npcPublicOutputs?: readonly StoryNpcPublicOutput[];
  // Ф5 (G-A): текст прозы хода — лексический гейт departures (страховка от галлюцинации без текстовой
  // опоры). Без него (не передан) departures не применяются, как будто гейт не пройден.
  readonly narratorProse?: string;
  // Ф5 (G-A): игрок неудаляем нарративным уходом — тот же гард, что resolveStoryOocPresenceOverride
  // держит для OOC (см. story-ooc-presence.ts:111-116). undefined/null → гард не сработает по игроку
  // конкретно (present всё равно не опустошается ниже одного персонажа).
  readonly playerRoleEntityId?: string | null;
  // Осознание сцены (Волна 2): полный известный ростер сцены (participants ∪ actors) — скоуп
  // резолва arrivals (возврат/вход по имени резолвится ШИРЕ present, но только в известных).
  // Omit → arrivals не применяются (back-compat).
  readonly rosterEntityIds?: readonly string[];
  // Скрытое присутствие: пост-OOC база скрытых этого хода + детерминированные раскрытия («скрытый
  // публично заговорил» — из пайплайна, без лексического гейта: это выход агента, не проза).
  // Omit → база берётся из shared.concealedPresent, детерминированных раскрытий нет.
  readonly concealment?: {
    readonly concealedEntityIds: readonly string[];
    readonly revealedEntityIds: readonly string[];
  };
}): StoryMechanicsStateDelta | null {
  const { shared, draft } = input;
  const turnIndex = Number.isFinite(input.turnIndex) && input.turnIndex >= 0 ? input.turnIndex : 0;
  const scene: NonNullable<StoryMechanicsStateDelta['scene']> = {};
  // Журнал структурных перемен этого хода (смена места / уходы / приходы) — собирается по всем
  // билдерам и пишется одним полем в конце.
  const sceneChangeEntries: StorySceneChangeEntry[] = [];
  const prose = input.narratorProse ?? '';

  // Индекс who→entityId строим ОДИН раз и скоупим на присутствующих: абстрактные сущности кодекса
  // (Rule/Quest и т.п.) не «present», поэтому имя персонажа («Артём») больше не может разрешиться в
  // правило вроде «Артем проходит путь трансформации…». См. buildStoryNameToIdIndex.
  const idByName = buildStoryNameToIdIndex(shared.present, input.entityLabels, input.entityNames);

  const location = draft.location?.trim() ?? '';
  if (location.length > 0 && location !== shared.location.trim()) {
    // Гейт дрейфа локации (Волна 2): при наличии прозы смена места применяется ТОЛЬКО с лексическим
    // маркером перемещения — без него локалка «переезжала» сцену простым парафразом названия
    // («Таверна» → «зал таверны у камина»). Без прозы (легаси-вызовы) — прежнее поведение. Смена
    // журналируется в sceneChanges (раньше это делал только пульт).
    if (prose.trim().length === 0 || STORY_SCENE_MOVEMENT_LEXICAL_GATE.test(prose)) {
      scene.location = location;
      sceneChangeEntries.push({ turnIndex, kind: 'location-changed', detail: `Локация: ${location}` });
    }
  }

  const timeBlock = draft.timeBlock?.trim() ?? '';
  if (timeBlock.length > 0 && timeBlock !== (shared.timeBlock ?? '').trim()) {
    scene.timeBlock = timeBlock;
  }

  const currentThread = draft.currentThread?.trim() ?? '';
  if (currentThread.length > 0 && currentThread !== (shared.currentThread ?? '').trim()) {
    scene.currentThread = currentThread;
  }

  const beats = buildStorySceneBeatsDelta(shared, draft, turnIndex);
  if (beats.length > 0) {
    scene.beats = beats;
  }

  // Ф5 turn-taking: кто задал вопрос в этот ход — детерминированно (единственный реактор с «?» в line).
  const askerEntityId = resolveStoryQuestionAsker(input.npcPublicOutputs ?? []);
  const openQuestions = buildStorySceneOpenQuestionsDelta(
    shared,
    draft,
    input.entityNames,
    input.entityLabels,
    askerEntityId,
  );
  if (openQuestions.length > 0) {
    scene.openQuestions = openQuestions;
  }

  const positions = buildStoryScenePositionsDelta(draft, idByName, prose);
  if (positions.length > 0) {
    scene.positions = positions;
  }

  const objectStates = buildStorySceneObjectStatesDelta(draft);
  if (objectStates.length > 0) {
    scene.objectStates = objectStates;
  }

  const conditionDeltas = buildStorySceneConditionsDelta(draft, idByName, turnIndex);
  if (conditionDeltas.length > 0) {
    scene.conditionDeltas = conditionDeltas;
  }

  const goalDeltas = buildStorySceneGoalsDelta(draft, idByName, turnIndex);
  if (goalDeltas.length > 0) {
    scene.goalDeltas = goalDeltas;
  }

  // Ф5 (G-A): нарративный уход из прозы → сужение present (код-гарды: резолв только по present-скоупу,
  // игрок неудаляем, лексический гейт на маркер ухода, не опустошаем сцену).
  const departures = buildStorySceneDeparturesDelta({
    shared,
    departures: draft.departures,
    idByName,
    entityLabels: input.entityLabels,
    entityNames: input.entityNames,
    playerRoleEntityId: input.playerRoleEntityId ?? null,
    narratorProse: prose,
    turnIndex,
  });
  let nextPresent: string[] | null = null;
  const departedEntityIds = new Set<string>();

  if (departures !== null) {
    nextPresent = departures.present;
    sceneChangeEntries.push(...departures.sceneChanges);

    // Уход снимает и позу ушедшего: merge позиций — upsert без удаления, иначе поза «застревает»
    // и всплывает при возврате персонажа (осознание сцены, Волна 2).
    const remaining = new Set(departures.present);

    for (const entityId of shared.present) {
      if (!remaining.has(entityId)) {
        departedEntityIds.add(entityId);
      }
    }
    if (departedEntityIds.size > 0) {
      scene.positionClears = [...departedEntityIds].slice(0, 16);
    }
  }

  // Осознание сцены (Волна 2): нарративный приход/возврат из прозы → РАСШИРЕНИЕ present. Симметрия
  // departures: лексический гейт по маркеру прихода, резолв только по известному ростеру сцены
  // (participants ∪ actors), ушедшие В ЭТОМ ЖЕ ходу не возвращаются (сужение побеждает). Раньше
  // present умел только сужаться — введённый писателем вернувшийся персонаж выпадал из кадра, а
  // писателю ещё и говорили «Покинули сцену — не возвращай».
  const arrivals = buildStorySceneArrivalsDelta({
    basePresent: nextPresent ?? [...shared.present],
    excludeEntityIds: departedEntityIds,
    arrivals: draft.arrivals ?? [],
    rosterEntityIds: input.rosterEntityIds ?? [],
    entityLabels: input.entityLabels,
    entityNames: input.entityNames,
    narratorProse: prose,
    turnIndex,
  });

  if (arrivals !== null) {
    nextPresent = arrivals.present;
    sceneChangeEntries.push(...arrivals.sceneChanges);
  }

  if (nextPresent !== null) {
    scene.present = nextPresent;
  }

  // Скрытое присутствие: детерминированные раскрытия + нарративные conceals/reveals с лексическими
  // гейтами. База — пост-OOC набор скрытых (shared уже несёт его); эффективный present — после
  // departures/arrivals этого хода.
  const concealment = buildStorySceneConcealmentDelta({
    baseConcealed: input.concealment?.concealedEntityIds ?? shared.concealedPresent ?? [],
    deterministicReveals: input.concealment?.revealedEntityIds ?? [],
    conceals: draft.conceals ?? [],
    reveals: draft.reveals ?? [],
    effectivePresent: nextPresent ?? [...shared.present],
    storedConcealed: shared.concealedPresent ?? [],
    idByName,
    entityLabels: input.entityLabels,
    entityNames: input.entityNames,
    narratorProse: prose,
    turnIndex,
  });

  if (concealment !== null) {
    scene.concealedPresent = concealment.concealedPresent;
    sceneChangeEntries.push(...concealment.sceneChanges);
  }
  if (sceneChangeEntries.length > 0) {
    // Кап дельта-схемы: sceneChanges ≤ 8 за ход.
    scene.sceneChanges = sceneChangeEntries.slice(0, 8);
  }

  if (Object.keys(scene).length === 0) {
    return null;
  }

  return {
    version: 1,
    stats: [],
    flags: [],
    scene,
    debug: { mechanicsUsed: ['scene-extract-v2'], rationale: '' },
  };
}

function buildStorySceneBeatsDelta(
  shared: StorySceneSharedMemory,
  draft: StorySceneExtractionDraft,
  turnIndex: number,
): StorySceneBeat[] {
  const seen = new Set(shared.beats.map((beat) => normalizeStoryText(beat.text)));
  const beats: StorySceneBeat[] = [];

  draft.beats.forEach((text, index) => {
    const trimmed = text.trim();
    const key = normalizeStoryText(trimmed);

    if (trimmed.length === 0 || seen.has(key)) {
      return;
    }

    seen.add(key);
    beats.push({ id: `b-${turnIndex}-${index}`, text: trimmed, turnIndex });
  });

  // Дельта-схема снапшота ограничивает beats 8 за ход.
  return beats.slice(0, 8);
}

// Ф5 turn-taking: детерминированный «автор реплики, породившей вопрос».
// 1) Явный вопрос («?») ровно у ОДНОГО реактора → он автор. Несколько спросили → неоднозначно.
// 2) Никто не оформил через «?», но реактор РОВНО ОДИН → он автор любой поднятой в этот ход нити
//    (интрига чаще всего его — он единственный активный НПС). При нескольких реакторах → без атрибуции.
// Так атрибуция срабатывает и на «амбиентных» интригах одиночного реактора, а не только на буквальном «?».
function resolveStoryQuestionAsker(
  npcPublicOutputs: readonly StoryNpcPublicOutput[],
): string | undefined {
  const askers = npcPublicOutputs.filter((output) => (output.line ?? '').includes('?'));

  if (askers.length === 1) {
    return askers[0]?.entityId;
  }
  if (askers.length > 1) {
    return undefined;
  }

  return npcPublicOutputs.length === 1 ? npcPublicOutputs[0]?.entityId : undefined;
}

function buildStorySceneOpenQuestionsDelta(
  shared: StorySceneSharedMemory,
  draft: StorySceneExtractionDraft,
  entityNames: ReadonlyMap<string, string> | undefined,
  entityLabels: ReadonlyMap<string, string> | undefined,
  askerEntityId: string | undefined,
): StorySceneOpenQuestion[] {
  const existingById = new Map(shared.openQuestions.map((question) => [question.id, question]));
  const openTexts = new Set(
    shared.openQuestions
      .filter((question) => question.status === 'open')
      .map((question) => normalizeStoryText(question.text)),
  );
  const upserts: StorySceneOpenQuestion[] = [];
  const usedIds = new Set<string>();

  for (const rawId of draft.resolvedQuestionIds) {
    const existing = existingById.get(rawId.trim());

    if (existing !== undefined && existing.status === 'open' && !usedIds.has(existing.id)) {
      usedIds.add(existing.id);
      upserts.push({
        id: existing.id,
        text: existing.text,
        status: 'resolved',
        // Сохраняем тег адресатов при закрытии (resolved НПС не показывается, но read-model чист).
        ...(existing.aboutEntityIds !== undefined && existing.aboutEntityIds.length > 0
          ? { aboutEntityIds: existing.aboutEntityIds }
          : {}),
        // Ф5: сохраняем автора вопроса при закрытии (для чистоты read-model/истории).
        ...(existing.askedByEntityId === undefined
          ? {}
          : { askedByEntityId: existing.askedByEntityId }),
      });
    }
  }

  for (const rawText of draft.newQuestions) {
    const trimmed = rawText.trim();
    const key = normalizeStoryText(trimmed);

    if (trimmed.length === 0 || openTexts.has(key)) {
      continue;
    }

    const id = stableStorySlugId('q', trimmed);

    if (usedIds.has(id)) {
      continue;
    }

    usedIds.add(id);
    openTexts.add(key);

    // № 9 п.6: проставляем «о ком вопрос» по именам в тексте. Пусто → вопрос остаётся сцен-широким.
    const aboutEntityIds = matchStoryOpenQuestionEntityIds(trimmed, entityNames, entityLabels);
    upserts.push({
      id,
      text: trimmed,
      status: 'open',
      ...(aboutEntityIds.length > 0 ? { aboutEntityIds } : {}),
      // Ф5: кто задал вопрос — если ход дал однозначного «спрашивающего» реактора.
      ...(askerEntityId === undefined ? {} : { askedByEntityId: askerEntityId }),
    });
  }

  // Дельта-схема снапшота ограничивает openQuestions 12 за ход.
  return upserts.slice(0, 12);
}

// № 9 п.6: детерминированный сигнал «о ком вопрос» — какие сущности упомянуты в тексте по имени или
// роли (целым словом, а многословные имена — фразой целиком). Без LLM, тот же набор поверхностей,
// что и индекс имён. Нет совпадения → пусто → вопрос сцен-широкий (fail-safe: видят все НПС).
function matchStoryOpenQuestionEntityIds(
  text: string,
  entityNames: ReadonlyMap<string, string> | undefined,
  entityLabels: ReadonlyMap<string, string> | undefined,
): string[] {
  const normalizedText = normalizeStoryText(text);

  if (normalizedText.length === 0 || (entityNames === undefined && entityLabels === undefined)) {
    return [];
  }

  const words = new Set(normalizedText.split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 0));
  const scopeIds = new Set<string>([
    ...(entityNames?.keys() ?? []),
    ...(entityLabels?.keys() ?? []),
  ]);
  const matched: string[] = [];

  for (const entityId of scopeIds) {
    const isMentioned = [entityNames?.get(entityId), entityLabels?.get(entityId)].some(
      (surface) => {
        const norm = normalizeStoryText(surface ?? '');

        if (norm.length === 0) {
          return false;
        }

        // Многословное имя матчим фразой целиком; односложное — целым словом, чтобы «Ан» не
        // цеплялось к «Анна», а роль не ловилась как случайная подстрока.
        return norm.includes(' ') ? normalizedText.includes(norm) : words.has(norm);
      },
    );

    if (isMentioned) {
      matched.push(entityId);
    }
  }

  return matched.slice(0, 8);
}

// Позы v2: лексический гейт на событие движения/переодевания — изменения положения применяются
// ТОЛЬКО когда в прозе хода есть явный глагол движения/позы/одежды. Без маркера весь набор
// отбрасывается: локалка иначе «переразбирала» позы каждый ход и они дрейфовали без события
// («сидела за столом» → «стоит», хотя по сюжету никто не вставал).
const STORY_SCENE_POSE_EVENT_LEXICAL_GATE =
  /встал|встала|встали|встаёт|сел|села|сели|садится|усел|поднял(ся|ась|ись)|поднимается|опустил(ся|ась|ись)|лёг|легла|легли|ложится|подош(ёл|ла|ли)|подходит|отош(ёл|ла|ли)|отходит|шагнул|шагает|двинул|перес(ел|ела|ели)|переместил|побежал|побежала|бежит|бегает|пошёл|пошла|пошли|идёт|направил|прислонил|обернул(ся|ась)|поверну|склонил|выпрямил|опёр(ся|лась)|облокотил|присел|привстал|отпрянул|метнул(ся|ась)|надел|надела|снял|сняла|сняли|накинул|набросил|переоде|промок|вымок|порвал|разорвал|сбросил|застегнул|расстегнул|закутал/i;

function buildStoryScenePositionsDelta(
  draft: StorySceneExtractionDraft,
  idByName: ReadonlyMap<string, string>,
  narratorProse: string,
): StoryScenePosition[] {
  if (draft.positions.length === 0) {
    return [];
  }

  // Гейт применяем только при наличии прозы (легаси-вызовы без прозы — прежнее поведение).
  if (
    narratorProse.trim().length > 0 &&
    !STORY_SCENE_POSE_EVENT_LEXICAL_GATE.test(narratorProse)
  ) {
    return [];
  }

  const positions: StoryScenePosition[] = [];
  const seen = new Set<string>();

  for (const draftPosition of draft.positions) {
    const entityId = resolveStoryEntityIdByName(draftPosition.who, idByName);

    if (entityId === null || seen.has(entityId)) {
      continue;
    }

    const pose = draftPosition.pose?.trim() ?? '';
    const anchor = draftPosition.anchor?.trim() ?? '';
    const outfit = draftPosition.outfit?.trim() ?? '';

    if (pose.length === 0 && anchor.length === 0 && outfit.length === 0) {
      continue;
    }

    seen.add(entityId);
    // Только изменившиеся слоты: отсутствующие сохранит по-слотовый merge (липкость).
    positions.push({
      entityId,
      ...(pose.length > 0 ? { pose } : {}),
      ...(anchor.length > 0 ? { anchor } : {}),
      ...(outfit.length > 0 ? { outfit } : {}),
    });
  }

  // Дельта-схема снапшота ограничивает positions 16 за ход.
  return positions.slice(0, 16);
}

function buildStorySceneObjectStatesDelta(
  draft: StorySceneExtractionDraft,
): StorySceneObjectState[] {
  const objectStates: StorySceneObjectState[] = [];
  const seen = new Set<string>();

  for (const draftObject of draft.objectStates) {
    const label = draftObject.label.trim();
    const state = draftObject.state.trim();

    if (label.length === 0 || state.length === 0) {
      continue;
    }

    const id = stableStorySlugId('obj', label);

    if (seen.has(id)) {
      continue;
    }

    seen.add(id);
    objectStates.push({ id, label, state });
  }

  // Дельта-схема снапшота ограничивает objectStates 16 за ход.
  return objectStates.slice(0, 16);
}

function buildStorySceneConditionsDelta(
  draft: StorySceneExtractionDraft,
  idByName: ReadonlyMap<string, string>,
  turnIndex: number,
): StorySceneConditionDelta[] {
  const deltas: StorySceneConditionDelta[] = [];
  const seen = new Set<string>();

  for (const draftCondition of draft.conditions) {
    const entityId = resolveStoryEntityIdByName(draftCondition.who, idByName);
    const tag = draftCondition.tag.trim();

    if (entityId === null || tag.length === 0) {
      continue;
    }

    const key = `${entityId}::${draftCondition.op}::${normalizeStoryText(tag)}`;

    if (seen.has(key)) {
      continue;
    }

    seen.add(key);

    const severity = draftCondition.severity?.trim() ?? '';
    const note = draftCondition.note?.trim() ?? '';

    deltas.push({
      entityId,
      op: draftCondition.op,
      tag,
      // `since` и детали ставим только при add; clear лишь снимает тег по (entityId, tag).
      ...(draftCondition.op === 'add' ? { since: turnIndex } : {}),
      ...(draftCondition.op === 'add' && severity.length > 0 ? { severity } : {}),
      ...(draftCondition.op === 'add' && note.length > 0 ? { note } : {}),
      // Видимость: только явный boolean от модели; null/отсутствие → поле не ставим (скрыто по
      // дефолту).
      ...(draftCondition.op === 'add' && typeof draftCondition.visible === 'boolean'
        ? { visibility: draftCondition.visible ? ('observable' as const) : ('internal' as const) }
        : {}),
    });

    if (deltas.length >= 32) {
      break;
    }
  }

  return deltas;
}

// Цель идентифицируется детерминированным id из текста (slug). add ставит цель с `since` из хода;
// close снимает её по id, выведенному из дословно скопированного текста (см. промпт). Дедуп по
// (entityId, op, id) — повтор одной цели за ход не плодит дельт.
function buildStorySceneGoalsDelta(
  draft: StorySceneExtractionDraft,
  idByName: ReadonlyMap<string, string>,
  turnIndex: number,
): StorySceneGoalDelta[] {
  const deltas: StorySceneGoalDelta[] = [];
  const seen = new Set<string>();

  for (const draftGoal of draft.goals) {
    const entityId = resolveStoryEntityIdByName(draftGoal.who, idByName);
    const text = draftGoal.text.trim();

    if (entityId === null || text.length === 0) {
      continue;
    }

    const goalId = deriveStorySceneGoalId(text);
    const key = `${entityId}::${draftGoal.op}::${goalId}`;

    if (seen.has(key)) {
      continue;
    }

    seen.add(key);

    deltas.push(
      draftGoal.op === 'close'
        ? { entityId, op: 'close', id: goalId }
        : { entityId, op: 'add', id: goalId, text, since: turnIndex },
    );

    if (deltas.length >= 32) {
      break;
    }
  }

  return deltas;
}

// Ф5 (G-A): консервативный лексический гейт на нарративный уход — departures применяются ТОЛЬКО когда
// в прозе хода есть явный текстовый маркер ухода. Страховка от того, что 9a-экстракт (локалка) вернёт
// departures без реальной текстовой опоры («бред»/галлюцинация) — без маркера уход отбрасывается целиком.
const STORY_SCENE_DEPARTURE_LEXICAL_GATE =
  /ушёл|ушла|ушли|уехал|уехала|уехали|покинул|покинула|покинули|вышел|вышла|вышли|скрыл(ся|ась)|исчез(ла|ли)?|удалил(ся|ась)/i;

// Осознание сцены (Волна 2): тот же принцип для смены места — без явного маркера перемещения в
// прозе location-строка не заменяется (страховка от дрейфа парафразом названия).
const STORY_SCENE_MOVEMENT_LEXICAL_GATE =
  /переход|переш(ёл|ла|ли)|перемещ|перебрал|направ|вышел|вышла|вышли|выход|вошёл|вошла|вошли|вход|уход|ушёл|ушла|ушли|покинул|прибы|добрал|отправ|двинул|шагнул|наружу|снаружи|внутрь|въехал|заехал|переступ/i;

// Осознание сцены (Волна 2): лексический гейт на нарративный приход/возврат (симметрия departures).
const STORY_SCENE_ARRIVAL_LEXICAL_GATE =
  /вошёл|вошла|вошли|входит|входят|вернул(ся|ась|ись)|вернувш|возвраща|появил(ся|ась|ись)|появля|присоедини|подош(ёл|ла|ли)|подходит|заш(ёл|ла|ли)|заходит|прибыл|прибыла|прибыли/i;

/**
 * Arrivals черновика → расширение present + журнал sceneChanges. Код-гарды (симметрия departures):
 *  - who резолвится ТОЛЬКО по известному ростеру сцены (participants ∪ actors) — писатель не может
 *    «завести» в present постороннюю сущность или незнакомца;
 *  - лексический гейт: без маркера прихода в прозе arrivals отбрасываются целиком;
 *  - уже present и ушедшие В ЭТОМ ЖЕ ходу пропускаются (сужение хода побеждает).
 * Возвращает null, если нечего расширять.
 */
function buildStorySceneArrivalsDelta(input: {
  readonly basePresent: readonly string[];
  readonly excludeEntityIds: ReadonlySet<string>;
  readonly arrivals: readonly StorySceneExtractionArrivalDraft[];
  readonly rosterEntityIds: readonly string[];
  readonly entityLabels: ReadonlyMap<string, string> | undefined;
  readonly entityNames: ReadonlyMap<string, string> | undefined;
  readonly narratorProse: string;
  readonly turnIndex: number;
}): { readonly present: string[]; readonly sceneChanges: StorySceneChangeEntry[] } | null {
  if (input.arrivals.length === 0 || input.rosterEntityIds.length === 0) {
    return null;
  }

  if (!STORY_SCENE_ARRIVAL_LEXICAL_GATE.test(input.narratorProse)) {
    return null;
  }

  const idByName = buildStoryNameToIdIndex(
    input.rosterEntityIds,
    input.entityLabels,
    input.entityNames,
  );
  const presentSet = new Set(input.basePresent);
  const reasonByEntityId = new Map<string, string | null>();

  for (const arrival of input.arrivals) {
    const entityId = resolveStoryEntityIdByName(arrival.who, idByName);

    if (entityId === null || presentSet.has(entityId) || input.excludeEntityIds.has(entityId)) {
      continue;
    }

    if (!reasonByEntityId.has(entityId)) {
      reasonByEntityId.set(entityId, arrival.reason);
    }
  }

  if (reasonByEntityId.size === 0) {
    return null;
  }

  const labelOf = (entityId: string): string =>
    input.entityLabels?.get(entityId) ?? input.entityNames?.get(entityId) ?? entityId;
  // Кап схемы present (32) — лишние приходы отбрасываются с хвоста.
  const present = [...input.basePresent, ...reasonByEntityId.keys()].slice(0, 32);
  const sceneChanges: StorySceneChangeEntry[] = [...reasonByEntityId.entries()]
    .filter(([entityId]) => present.includes(entityId))
    .map(([entityId, reason]) => {
      const trimmedReason = reason?.trim();

      return {
        turnIndex: input.turnIndex,
        kind: 'character-added' as const,
        detail: `${labelOf(entityId)} присоединяется к сцене${
          trimmedReason ? ` (${trimmedReason})` : ''
        }.`,
        entityId,
      };
    });

  return { present, sceneChanges };
}

/**
 * Departures черновика → сужение present + журнал sceneChanges. Код-гарды (карта плана, Ф5 G-A):
 *  - who резолвится ТОЛЬКО через present-скоупный idByName (см. buildStoryNameToIdIndex выше) —
 *    неузнанное имя молча отбрасывается;
 *  - игрок (playerRoleEntityId) неудаляем нарративным уходом — тот же принцип, что и у
 *    resolveStoryOocPresenceOverride (story-ooc-presence.ts:111-116) для OOC-канала;
 *  - лексический гейт: без маркера ухода в прозе хода departures отбрасываются целиком;
 *  - применяем ТОЛЬКО сужение — «вернулись» из экстракта игнорируются (возврат — только OOC/пульт);
 *  - never опустошаем present целиком (немая сцена хуже неснятого персонажа) — гард на nextPresent.
 * Возвращает null, если по итогу нечего сужать (нет departures / гейт не пройден / все имена мимо).
 */
function buildStorySceneDeparturesDelta(input: {
  readonly shared: StorySceneSharedMemory;
  readonly departures: readonly StorySceneExtractionDepartureDraft[];
  readonly idByName: ReadonlyMap<string, string>;
  readonly entityLabels: ReadonlyMap<string, string> | undefined;
  readonly entityNames: ReadonlyMap<string, string> | undefined;
  readonly playerRoleEntityId: string | null;
  readonly narratorProse: string;
  readonly turnIndex: number;
}): { readonly present: string[]; readonly sceneChanges: StorySceneChangeEntry[] } | null {
  if (input.departures.length === 0) {
    return null;
  }

  if (!STORY_SCENE_DEPARTURE_LEXICAL_GATE.test(input.narratorProse)) {
    return null;
  }

  // Первое вхождение имени задаёт reason (если модель повторила уход тем же именем дважды).
  const reasonByEntityId = new Map<string, string | null>();

  for (const departure of input.departures) {
    const entityId = resolveStoryEntityIdByName(departure.who, input.idByName);

    if (entityId === null || entityId === input.playerRoleEntityId) {
      continue;
    }

    if (!reasonByEntityId.has(entityId)) {
      reasonByEntityId.set(entityId, departure.reason);
    }
  }

  if (reasonByEntityId.size === 0) {
    return null;
  }

  const nextPresent = input.shared.present.filter((entityId) => !reasonByEntityId.has(entityId));

  // Не опустошаем сцену ниже игрока: если после ухода не осталось никого физически, уход не применяем.
  if (nextPresent.length === 0) {
    return null;
  }

  const labelOf = (entityId: string): string =>
    input.entityLabels?.get(entityId) ?? input.entityNames?.get(entityId) ?? entityId;

  const sceneChanges: StorySceneChangeEntry[] = [...reasonByEntityId.entries()].map(
    ([entityId, reason]) => {
      const trimmedReason = reason?.trim();
      const detail = `${labelOf(entityId)} покидает сцену${
        trimmedReason ? ` (${trimmedReason})` : ''
      }.`;

      return { turnIndex: input.turnIndex, kind: 'character-left' as const, detail, entityId };
    },
  );

  return { present: nextPresent, sceneChanges };
}

// Скрытое присутствие: лексические гейты на нарративное укрытие/обнаружение (страховка от
// галлюцинации локалки без текстовой опоры, как у departures/arrivals).
const STORY_SCENE_CONCEAL_LEXICAL_GATE =
  /спрятал|пряч[еу]|притаил|затаил|укрыл(ся|ась)|укрыти|скрыл(ся|ась)|юркнул|шмыгнул|незамет|подслуш|подсматр|подгляд|тайком|крадуч|бесшумн|в тени|исподтишка/iu;
const STORY_SCENE_REVEAL_LEXICAL_GATE =
  /замети|увидел|увидела|обнаружил|обнаружен|раскрыл|раскрыт|выдал[аи]? себя|вы(шел|шла) из|выступил|показал(ся|ась)|обернул|застука|застигнут|попал(ся|ась)/iu;

/**
 * Дельта скрытого присутствия за ход. Порядок применения:
 *  1) нарративные conceals (гейт + резолв ТОЛЬКО среди эффективного present; уже скрытые — no-op);
 *  2) детерминированные раскрытия из пайплайна (скрытый публично заговорил — без гейта);
 *  3) нарративные reveals (гейт + резолв ТОЛЬКО среди скрытых).
 * Раскрытие побеждает укрытие того же хода. Финальный набор ⊆ effectivePresent. Возвращает null,
 * если набор не отличается от записанного в снапшоте (storedConcealed) — дельта не нужна (OOC-канал
 * сам доложит свою, см. mergeStoryPresenceOverrideIntoDelta).
 */
function buildStorySceneConcealmentDelta(input: {
  readonly baseConcealed: readonly string[];
  readonly deterministicReveals: readonly string[];
  readonly conceals: readonly StorySceneExtractionConcealmentDraft[];
  readonly reveals: readonly StorySceneExtractionConcealmentDraft[];
  readonly effectivePresent: readonly string[];
  readonly storedConcealed: readonly string[];
  readonly idByName: ReadonlyMap<string, string>;
  readonly entityLabels: ReadonlyMap<string, string> | undefined;
  readonly entityNames: ReadonlyMap<string, string> | undefined;
  readonly narratorProse: string;
  readonly turnIndex: number;
}): { readonly concealedPresent: string[]; readonly sceneChanges: StorySceneChangeEntry[] } | null {
  const presentSet = new Set(input.effectivePresent);
  const labelOf = (entityId: string): string =>
    input.entityLabels?.get(entityId) ?? input.entityNames?.get(entityId) ?? entityId;
  const sceneChanges: StorySceneChangeEntry[] = [];
  const concealed = new Set(input.baseConcealed.filter((entityId) => presentSet.has(entityId)));

  // 1. Нарративные укрытия (только при текстовой опоре в прозе).
  if (input.conceals.length > 0 && STORY_SCENE_CONCEAL_LEXICAL_GATE.test(input.narratorProse)) {
    for (const entry of input.conceals) {
      const entityId = resolveStoryEntityIdByName(entry.who, input.idByName);

      if (
        entityId === null ||
        !presentSet.has(entityId) ||
        concealed.has(entityId) ||
        concealed.size >= 16
      ) {
        continue;
      }

      concealed.add(entityId);
      const reason = entry.reason?.trim();
      sceneChanges.push({
        turnIndex: input.turnIndex,
        kind: 'character-concealed',
        detail: `${labelOf(entityId)} скрывается в сцене${reason ? ` (${reason})` : ''}.`,
        entityId,
      });
    }
  }

  // 2. Детерминированные раскрытия (публичный выход скрытого) — раскрытие побеждает укрытие.
  for (const entityId of input.deterministicReveals) {
    if (!concealed.delete(entityId)) {
      continue;
    }

    sceneChanges.push({
      turnIndex: input.turnIndex,
      kind: 'character-revealed',
      detail: `${labelOf(entityId)} обнаруживает себя — оказывается, всё это время был здесь.`,
      entityId,
    });
  }

  // 3. Нарративные раскрытия («его заметили») — только среди всё ещё скрытых, с гейтом.
  if (input.reveals.length > 0 && STORY_SCENE_REVEAL_LEXICAL_GATE.test(input.narratorProse)) {
    for (const entry of input.reveals) {
      const entityId = resolveStoryEntityIdByName(entry.who, input.idByName);

      if (entityId === null || !concealed.delete(entityId)) {
        continue;
      }

      const reason = entry.reason?.trim();
      sceneChanges.push({
        turnIndex: input.turnIndex,
        kind: 'character-revealed',
        detail: `${labelOf(entityId)} обнаружен${reason ? ` (${reason})` : ''} — оказывается, был здесь всё это время.`,
        entityId,
      });
    }
  }

  // Стабильный порядок — как в effectivePresent.
  const next = input.effectivePresent.filter((entityId) => concealed.has(entityId));
  const stored = input.storedConcealed;
  const changed =
    next.length !== stored.length || next.some((entityId, index) => entityId !== stored[index]);

  // При любом событии скрытости дельту отдаём, даже если набор совпал со снапшотом: OOC-канал
  // кладёт свой concealedPresent только когда экстракт поле не тронул (mergeStoryPresenceOverride-
  // IntoDelta) — иначе «OOC спрятал X + X тут же раскрылся» перезаписалось бы устаревшим набором OOC.
  return changed || sceneChanges.length > 0 ? { concealedPresent: next, sceneChanges } : null;
}

function buildStorySceneExtractMessages(input: ExtractStorySceneStateInput): ProviderChatMessage[] {
  // Говорим с моделью собственным именем персонажа (как в прозе), роль-label — фолбэк. Так модель
  // реже выдаёт одного персонажа сразу и ролью, и именем, а резолвер who→id всё равно знает оба.
  const labelOf = (entityId: string): string =>
    input.entityNames?.get(entityId) || input.entityLabels?.get(entityId) || entityId;
  const present = input.shared.present.map(labelOf);
  const concealedNames = (input.shared.concealedPresent ?? []).map(labelOf);
  const openQuestions = input.shared.openQuestions.filter((question) => question.status === 'open');
  const recentBeats = input.shared.beats.slice(-8);
  const currentConditions = formatStorySceneConditionLines(
    input.shared.conditions ?? {},
    input.shared.present,
    labelOf,
  );
  const currentGoals = formatStorySceneExtractGoalLines(input.goalsByEntityId, labelOf);

  const systemContent = [
    'Ты ведёшь состояние сцены интерактивной истории. По финальной прозе хода обнови состояние.',
    'Верни ТОЛЬКО JSON без markdown и пояснений. Все значения пиши на русском; ключи оставляй как в схеме.',
    'Извлекай только то, что реально произошло в этом ходе. Не пересказывай всю сцену и не выдумывай.',
    'Поля (любое можно опустить, вернуть null или пустой массив):',
    '- location: новое место сцены, если персонажи переместились; иначе null.',
    '- timeBlock: время суток меняй ТОЛЬКО при явном переходе в прозе (наступил вечер, стемнело, прошло несколько часов, рассвело). Если перехода не было — верни null. НЕ выводи время заново из освещения, погоды или настроения сцены; по умолчанию время суток не меняется.',
    '- currentThread: о чём сейчас идёт сцена, одной короткой фразой; иначе null.',
    '- beats: 1-3 коротких факта-события этого хода (что случилось, что решено, что важного сказано).',
    '- newQuestions: новые открытые вопросы или интриги, поднятые в этом ходе.',
    '- resolvedQuestionIds: id из списка открытых вопросов ниже, на которые в этом ходе дан ответ.',
    '- movements: ТОЛЬКО персонажи, которые в этом ходе РЕАЛЬНО сменили позу, место в локации или одежду, {"who":"имя","pose":"новая стойка/занятие или null","anchor":"новое место в локации (у стойки, за дальним столом) или null","outfit":"что теперь надето / что стало с одеждой или null"}. Кто не двигался и не переодевался — НЕ включай вовсе: его положение сохраняется само. Заполняй только реально изменившиеся поля, остальные null. В anchor НЕ повторяй название локации.',
    '- objectStates: заметные изменения предметов или обстановки, {"label":"что","state":"состояние"}.',
    '- conditions: ТОЛЬКО наблюдаемые ФИЗИЧЕСКИЕ/статусные состояния (ранен, отравлен, связан, мокрый, без сознания, истощён), {"who":"имя","op":"add"|"clear","tag":"состояние","severity":"лёгкое/тяжёлое или null","note":"деталь или null","visible":true|false}. НЕ клади сюда эмоции, настроение или мимолётные чувства (испуган, зол, в восторге, оцепенел) — они идут отдельным каналом, не выноси их в conditions. visible: true — состояние видно постороннему взглядом (кровь, верёвки, лежит без сознания); false — внутреннее, снаружи не видно (тупая боль, тошнота, скрытая слабость). Одежда и её состояние (промокла, порвана, снял плащ) — НЕ сюда, а в movements.outfit. op:"add" — состояние появилось или усилилось; op:"clear" — прошло, вылечено или снято. Снимай состояние из списка ниже только когда в прозе оно действительно прекратилось.',
    'conditions — это ТЕКУЩИЙ список физических состояний, а не журнал. Не плоди дубли:',
    '  • Если состояние уже есть в списке ниже под близким названием — НЕ добавляй синоним (или обнови severity тем же tag).',
    '  • Если новое состояние ВЫТЕСНЯЕТ прежнее (ранен → исцелён, связан → освобождён, без сознания → очнулся) — в этом же ходе сними прежнее через op:"clear" (дословным tag из списка) и добавь новое.',
    '- goals: цели персонажей на сцену — чего персонаж теперь явно хочет добиться, {"who":"имя","op":"add"|"close","text":"короткая цель"}. op:"add" — у персонажа появилась новая конкретная цель в этом ходе; op:"close" — он её достиг или отбросил. Чтобы закрыть цель, СКОПИРУЙ её текст из списка целей ниже ДОСЛОВНО. Добавляй цель только когда персонаж действительно её обозначил действием или словами; не выдумывай.',
    '- departures: персонажи, которые в этом ходе ЯВНО И ОКОНЧАТЕЛЬНО покинули локацию (ушёл, уехал, вышел и не вернулся в этом же ходе), {"who":"имя","reason":"причина ухода или null"}. Указывай ТОЛЬКО когда уход явный и окончательный; сомневаешься — не указывай. Персонаж, который просто отошёл в сторону, вышел ненадолго или вне поля зрения — сюда не идёт.',
    '- arrivals: персонажи из списка «за сценой», которые в этом ходе ЯВНО вошли в локацию или вернулись (вошёл, вернулся, появился, присоединился), {"who":"имя","reason":"как вошёл или null"}. Только имена из списка «за сценой»; новых персонажей не выдумывай. Сомневаешься — не указывай.',
    '- conceals: присутствующие, которые в этом ходе ЯВНО спрятались, затаились или начали тайно подслушивать (притаился, юркнул за стойку, остался незамеченным), {"who":"имя","reason":"где/как укрылся или null"}. Только явное укрытие; сомневаешься — не указывай.',
    '- reveals: скрытые персонажи (список «скрыты» ниже), которых в этом ходе ЗАМЕТИЛИ или которые сами себя выдали (обнаружен, вышел из укрытия, выдал себя), {"who":"имя","reason":"как обнаружен или null"}. Только имена из списка скрытых; если скрытых нет — верни пустой массив.',
    'В movements, conditions, goals и departures используй только имена из списка присутствующих. Не повторяй уже записанные факты сцены.',
    '{"location":null,"timeBlock":null,"currentThread":null,"beats":[],"newQuestions":[],"resolvedQuestionIds":[],"movements":[],"objectStates":[],"conditions":[],"goals":[],"departures":[],"arrivals":[],"conceals":[],"reveals":[]}',
  ].join('\n');

  // Кандидаты на arrivals: известный ростер сцены минус текущие present (осознание сцены, Волна 2).
  const offstage = (input.rosterEntityIds ?? [])
    .filter((entityId) => !input.shared.present.includes(entityId))
    .map(labelOf);
  // Текущие положения present-персонажей — модель видит, что уже записано, и возвращает в
  // movements только реально изменившееся (липкость поз).
  const currentPositions = (input.shared.positions ?? [])
    .filter((position) => input.shared.present.includes(position.entityId))
    .map((position) => {
      const summary = formatStoryScenePositionSummary(position);
      const outfit = position.outfit ? `; одежда: ${position.outfit}` : '';

      return `${labelOf(position.entityId)}: ${summary ?? '—'}${outfit}`;
    });

  const userContent = [
    `Место: ${input.shared.location || 'неизвестно'}${
      input.shared.timeBlock ? `, ${input.shared.timeBlock}` : ''
    }.`,
    `Присутствуют: ${present.length > 0 ? present.join(', ') : 'неизвестно'}.`,
    ...(concealedNames.length > 0
      ? [
          `Скрыты (тайно присутствуют, подслушивают — остальные о них не знают): ${concealedNames.join(', ')}.`,
        ]
      : []),
    ...(offstage.length > 0 ? [`За сценой (могут войти или вернуться): ${offstage.join(', ')}.`] : []),
    '',
    'Открытые вопросы:',
    openQuestions.length > 0
      ? openQuestions.map((question) => `- [${question.id}] ${question.text}`).join('\n')
      : 'нет',
    '',
    'Уже записанные факты сцены (не дублируй):',
    recentBeats.length > 0 ? recentBeats.map((beat) => `- ${beat.text}`).join('\n') : 'нет',
    '',
    'Текущие состояния персонажей (снимай через op:"clear", только если прошли):',
    currentConditions.length > 0 ? currentConditions.map((line) => `- ${line}`).join('\n') : 'нет',
    '',
    'Текущие положения персонажей (в movements включай ТОЛЬКО тех, кто реально сменил позу/место/одежду в этом ходе):',
    currentPositions.length > 0 ? currentPositions.map((line) => `- ${line}`).join('\n') : 'нет',
    '',
    'Текущие цели персонажей (закрывай через op:"close" дословной копией текста, только если достигнуты или брошены):',
    currentGoals.length > 0 ? currentGoals.map((line) => `- ${line}`).join('\n') : 'нет',
    '',
    `Действие игрока: ${input.stimulus.visibleAction || '—'}`,
    ...(input.stimulus.oocDirective.trim().length > 0
      ? [`Указание автора: ${input.stimulus.oocDirective.trim()}`]
      : []),
    '',
    'Что сделали персонажи:',
    formatStorySceneExtractNpcOutputs(input.npcPublicOutputs, labelOf),
    '',
    'Проза хода:',
    input.narratorProse.trim().length > 0 ? input.narratorProse.trim() : '—',
  ].join('\n');

  return [
    { role: 'system', content: systemContent },
    { role: 'user', content: userContent },
  ];
}

// По одной строке на цель (`<имя>: <текст>`), чтобы модель могла дословно скопировать текст в
// op:"close". Порядок холдеров — как в карте; персонажи без активных целей опускаются.
function formatStorySceneExtractGoalLines(
  goalsByEntityId: ReadonlyMap<string, readonly string[]> | undefined,
  labelOf: (entityId: string) => string,
): string[] {
  if (goalsByEntityId === undefined) {
    return [];
  }

  const lines: string[] = [];

  for (const [entityId, texts] of goalsByEntityId) {
    for (const text of texts) {
      const trimmed = text.trim();

      if (trimmed.length > 0) {
        lines.push(`${labelOf(entityId)}: ${trimmed}`);
      }
    }
  }

  return lines;
}

function formatStorySceneExtractNpcOutputs(
  outputs: readonly StoryNpcPublicOutput[],
  labelOf: (entityId: string) => string,
): string {
  const rendered = outputs
    .map((output) => {
      const parts = [
        output.line ? `«${output.line}»` : null,
        output.action,
        output.visibleEmotion ? `(${output.visibleEmotion})` : null,
      ].filter((part): part is string => part !== null && part.length > 0);

      return parts.length === 0 ? null : `- ${labelOf(output.entityId)}: ${parts.join(' ')}`;
    })
    .filter((entry): entry is string => entry !== null);

  return rendered.length > 0 ? rendered.join('\n') : 'нет';
}

// --- Коэрсия полей -----------------------------------------------------------

function coerceNullableString(value: unknown, max: number): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();

  return trimmed.length === 0 ? null : trimmed.slice(0, max);
}

function coerceStringArray(value: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter((entry): entry is string => typeof entry === 'string')
    .map((entry) => entry.trim().slice(0, maxLen))
    .filter((entry) => entry.length > 0)
    .slice(0, maxItems);
}

function coercePositionDrafts(value: unknown): StorySceneExtractionPositionDraft[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const drafts: StorySceneExtractionPositionDraft[] = [];

  for (const entry of value) {
    if (!isStoryRecord(entry)) {
      continue;
    }

    const who = coerceNullableString(entry.who ?? entry.name ?? entry.entity, 160);
    // `where`/`position`/`place` — легаси-алиасы позы (поле where выпилено в Ф7): локалка по
    // привычке кладёт стойку туда. anchor берём только из явных ключей.
    const pose = coerceNullableString(
      entry.pose ?? entry.posture ?? entry.where ?? entry.position ?? entry.place,
      200,
    );
    const anchor = coerceNullableString(entry.anchor ?? entry.spot, 160);
    const outfit = coerceNullableString(entry.outfit ?? entry.clothes ?? entry.clothing, 240);

    // Запись без единого изменившегося слота — шум, отбрасываем.
    if (who === null || (pose === null && anchor === null && outfit === null)) {
      continue;
    }

    drafts.push({ who, pose, anchor, outfit });

    if (drafts.length >= 16) {
      break;
    }
  }

  return drafts;
}

function coerceObjectStateDrafts(value: unknown): StorySceneExtractionObjectStateDraft[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const drafts: StorySceneExtractionObjectStateDraft[] = [];

  for (const entry of value) {
    if (!isStoryRecord(entry)) {
      continue;
    }

    const label = coerceNullableString(entry.label ?? entry.name ?? entry.object, 160);
    const state = coerceNullableString(entry.state ?? entry.status ?? entry.value, 400);

    if (label === null || state === null) {
      continue;
    }

    drafts.push({ label, state });

    if (drafts.length >= 16) {
      break;
    }
  }

  return drafts;
}

function coerceConditionDrafts(value: unknown): StorySceneExtractionConditionDraft[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const drafts: StorySceneExtractionConditionDraft[] = [];

  for (const entry of value) {
    if (!isStoryRecord(entry)) {
      continue;
    }

    const who = coerceNullableString(entry.who ?? entry.name ?? entry.entity, 160);
    const tag = coerceNullableString(entry.tag ?? entry.condition ?? entry.state ?? entry.status, 80);

    if (who === null || tag === null) {
      continue;
    }

    drafts.push({
      who,
      op: coerceConditionOp(entry.op ?? entry.action ?? entry.change),
      tag,
      severity: coerceNullableString(entry.severity ?? entry.level, 40),
      note: coerceNullableString(entry.note ?? entry.detail, 240),
      visible: coerceNullableBoolean(entry.visible ?? entry.observable),
    });

    if (drafts.length >= 16) {
      break;
    }
  }

  return drafts;
}

// Строгий boolean или его строковый эквивалент; всё прочее → null (поле видимости не ставим —
// скрыто по безопасному дефолту).
function coerceNullableBoolean(value: unknown): boolean | null {
  if (typeof value === 'boolean') {
    return value;
  }

  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();

    if (normalized === 'true' || normalized === 'да') {
      return true;
    }
    if (normalized === 'false' || normalized === 'нет') {
      return false;
    }
  }

  return null;
}

// Дефолт — add (состояние появилось); clear только по явному сигналу снятия/окончания.
const STORY_CONDITION_CLEAR_WORDS = new Set([
  'clear',
  'remove',
  'end',
  'cure',
  'снять',
  'снято',
  'убрать',
  'прошло',
  'закончилось',
]);

function coerceConditionOp(value: unknown): 'add' | 'clear' {
  if (typeof value !== 'string') {
    return 'add';
  }

  return STORY_CONDITION_CLEAR_WORDS.has(value.trim().toLowerCase()) ? 'clear' : 'add';
}

function coerceGoalDrafts(value: unknown): StorySceneExtractionGoalDraft[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const drafts: StorySceneExtractionGoalDraft[] = [];

  for (const entry of value) {
    if (!isStoryRecord(entry)) {
      continue;
    }

    const who = coerceNullableString(entry.who ?? entry.name ?? entry.entity, 160);
    const text = coerceNullableString(entry.text ?? entry.goal ?? entry.objective ?? entry.want, 240);

    if (who === null || text === null) {
      continue;
    }

    drafts.push({ who, op: coerceGoalOp(entry.op ?? entry.action ?? entry.change), text });

    if (drafts.length >= 16) {
      break;
    }
  }

  return drafts;
}

// Дефолт — add (цель появилась); close только по явному сигналу достижения/отказа.
const STORY_GOAL_CLOSE_WORDS = new Set([
  'close',
  'closed',
  'done',
  'achieved',
  'complete',
  'completed',
  'drop',
  'dropped',
  'abandon',
  'abandoned',
  'закрыть',
  'закрыто',
  'достигнуто',
  'достигнута',
  'выполнено',
  'выполнена',
  'брошено',
  'отказался',
  'отброшено',
  'передумал',
]);

function coerceGoalOp(value: unknown): 'add' | 'close' {
  if (typeof value !== 'string') {
    return 'add';
  }

  return STORY_GOAL_CLOSE_WORDS.has(value.trim().toLowerCase()) ? 'close' : 'add';
}

// Ф5 (G-A): толерантно к кривым формам локалки — элемент может быть голой строкой (только имя) или
// объектом с алиасами ключей; лишние поля отбрасываются. Дальнейшие код-гарды (резолв по present,
// игрок неудаляем, лексический гейт) — в buildStorySceneDeparturesDelta.
function coerceDepartureDrafts(value: unknown): StorySceneExtractionDepartureDraft[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const drafts: StorySceneExtractionDepartureDraft[] = [];

  for (const entry of value) {
    if (typeof entry === 'string') {
      const who = coerceNullableString(entry, 160);

      if (who !== null) {
        drafts.push({ who, reason: null });
      }

      continue;
    }

    if (!isStoryRecord(entry)) {
      continue;
    }

    const who = coerceNullableString(entry.who ?? entry.name ?? entry.entity, 160);

    if (who === null) {
      continue;
    }

    drafts.push({
      who,
      reason: coerceNullableString(entry.reason ?? entry.note ?? entry.detail, 240),
    });

    if (drafts.length >= 16) {
      break;
    }
  }

  return drafts;
}

// Arrivals терпимы к тем же формам, что departures: строка-имя, объект с алиасами, мусор — мимо.
function coerceArrivalDrafts(value: unknown): StorySceneExtractionArrivalDraft[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const drafts: StorySceneExtractionArrivalDraft[] = [];

  for (const entry of value) {
    if (typeof entry === 'string') {
      const who = coerceNullableString(entry, 160);

      if (who !== null) {
        drafts.push({ who, reason: null });
      }

      continue;
    }

    if (!isStoryRecord(entry)) {
      continue;
    }

    const who = coerceNullableString(entry.who ?? entry.name ?? entry.entity, 160);

    if (who === null) {
      continue;
    }

    drafts.push({
      who,
      reason: coerceNullableString(entry.reason ?? entry.note ?? entry.detail, 240),
    });

    if (drafts.length >= 16) {
      break;
    }
  }

  return drafts;
}

// Conceals/reveals — та же терпимая коэрсия, что departures/arrivals.
function coerceConcealmentDrafts(value: unknown): StorySceneExtractionConcealmentDraft[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const drafts: StorySceneExtractionConcealmentDraft[] = [];

  for (const entry of value) {
    if (typeof entry === 'string') {
      const who = coerceNullableString(entry, 160);

      if (who !== null) {
        drafts.push({ who, reason: null });
      }

      continue;
    }

    if (!isStoryRecord(entry)) {
      continue;
    }

    const who = coerceNullableString(entry.who ?? entry.name ?? entry.entity, 160);

    if (who === null) {
      continue;
    }

    drafts.push({
      who,
      reason: coerceNullableString(entry.reason ?? entry.note ?? entry.detail, 240),
    });

    if (drafts.length >= 16) {
      break;
    }
  }

  return drafts;
}

// --- Маппинг имён и стабильные id --------------------------------------------

/**
 * Индекс «как модель назвала персонажа» → entityId для positions/conditions/goals.
 *
 * Раньше индекс строился по ВСЕМ сущностям проекта и только по `label` (роли), да ещё клал первый
 * токен label. Из-за этого имя из прозы («Артём») разрешалось не в персонажа `Протагонист`
 * (имя=Артём), а в абстрактное правило «Артем проходит путь трансформации…», чей label тоже
 * начинается с «Артем» — и физическая поза/состояние вешались на тему-правило (баг «бред»).
 *
 * Теперь:
 *  - кандидаты скоупятся на присутствующих в сцене (`present`); абстрактные Rule/Quest не present и
 *    в индекс не попадают вовсе. Пустой `present` → фолбэк на весь переданный набор (back-compat).
 *  - индексируем И собственное имя (`entityNames`), И роль (`entityLabels`) как точные ключи;
 *  - первый токен — лишь фолбэк и НИКОГДА не перетирает точный ключ (см. порядок проходов).
 */
function buildStoryNameToIdIndex(
  present: readonly string[],
  entityLabels: ReadonlyMap<string, string> | undefined,
  entityNames: ReadonlyMap<string, string> | undefined,
): Map<string, string> {
  const index = new Map<string, string>();

  if (entityLabels === undefined && entityNames === undefined) {
    return index;
  }

  const scopeIds =
    present.length > 0
      ? present
      : [
          ...new Set<string>([
            ...(entityLabels?.keys() ?? []),
            ...(entityNames?.keys() ?? []),
          ]),
        ];

  const setIfAbsent = (key: string, entityId: string): void => {
    if (key.length > 0 && !index.has(key)) {
      index.set(key, entityId);
    }
  };

  // Проход 1: точные ключи (полное имя + полная роль). Имя приоритетнее — кладём его первым.
  for (const entityId of scopeIds) {
    setIfAbsent(normalizeStoryText(entityNames?.get(entityId) ?? ''), entityId);
    setIfAbsent(normalizeStoryText(entityLabels?.get(entityId) ?? ''), entityId);
  }

  // Проход 2: фолбэк по первому токену имени/роли — только в свободные ключи, точные не трогаем.
  for (const entityId of scopeIds) {
    const nameToken = normalizeStoryText(entityNames?.get(entityId) ?? '').split(' ')[0] ?? '';
    const labelToken = normalizeStoryText(entityLabels?.get(entityId) ?? '').split(' ')[0] ?? '';
    setIfAbsent(nameToken, entityId);
    setIfAbsent(labelToken, entityId);
  }

  return index;
}

function resolveStoryEntityIdByName(
  who: string,
  idByName: ReadonlyMap<string, string>,
): string | null {
  const normalized = normalizeStoryText(who);

  if (normalized.length === 0) {
    return null;
  }

  const exact = idByName.get(normalized);

  if (exact !== undefined) {
    return exact;
  }

  const firstToken = normalized.split(' ')[0] ?? '';

  return firstToken.length > 0 ? idByName.get(firstToken) ?? null : null;
}

function stableStorySlugId(prefix: string, text: string): string {
  const slug = normalizeStoryText(text)
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, 70);

  return slug.length > 0 ? `${prefix}-${slug}` : `${prefix}-${stableStoryHash(text)}`;
}

function stableStoryHash(text: string): string {
  let hash = 2_166_136_261;

  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
  }

  return (hash >>> 0).toString(36);
}

function normalizeStoryText(text: string): string {
  return text.replace(/\s+/gu, ' ').trim().toLowerCase();
}

function formatStorySceneExtractError(error: unknown): string {
  return error instanceof Error && error.message.length > 0 ? error.message : String(error);
}

function isStoryRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
