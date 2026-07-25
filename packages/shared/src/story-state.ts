import { z } from 'zod';
import type { StoryProjectSettings, StoryScenePreparation } from './story-settings';

const storyFlagValueSchema = z.union([z.boolean(), z.string(), z.number()]);

export const MAX_STORY_ESTABLISHED_FACTS = 24;
export const MAX_STORY_SCENE_OBJECT_STATES = 48;
export const MAX_STORY_SCENE_POSITIONS = 24;
export const MAX_STORY_SCENE_OPEN_QUESTIONS = 24;
// Политика гигиены openQuestions в ХРАНИЛИЩЕ (аудит #G): раньше вопросы только копились (до 24,
// FIFO) и почти не закрывались, протухшие нити текли в промпты/пул. Теперь на запись держим окно
// активных OPEN и небольшой хвост RESOLVED; самые старые сверх окна гасим (aging-out). Это потолок
// хранения, ортогональный показу в read-model (STORY_PROMPT_MAX_OPEN_QUESTIONS).
export const STORY_SCENE_OPEN_QUESTIONS_RETAINED = 12;
export const STORY_SCENE_RESOLVED_QUESTIONS_RETAINED = 6;
export const MAX_STORY_SCENE_BEATS = 64;
// Сколько последних битов держим в снапшоте на запись (аудит #G: обрезка beats(64)). Потребители и
// так берут хвост (пул 16, экстракт 8, планировщик ~12), поэтому хранить 64 незачем — режем окно.
// Схема снапшота допускает до MAX_STORY_SCENE_BEATS (back-compat для старых снапшотов с 64).
export const STORY_SCENE_BEATS_RETAINED = 32;
// Сколько записей журнала структурных изменений сцены (добавление персонажа / смена локации) держим.
export const MAX_STORY_SCENE_CHANGES = 32;
// Окно восприятия на персонажа (см. план §5: окно + сводка, компакция отложена, размер
// инструментируем). Держим небольшим — это «что НПС подметил», а не вся история сцены.
export const MAX_STORY_SCENE_PERCEPTION_LOG_ENTRIES = 12;
// Сколько свежих наблюдений одного НПС записываем за один ход (агент уже ограничивает noticed,
// но в durable-окно кладём ещё уже, чтобы оно не забивалось за пару ходов).
export const MAX_STORY_SCENE_PERCEPTION_DELTAS_PER_TURN = 4;
// Сколько одновременных тегов-состояний держим на персонажа (отравлен/ранен/связан/испуган…).
export const MAX_STORY_SCENE_CONDITIONS_PER_ENTITY = 8;
// Сколько активных целей на сцену держим на персонажа (живой L3-слой, приватный холдеру).
export const MAX_STORY_SCENE_GOALS_PER_ENTITY = 6;

export const storySceneConditionOpValues = ['add', 'clear'] as const;
export const storySceneGoalStatusValues = ['active', 'done', 'dropped'] as const;
export const storySceneGoalOpValues = ['add', 'update', 'close'] as const;

export const storySceneOpenQuestionStatusValues = ['open', 'resolved'] as const;

export const storySceneObjectStateSchema = z
  .object({
    id: z.string().trim().min(1).max(80),
    label: z.string().trim().min(1).max(160),
    state: z.string().trim().min(1).max(400),
  })
  .strict();

// Положение персонажа в сцене (позы v2, осознание сцены): три независимых липких слота вместо
// одной свободной строки, которую экстракт перечитывал и затирал каждый ход. Слоты меняются
// ТОЛЬКО событием движения/переодевания (см. movements в story-scene-extract) и мёржатся
// по-слотово: пересел — сменился anchor, встал — pose, промок плащ — outfit; остальное липнет.
// `pose` опционален для новых записей (мог смениться только anchor), старые снапшоты с
// обязательным pose живут как есть. Прежнее поле `where` выпилено в Ф7 (дублировало location).
export const storyScenePositionSchema = z
  .object({
    entityId: z.string().trim().min(1).max(80),
    // Стойка/занятие телом: «сидит», «стоит спиной к двери», «бегает вокруг стола».
    pose: z.string().trim().min(1).max(200).optional(),
    // Якорь в локации: «у стойки», «за дальним столом». НЕ название локации.
    anchor: z.string().trim().min(1).max(160).optional(),
    // Что надето / состояние одежды: «дорожный плащ поверх туники», «промокшее платье».
    // Одежда — НЕ condition: она не «проходит» и не лечится, а липнет до переодевания.
    outfit: z.string().trim().min(1).max(240).optional(),
  })
  .strict();

// Дельта положения: заполненные слоты заменяют прежние значения, отсутствующие — сохраняются
// (по-слотовый merge в mergeStoryScenePositions). Запись без единого слота смысла не имеет —
// билдер дельты такие отбрасывает.
export const storyScenePositionDeltaSchema = storyScenePositionSchema;

// Читаемое положение без одежды: «сидит, за дальним столом». Одежда рендерится отдельной
// пометкой (потребители решают, где: «одежда: …»). null — ни pose, ни anchor не заполнены.
export function formatStoryScenePositionSummary(position: {
  readonly pose?: string | undefined;
  readonly anchor?: string | undefined;
}): string | null {
  const parts = [position.pose, position.anchor].filter(
    (part): part is string => typeof part === 'string' && part.trim().length > 0,
  );

  return parts.length === 0 ? null : parts.join(', ');
}

export const storySceneOpenQuestionSchema = z
  .object({
    id: z.string().trim().min(1).max(80),
    text: z.string().trim().min(1).max(400),
    status: z.enum(storySceneOpenQuestionStatusValues).default('open'),
    // № 9 п.6: о ком вопрос (entityId-ы). Заполняется детерминированно на экстракте по именам
    // персонажей в тексте. Пусто/отсутствует → вопрос сцен-широкий (виден всем НПС, как раньше).
    // Непусто → in-scene НПС видит вопрос в СВОЁМ промпте только если он в списке; планировщик и
    // писатель (всеведущие) по-прежнему видят все вопросы. Гейт — в `story-npc-agent.ts`.
    aboutEntityIds: z.array(z.string().trim().min(1).max(80)).max(8).optional(),
    // Ф5 turn-taking: КТО задал вопрос (present-НПС). Проставляется детерминированно на экстракте —
    // если ровно один реактор хода задал вопрос (его line с «?»). Планировщик даёт этому НПС повод
    // вступить снова, если вопрос повис; сам НПС видит свою нить, даже если aboutEntityIds её гейтит.
    // optional → старые снапшоты живут.
    askedByEntityId: z.string().trim().min(1).max(80).optional(),
  })
  .strict();

export const storySceneBeatSchema = z
  .object({
    id: z.string().trim().min(1).max(80),
    text: z.string().trim().min(1).max(400),
    turnIndex: z.number().int().min(0).optional(),
  })
  .strict();

// Структурные изменения сцены, внесённые автором по ходу игры (пульт сцены): добавление персонажа
// и смена локации. Хранятся turn-stamped (по `scene.beats.length` на момент правки — та же шкала
// «ходов», что у beats/conditions/perception), чтобы стейт помнил, ЧТО и КОГДА поменялось.
// Ф5 (G-A): `character-left` — персонаж покинул сцену НАРРАТИВНО (детерминированный код-гард поверх
// 9a-экстракта, см. `story-scene-extract.ts` buildStorySceneStateDelta), не только через пульт/OOC.
// Аддитивное расширение union — старые снапшоты с прежними двумя kind по-прежнему валидны.
export const storySceneChangeKindValues = [
  'character-added',
  'location-changed',
  'character-left',
  // Скрытое присутствие: спрятался / был обнаружен (подслушивание).
  'character-concealed',
  'character-revealed',
] as const;

export const storySceneChangeEntrySchema = z
  .object({
    turnIndex: z.number().int().min(0),
    kind: z.enum(storySceneChangeKindValues),
    // Человекочитаемая деталь («Алина присоединилась к сцене», «Локация: Лесная поляна»).
    detail: z.string().trim().min(1).max(240),
    // Для character-added — id добавленного персонажа; для location-changed опускаем.
    entityId: z.string().trim().min(1).max(80).optional(),
  })
  .strict();

export const storyScenePerceptionLogEntrySchema = z
  .object({
    turnIndex: z.number().int().min(0),
    text: z.string().trim().min(1).max(400),
    // Закреплённая запись (ручной пин из пульта сцены): не выпадает из окна при тримминге, в отличие
    // от обычных наблюдений. Авто-append с хода кладёт записи без флага (unpinned). Опционально для
    // back-compat со старыми снапшотами.
    pinned: z.boolean().optional(),
  })
  .strict();

// Видимость состояния для чужих глаз (осознание сцены, Волна 1/2): 'observable' — видно
// постороннему взглядом (рана, верёвки, мокрая одежда, без сознания) → доходит соседям-НПС и
// планнеру; 'internal' — внутреннее ощущение (боль без внешних признаков, скрытое чувство) →
// только владельцу и всеведущему писателю. Отсутствие поля (легаси-снапшоты, несознательная
// локалка) = internal: безопасный дефолт, фантом-файрвол не протекает.
export const storySceneConditionVisibilityValues = ['observable', 'internal'] as const;

export function isStoryConditionObservable(condition: {
  readonly visibility?: 'observable' | 'internal' | undefined;
}): boolean {
  return condition.visibility === 'observable';
}

// Тег-состояние персонажа с длительностью (решение 5): живёт в стейте сцены, снимается только
// явным clear (фикс «отравлен один ход → бегает следующий»). `since`/`until` — индексы ходов.
export const storySceneConditionSchema = z
  .object({
    tag: z.string().trim().min(1).max(80),
    severity: z.string().trim().min(1).max(40).optional(),
    since: z.number().int().min(0),
    until: z.number().int().min(0).optional(),
    note: z.string().trim().min(1).max(240).optional(),
    visibility: z.enum(storySceneConditionVisibilityValues).optional(),
  })
  .strict();

// Дельта состояния: явный add (поставить/обновить тег) или clear (снять). `since` для add ставит
// экстракт по индексу хода; при add уже существующего тега `since` сохраняется (не сбрасывается).
export const storySceneConditionDeltaSchema = z
  .object({
    entityId: z.string().trim().min(1).max(80),
    op: z.enum(storySceneConditionOpValues),
    tag: z.string().trim().min(1).max(80),
    severity: z.string().trim().min(1).max(40).optional(),
    since: z.number().int().min(0).optional(),
    until: z.number().int().min(0).optional(),
    note: z.string().trim().min(1).max(240).optional(),
    visibility: z.enum(storySceneConditionVisibilityValues).optional(),
  })
  .strict();

// Цель персонажа на сцену (решение 7): приватный живой слой стейта — что холдер сейчас хочет
// добиться в этой сцене. Эмерджентна (накапливается из игры экстрактом 9a), не «испаряется» сама —
// закрывается явным close. `since` — индекс хода появления. Видна ТОЛЬКО самому холдеру (firewall на
// чтении: dedicated-срез несёт цели, shared-срез их вырезает).
export const storySceneGoalSchema = z
  .object({
    id: z.string().trim().min(1).max(80),
    text: z.string().trim().min(1).max(240),
    status: z.enum(storySceneGoalStatusValues).default('active'),
    since: z.number().int().min(0),
    // B4/А2 (автономия): монотонный timestamp последнего прогресса цели по ПОСТ-инкрементной шкале
    // `scene.turnCount` (+1/ход) — тому же кадру, что читает prepare, — а НЕ по `since` (= turnIndex =
    // beats.length, 0..N/ход, тримится). Штампуется детерминированно на записи снапшота автором
    // инициирующего бита хода (кто произвёл публичный выход = spokeDeltas), без правки 9a-LLM-экстракта.
    // Посев/старт = 0; цель, добавленная по ходу, получает базовый штамп = turnCount появления (иначе
    // её застой никогда не считался бы). Позволяет считать «застой N ходов без сдвига» на ЕДИНОЙ
    // монотонной шкале (то, что в А0 отложили из-за смешения шкал): только что двинутая цель читается
    // застоем 0 (гасится порогом показа), молчащий холдер — ≥1 → agenda-pressure затухает после того,
    // как НПС взял слово → в ambient инициатива ротируется с первого же цикла. optional → старые
    // снапшоты без поля живут (тогда застой по этой цели неизвестен, не давит).
    lastProgressTurn: z.number().int().min(0).optional(),
  })
  .strict();

// Дельта цели: add (поставить/обновить по id), update (сменить текст/статус существующей по id,
// сохраняя `since`), close (снять по id). id экстракт 9a выводит детерминированно из текста цели.
export const storySceneGoalDeltaSchema = z
  .object({
    entityId: z.string().trim().min(1).max(80),
    op: z.enum(storySceneGoalOpValues),
    id: z.string().trim().min(1).max(80),
    text: z.string().trim().min(1).max(240).optional(),
    status: z.enum(storySceneGoalStatusValues).optional(),
    since: z.number().int().min(0).optional(),
  })
  .strict();

export const storyMechanicsStatStateSchema = z
  .object({
    id: z.string().trim().min(1).max(80),
    label: z.string().trim().min(1).max(120),
    min: z.number().int(),
    max: z.number().int(),
    value: z.number().int(),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

export const storyMechanicsSceneStateSchema = z
  .object({
    location: z.string(),
    // Runtime-привязка локации-сущности (осознание сцены, Волна 2): сид из подготовки на rev0,
    // дальше ре-биндится при смене места (резолв новой строки по кодексу). undefined — поле ещё
    // не писалось (легаси-снапшоты) → читатели падают на sceneSetup.locationEntityId; null —
    // явное «не привязано» (honest-null: профиль СТАРОЙ локации после переезда не подаётся).
    locationEntityId: z.string().trim().min(1).max(80).nullable().optional(),
    participants: z.array(z.string()),
    timeBlock: z.string().nullable(),
    toneTags: z.array(z.string()),
    objective: z.string().nullable(),
    establishedFacts: z.array(z.string().trim().min(1).max(400)).max(64).optional(),
    present: z.array(z.string().trim().min(1).max(80)).max(32).optional(),
    // Скрытое присутствие (подслушивание): подмножество present «в сцене, но не обнаружен».
    // Скрытый вырезается из сигналов присутствия открытых НПС (firewall-срез), сам видит всё.
    // Инвариант «concealedPresent ⊆ present» держится гигиеной в mergeStorySceneState.
    concealedPresent: z.array(z.string().trim().min(1).max(80)).max(16).optional(),
    currentThread: z.string().trim().max(400).nullable().optional(),
    objectStates: z
      .array(storySceneObjectStateSchema)
      .max(MAX_STORY_SCENE_OBJECT_STATES)
      .optional(),
    positions: z.array(storyScenePositionSchema).max(MAX_STORY_SCENE_POSITIONS).optional(),
    openQuestions: z
      .array(storySceneOpenQuestionSchema)
      .max(MAX_STORY_SCENE_OPEN_QUESTIONS)
      .optional(),
    beats: z.array(storySceneBeatSchema).max(MAX_STORY_SCENE_BEATS).optional(),
    // Журнал авторских структурных правок сцены (добавление персонажа / смена локации), turn-stamped.
    sceneChanges: z.array(storySceneChangeEntrySchema).max(MAX_STORY_SCENE_CHANGES).optional(),
    // Приватный слой памяти сцены: окно восприятия на персонажа (entityId → последние наблюдения).
    // Детерминированно дописывается из NpcPrivateProposal.perceptionDeltas, не из LLM-экстракта.
    perceptionLog: z
      .record(
        z.string(),
        z.array(storyScenePerceptionLogEntrySchema).max(MAX_STORY_SCENE_PERCEPTION_LOG_ENTRIES),
      )
      .optional(),
    // Теги-состояния на персонажа (entityId → активные состояния). Наблюдаемый слой сцены: пишется
    // детерминированным 9a-экстрактом (add/clear) и читается в промпт НПС/писателя.
    conditions: z
      .record(
        z.string(),
        z.array(storySceneConditionSchema).max(MAX_STORY_SCENE_CONDITIONS_PER_ENTITY),
      )
      .optional(),
    // Цели на сцену на персонажа (entityId холдера → его цели). Приватный слой: в промпт попадают
    // ТОЛЬКО цели самого холдера (firewall в dedicated-срезе). Пишется 9a-экстрактом (add/close).
    goals: z
      .record(z.string(), z.array(storySceneGoalSchema).max(MAX_STORY_SCENE_GOALS_PER_ENTITY))
      .optional(),
    // Ф1 turn-taking: номер хода (scene.turnCount), когда НПС в последний раз произвёл публичный
    // выход (говорил/действовал). Пишется детерминированно из npcPublicOutputs (не LLM). Планировщик
    // читает «кто давно молчал» для ротации слова.
    spokeLog: z.record(z.string(), z.number().int().min(0)).optional(),
    // Ф1 turn-taking: монотонный счётчик сыгранных ходов сцены (растёт ровно на 1 за ход — в отличие от
    // beats.length, прибавляющего 0..N). Общая шкала для spokeLog и storyTurnsSinceLastSpoke.
    turnCount: z.number().int().min(0).optional(),
  })
  .strict();

export const storyMechanicsStateSchema = z
  .object({
    version: z.literal(1),
    stats: z.array(storyMechanicsStatStateSchema),
    flags: z.record(z.string(), storyFlagValueSchema),
    scene: storyMechanicsSceneStateSchema,
  })
  .strict();

export const storyMechanicsStatDeltaSchema = z
  .object({
    id: z.string().trim().min(1).max(80),
    delta: z.number().int().optional(),
    value: z.number().int().optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export const storyMechanicsFlagDeltaSchema = z
  .object({
    id: z.string().trim().min(1).max(160),
    value: storyFlagValueSchema,
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export const storyMechanicsSceneDeltaSchema = z
  .object({
    location: z.string().optional(),
    // Ре-бинд локации-сущности при смене места (резолв по кодексу; null — не зарезолвилось,
    // профиль старой локации перестаёт подаваться).
    locationEntityId: z.string().trim().min(1).max(80).nullable().optional(),
    timeBlock: z.string().nullable().optional(),
    toneTags: z.array(z.string()).optional(),
    objective: z.string().nullable().optional(),
    establishedFacts: z.array(z.string().trim().min(1).max(240)).max(8).optional(),
    present: z.array(z.string().trim().min(1).max(80)).max(32).optional(),
    // Скрытое присутствие: полная замена набора скрытых (как present). Пишется экстрактом
    // (hide/reveal-каналы + детерминированное раскрытие «скрытый заговорил»), OOC и пультом.
    concealedPresent: z.array(z.string().trim().min(1).max(80)).max(16).optional(),
    currentThread: z.string().trim().max(400).nullable().optional(),
    objectStates: z.array(storySceneObjectStateSchema).max(16).optional(),
    positions: z.array(storyScenePositionSchema).max(16).optional(),
    // Снятие позиции ушедшего персонажа (осознание сцены, Волна 2): merge позиций — upsert без
    // удаления, поэтому позы покинувших сцену «застревали» и всплывали при их возврате.
    positionClears: z.array(z.string().trim().min(1).max(80)).max(16).optional(),
    openQuestions: z.array(storySceneOpenQuestionSchema).max(12).optional(),
    beats: z.array(storySceneBeatSchema).max(8).optional(),
    // Авторские структурные правки сцены этого хода — дописываются в `scene.sceneChanges` (append +
    // обрезка окна в mergeStorySceneState).
    sceneChanges: z.array(storySceneChangeEntrySchema).max(8).optional(),
    // Наблюдения НПС за этот ход, дописываемые в окно `scene.perceptionLog` (append + дедуп +
    // обрезка окна в `mergeStorySceneState`). entityId — владелец восприятия.
    perceptionDeltas: z
      .array(
        z
          .object({
            entityId: z.string().trim().min(1).max(80),
            turnIndex: z.number().int().min(0),
            text: z.string().trim().min(1).max(400),
          })
          .strict(),
      )
      .max(32)
      .optional(),
    // Ручная GM-замена окна восприятия целиком по каждому указанному персонажу (пульт сцены:
    // edit/delete/pin). В отличие от `perceptionDeltas` (append) — авторитетно перезаписывает список
    // владельца; пустой массив очищает окно. Применяется в `mergeStorySceneState` с pin-aware
    // триммингом. Не используется турн-экстрактом, только ручной правкой через applyGmStateEdit.
    perceptionReplace: z
      .record(z.string(), z.array(storyScenePerceptionLogEntrySchema).max(MAX_STORY_SCENE_PERCEPTION_LOG_ENTRIES))
      .optional(),
    // Ф1 turn-taking: кто произвёл публичный выход в этот ход — upsert max в scene.spokeLog (mergeStorySceneState).
    spokeDeltas: z
      .array(
        z
          .object({
            entityId: z.string().trim().min(1).max(80),
            turnIndex: z.number().int().min(0),
          })
          .strict(),
      )
      .max(32)
      .optional(),
    // Ф1 turn-taking: новое значение scene.turnCount на этот ход (write-back ставит currentTurnCount+1).
    turnCount: z.number().int().min(0).optional(),
    // Дельты тегов-состояний за ход (add/clear), мёрж в `mergeStorySceneState`.
    conditionDeltas: z.array(storySceneConditionDeltaSchema).max(32).optional(),
    // Дельты целей на сцену за ход (add/update/close), мёрж в `mergeStorySceneState`.
    goalDeltas: z.array(storySceneGoalDeltaSchema).max(32).optional(),
  })
  .strict();

export const storyMechanicsStateDeltaSchema = z
  .object({
    version: z.literal(1),
    stats: z.array(storyMechanicsStatDeltaSchema),
    flags: z.array(storyMechanicsFlagDeltaSchema),
    scene: storyMechanicsSceneDeltaSchema.optional(),
    debug: z
      .object({
        mechanicsUsed: z.array(z.string()),
        rationale: z.string(),
      })
      .strict(),
  })
  .strict();

export type StorySceneObjectState = z.output<typeof storySceneObjectStateSchema>;
export type StoryScenePosition = z.output<typeof storyScenePositionSchema>;
export type StorySceneOpenQuestion = z.output<typeof storySceneOpenQuestionSchema>;
export type StorySceneBeat = z.output<typeof storySceneBeatSchema>;
export type StorySceneChangeEntry = z.output<typeof storySceneChangeEntrySchema>;
export type StorySceneChangeKind = (typeof storySceneChangeKindValues)[number];
export type StoryScenePersistedPerceptionLogEntry = z.output<
  typeof storyScenePerceptionLogEntrySchema
>;
export type StorySceneCondition = z.output<typeof storySceneConditionSchema>;
export type StorySceneConditionDelta = z.output<typeof storySceneConditionDeltaSchema>;
export type StorySceneGoal = z.output<typeof storySceneGoalSchema>;
export type StorySceneGoalDelta = z.output<typeof storySceneGoalDeltaSchema>;
export type StoryMechanicsSceneState = z.output<typeof storyMechanicsSceneStateSchema>;
export type StoryMechanicsStatState = z.output<typeof storyMechanicsStatStateSchema>;
export type StoryMechanicsState = z.output<typeof storyMechanicsStateSchema>;
export type StoryMechanicsStateDelta = z.output<typeof storyMechanicsStateDeltaSchema>;
export type StoryMechanicsRejectedChange = {
  readonly kind: string;
  readonly id: string;
  readonly reason: string;
};

export type CreateInitialStoryMechanicsStateInput = {
  readonly projectSettings: StoryProjectSettings;
  readonly sceneSetup: StoryScenePreparation;
};

export type ApplyStoryMechanicsDeltaInput = {
  readonly state: StoryMechanicsState;
  readonly delta: StoryMechanicsStateDelta;
};

export type ApplyStoryMechanicsDeltaResult = {
  readonly state: StoryMechanicsState;
  readonly appliedDelta: StoryMechanicsStateDelta;
  readonly rejectedChanges: StoryMechanicsRejectedChange[];
};

export function createInitialStoryMechanicsState(
  input: CreateInitialStoryMechanicsStateInput,
): StoryMechanicsState {
  const stats = input.projectSettings.mechanics.stats.map((stat) => {
    const stateStat: StoryMechanicsStatState = {
      id: stat.id,
      label: stat.label,
      min: stat.min,
      max: stat.max,
      value: clamp(stat.value, stat.min, stat.max),
      ...(stat.note !== undefined ? { note: stat.note } : {}),
    };

    return stateStat;
  });

  // Начальные цели на сцену (Ф4.3): посев из подготовки (actors[].goals) → приватный слой scene.goals.
  // Дальше их эволюционирует 9a; авторские persona.goals остаются стоящей базой и сюда НЕ копируются.
  const goals = buildInitialStorySceneGoals(input.sceneSetup.actors ?? []);
  // Стартовое наблюдаемое состояние из подготовки: позиции (actors[].position) и теги-состояния
  // (actors[].conditions). Дальше их эволюционирует 9a; пустые акторы/поля опускаются.
  const positions = buildInitialStoryScenePositions(input.sceneSetup.actors ?? []);
  const conditions = buildInitialStorySceneConditions(input.sceneSetup.actors ?? []);

  return storyMechanicsStateSchema.parse({
    version: 1,
    stats,
    flags: {},
    scene: {
      location: input.sceneSetup.location,
      // Сид runtime-привязки локации-сущности из подготовки (null не сеем — undefined и так
      // читается фолбэком на sceneSetup).
      ...(input.sceneSetup.locationEntityId === null
        ? {}
        : { locationEntityId: input.sceneSetup.locationEntityId }),
      participants: [...input.sceneSetup.participants],
      timeBlock: null,
      toneTags: [],
      objective:
        input.sceneSetup.openingSituation.length > 0 ? input.sceneSetup.openingSituation : null,
      ...(positions.length > 0 ? { positions } : {}),
      ...(Object.keys(conditions).length > 0 ? { conditions } : {}),
      ...(Object.keys(goals).length > 0 ? { goals } : {}),
    },
  });
}

export function applyStoryMechanicsDelta(
  input: ApplyStoryMechanicsDeltaInput,
): ApplyStoryMechanicsDeltaResult {
  const state = storyMechanicsStateSchema.parse(input.state);
  const delta = storyMechanicsStateDeltaSchema.parse(input.delta);
  const rejectedChanges: StoryMechanicsRejectedChange[] = [];
  const statIds = new Set(state.stats.map((stat) => stat.id));
  const appliedStatDeltas: StoryMechanicsStateDelta['stats'] = [];

  const nextStats = state.stats.map((stat) => ({ ...stat }));

  for (const statDelta of delta.stats) {
    if (!statIds.has(statDelta.id)) {
      rejectedChanges.push({
        kind: 'stat',
        id: statDelta.id,
        reason: 'Unknown stat id.',
      });
      continue;
    }

    const stat = nextStats.find((candidate) => candidate.id === statDelta.id);
    if (stat === undefined) {
      continue;
    }

    const nextValue = statDelta.value ?? stat.value + (statDelta.delta ?? 0);
    stat.value = clamp(nextValue, stat.min, stat.max);
    appliedStatDeltas.push(statDelta);
  }

  const nextFlags = { ...state.flags };
  for (const flagDelta of delta.flags) {
    nextFlags[flagDelta.id] = flagDelta.value;
  }

  const nextState = storyMechanicsStateSchema.parse({
    ...state,
    stats: nextStats,
    flags: nextFlags,
    scene: mergeStorySceneState(state.scene, delta.scene),
  });

  return {
    state: nextState,
    appliedDelta: {
      ...delta,
      stats: appliedStatDeltas,
      flags: [...delta.flags],
      ...(delta.scene !== undefined ? { scene: { ...delta.scene } } : {}),
    },
    rejectedChanges,
  };
}

function mergeStorySceneState(
  scene: StoryMechanicsState['scene'],
  sceneDelta: StoryMechanicsStateDelta['scene'],
): StoryMechanicsState['scene'] {
  const next: StoryMechanicsState['scene'] = {
    ...scene,
    participants: [...scene.participants],
    toneTags: [...scene.toneTags],
    ...(scene.establishedFacts !== undefined
      ? { establishedFacts: [...scene.establishedFacts] }
      : {}),
    ...(scene.present !== undefined ? { present: [...scene.present] } : {}),
    ...(scene.concealedPresent !== undefined
      ? { concealedPresent: [...scene.concealedPresent] }
      : {}),
    ...(scene.objectStates !== undefined
      ? { objectStates: scene.objectStates.map((entry) => ({ ...entry })) }
      : {}),
    ...(scene.positions !== undefined
      ? { positions: scene.positions.map((entry) => ({ ...entry })) }
      : {}),
    ...(scene.openQuestions !== undefined
      ? { openQuestions: scene.openQuestions.map((entry) => ({ ...entry })) }
      : {}),
    ...(scene.beats !== undefined ? { beats: scene.beats.map((entry) => ({ ...entry })) } : {}),
    ...(scene.sceneChanges !== undefined
      ? { sceneChanges: scene.sceneChanges.map((entry) => ({ ...entry })) }
      : {}),
    ...(scene.perceptionLog !== undefined
      ? { perceptionLog: cloneStoryScenePerceptionLog(scene.perceptionLog) }
      : {}),
    ...(scene.conditions !== undefined
      ? { conditions: cloneStorySceneConditions(scene.conditions) }
      : {}),
    ...(scene.goals !== undefined ? { goals: cloneStorySceneGoals(scene.goals) } : {}),
    ...(scene.spokeLog !== undefined ? { spokeLog: { ...scene.spokeLog } } : {}),
    ...(scene.turnCount !== undefined ? { turnCount: scene.turnCount } : {}),
  };

  if (sceneDelta === undefined) {
    // Гигиена окон применяется даже к stats/flags-only дельте (без scene-изменений).
    return applyStorySceneRetention(next);
  }

  if (sceneDelta.location !== undefined) {
    next.location = sceneDelta.location;
  }
  if (sceneDelta.locationEntityId !== undefined) {
    next.locationEntityId = sceneDelta.locationEntityId;
  }
  if (sceneDelta.timeBlock !== undefined) {
    next.timeBlock = sceneDelta.timeBlock;
  }
  if (sceneDelta.objective !== undefined) {
    next.objective = sceneDelta.objective;
  }
  if (sceneDelta.toneTags !== undefined) {
    next.toneTags = [...sceneDelta.toneTags];
  }
  if (sceneDelta.currentThread !== undefined) {
    next.currentThread = sceneDelta.currentThread;
  }
  if (sceneDelta.present !== undefined) {
    next.present = [...sceneDelta.present];
  }
  if (sceneDelta.concealedPresent !== undefined) {
    next.concealedPresent = [...sceneDelta.concealedPresent];
  }
  // Гигиена инварианта «скрытый ⊆ present»: ушедший из сцены (present-сужение этого же или другого
  // канала) перестаёт быть и скрытым — иначе «скрытость» пережила бы уход и всплыла при возврате.
  if (next.concealedPresent !== undefined && next.concealedPresent.length > 0) {
    const effectivePresent = new Set(resolveStoryScenePresent(next));
    next.concealedPresent = next.concealedPresent.filter((entityId) =>
      effectivePresent.has(entityId),
    );
  }
  if (sceneDelta.establishedFacts !== undefined) {
    next.establishedFacts = mergeStoryEstablishedFacts(
      scene.establishedFacts ?? [],
      sceneDelta.establishedFacts,
    );
  }
  if (sceneDelta.objectStates !== undefined) {
    next.objectStates = upsertStorySceneEntries(
      scene.objectStates ?? [],
      sceneDelta.objectStates,
      (entry) => entry.id,
      MAX_STORY_SCENE_OBJECT_STATES,
    );
  }
  if (sceneDelta.positions !== undefined) {
    next.positions = mergeStoryScenePositions(scene.positions ?? [], sceneDelta.positions);
  }
  if (sceneDelta.positionClears !== undefined && sceneDelta.positionClears.length > 0) {
    // Снятие поз ушедших (после upsert'а — clear в этом же ходе побеждает): merge позиций иначе
    // копит позы покинувших сцену, и они всплывают при возврате персонажа.
    const cleared = new Set(sceneDelta.positionClears);
    next.positions = (next.positions ?? scene.positions ?? []).filter(
      (entry) => !cleared.has(entry.entityId),
    );
  }
  if (sceneDelta.openQuestions !== undefined) {
    next.openQuestions = mergeStorySceneOpenQuestions(
      scene.openQuestions ?? [],
      sceneDelta.openQuestions,
    );
  }
  if (sceneDelta.beats !== undefined) {
    next.beats = upsertStorySceneEntries(
      scene.beats ?? [],
      sceneDelta.beats,
      (entry) => entry.id,
      STORY_SCENE_BEATS_RETAINED,
    );
  }
  if (sceneDelta.sceneChanges !== undefined && sceneDelta.sceneChanges.length > 0) {
    // Журнал авторских правок — чистый append с обрезкой окна (хранит последние N).
    const merged = [
      ...(scene.sceneChanges ?? []),
      ...sceneDelta.sceneChanges.map((entry) => ({ ...entry })),
    ];
    next.sceneChanges =
      merged.length <= MAX_STORY_SCENE_CHANGES
        ? merged
        : merged.slice(merged.length - MAX_STORY_SCENE_CHANGES);
  }
  if (sceneDelta.perceptionDeltas !== undefined && sceneDelta.perceptionDeltas.length > 0) {
    next.perceptionLog = appendStoryScenePerceptionDeltas(
      scene.perceptionLog ?? {},
      sceneDelta.perceptionDeltas,
    );
  }
  if (sceneDelta.perceptionReplace !== undefined) {
    next.perceptionLog = applyStoryScenePerceptionReplace(
      next.perceptionLog ?? {},
      sceneDelta.perceptionReplace,
    );
  }
  if (sceneDelta.spokeDeltas !== undefined) {
    const spokeLog: Record<string, number> = { ...(next.spokeLog ?? {}) };

    for (const entry of sceneDelta.spokeDeltas) {
      const prev = spokeLog[entry.entityId];
      spokeLog[entry.entityId] = prev === undefined ? entry.turnIndex : Math.max(prev, entry.turnIndex);
    }

    next.spokeLog = spokeLog;
  }
  if (sceneDelta.turnCount !== undefined) {
    next.turnCount = sceneDelta.turnCount;
  }
  if (sceneDelta.conditionDeltas !== undefined && sceneDelta.conditionDeltas.length > 0) {
    next.conditions = applyStorySceneConditionDeltas(
      scene.conditions ?? {},
      sceneDelta.conditionDeltas,
    );
  }
  if (sceneDelta.goalDeltas !== undefined && sceneDelta.goalDeltas.length > 0) {
    // next.turnCount уже обновлён sceneDelta.turnCount выше (пост-инкрементный кадр хода) — им и
    // штампуем базовый lastProgressTurn новых целей, на той же шкале, что читает prepare.
    next.goals = applyStorySceneGoalDeltas(scene.goals ?? {}, sceneDelta.goalDeltas, next.turnCount);
  }
  // B4/А2 (автономия): «цель продвинута» = автор инициирующего бита хода (кто произвёл публичный
  // выход = spokeDeltas Ф1). Штампуем lastProgressTurn на активные цели этих НПС ПОСТ-инкрементным
  // scene.turnCount (next.turnCount) — тем же кадром, что читает prepare, чтобы только что двинутая
  // цель читалась застоем 0 (гасится), а молчащий сразу ≥1. Отдельного LLM-сигнала нет — прогресс
  // детерминирован по автору. Идёт ПОСЛЕ goalDeltas, чтобы цель, добавленная тем же НПС в этот же ход,
  // тоже проштамповалась. Без turnCount (не-turn дельта) прогресс не штампуем (кадр неизвестен).
  if (
    sceneDelta.spokeDeltas !== undefined &&
    sceneDelta.spokeDeltas.length > 0 &&
    next.goals !== undefined &&
    next.turnCount !== undefined
  ) {
    const speakerEntityIds = new Set(sceneDelta.spokeDeltas.map((delta) => delta.entityId));
    next.goals = applyStorySceneGoalProgress(next.goals, speakerEntityIds, next.turnCount);
  }

  // Безусловная гигиена окон (beats/openQuestions) на каждую запись снапшота.
  return applyStorySceneRetention(next);
}

/**
 * Эффективный состав «в кадре» сцены — ЕДИНЫЙ источник истины для рантайма (планировщик/писатель)
 * и для DTO пульта сцены, чтобы они не расходились.
 *
 * Семантика: `scene.present === undefined` — легаси-снапшот, где живого present ещё нет → фоллбэк на
 * `participants` (все участники в кадре). Явный массив (в т.ч. ПУСТОЙ) уважаем как есть: пустой
 * present означает «никто из НПС не реагирует» (ручной вывод всех из кадра через пульт/OOC), а не
 * «вернуть всех». Раньше `length > 0 ? present : participants` путал пустой с undefined и
 * откатывал ручной вывод обратно ко всем участникам — из-за этого переключатель «в кадре» не работал.
 */
export function resolveStoryScenePresent(scene: StoryMechanicsSceneState): string[] {
  return scene.present !== undefined ? [...scene.present] : [...scene.participants];
}

/**
 * Скрытые присутствующие сцены (подслушивание): подмножество эффективного present. Фильтр по
 * present — страховка читателя на случай снапшота, записанного до гигиены мёржа (или руками):
 * скрытым может быть только тот, кто физически в сцене.
 */
export function resolveStorySceneConcealedPresent(scene: StoryMechanicsSceneState): string[] {
  const concealed = scene.concealedPresent ?? [];

  if (concealed.length === 0) {
    return [];
  }

  const present = new Set(resolveStoryScenePresent(scene));

  return concealed.filter((entityId) => present.has(entityId));
}

// Позы v2: по-слотовый merge положения — заполненный слот дельты заменяет прежний, отсутствующий
// сохраняется (липкость). Прежний upsert затирал ЗАПИСЬ целиком: свежее прочтение прозы теряло
// anchor/outfit и позволяло позе дрейфовать без события движения.
function mergeStoryScenePositions(
  existing: readonly StoryScenePosition[],
  deltas: readonly StoryScenePosition[],
): StoryScenePosition[] {
  const byEntityId = new Map(existing.map((entry) => [entry.entityId, { ...entry }]));

  for (const delta of deltas) {
    const prev = byEntityId.get(delta.entityId);
    const merged: StoryScenePosition = {
      entityId: delta.entityId,
      ...pickStoryPositionSlot('pose', delta, prev),
      ...pickStoryPositionSlot('anchor', delta, prev),
      ...pickStoryPositionSlot('outfit', delta, prev),
    };

    // Запись без единого слота бессмысленна (и не пройдёт по смыслу промпта) — пропускаем.
    if (merged.pose === undefined && merged.anchor === undefined && merged.outfit === undefined) {
      continue;
    }

    byEntityId.set(delta.entityId, merged);
  }

  const all = [...byEntityId.values()];

  return all.length <= MAX_STORY_SCENE_POSITIONS
    ? all
    : all.slice(all.length - MAX_STORY_SCENE_POSITIONS);
}

function pickStoryPositionSlot<K extends 'pose' | 'anchor' | 'outfit'>(
  key: K,
  delta: StoryScenePosition,
  prev: StoryScenePosition | undefined,
): Partial<Pick<StoryScenePosition, K>> {
  const value = delta[key] ?? prev?.[key];

  return value === undefined ? {} : ({ [key]: value } as Pick<StoryScenePosition, K>);
}

function cloneStorySceneConditions(
  conditions: Readonly<Record<string, readonly StorySceneCondition[]>>,
): Record<string, StorySceneCondition[]> {
  return Object.fromEntries(
    Object.entries(conditions).map(([entityId, entries]) => [
      entityId,
      entries.map((entry) => ({ ...entry })),
    ]),
  );
}

// add — upsert по (entityId, tag): обновляет severity/until/note, СОХРАНЯЯ исходный `since`; новый
// тег получает `since` из дельты (индекс хода). clear — снимает тег; опустевший владелец удаляется.
// Состояние не «испаряется» само — снимается только явным clear.
function applyStorySceneConditionDeltas(
  existing: Readonly<Record<string, readonly StorySceneCondition[]>>,
  deltas: readonly StorySceneConditionDelta[],
): Record<string, StorySceneCondition[]> {
  const next = cloneStorySceneConditions(existing);

  for (const delta of deltas) {
    const tag = delta.tag.trim();

    if (tag.length === 0) {
      continue;
    }

    // Дедуп по НОРМАЛИЗОВАННОМУ тегу (регистр/ё/пробелы), а не по точной строке: иначе «Испуган» и
    // «испуган» копились как два состояния. Синонимы/противоречия тут не разруливаем — это семантика.
    const normalizedTag = normalizeStoryConditionTag(tag);

    if (delta.op === 'clear') {
      const window = next[delta.entityId];

      if (window === undefined) {
        continue;
      }

      const filtered = window.filter(
        (entry) => normalizeStoryConditionTag(entry.tag) !== normalizedTag,
      );

      if (filtered.length === 0) {
        delete next[delta.entityId];
      } else {
        next[delta.entityId] = filtered;
      }

      continue;
    }

    const window = next[delta.entityId] ?? [];
    const existingEntry = window.find(
      (entry) => normalizeStoryConditionTag(entry.tag) === normalizedTag,
    );
    const merged: StorySceneCondition = {
      tag,
      since: existingEntry?.since ?? delta.since ?? 0,
      ...optionalConditionField('severity', delta.severity, existingEntry?.severity),
      ...optionalConditionField('until', delta.until, existingEntry?.until),
      ...optionalConditionField('note', delta.note, existingEntry?.note),
      ...optionalConditionField('visibility', delta.visibility, existingEntry?.visibility),
    };

    // Схлопываем и легаси-дубли: убираем ВСЕ записи с тем же нормализованным тегом, заменяя их одной.
    const others = window.filter(
      (entry) => normalizeStoryConditionTag(entry.tag) !== normalizedTag,
    );
    const updated = [...others, merged];
    next[delta.entityId] =
      updated.length <= MAX_STORY_SCENE_CONDITIONS_PER_ENTITY
        ? updated
        : updated.slice(updated.length - MAX_STORY_SCENE_CONDITIONS_PER_ENTITY);
  }

  return next;
}

// Нормализация тега состояния для дедупа: регистр + ё→е + схлопывание пробелов. Ловит тривиальные
// дубли («Испуган»/«испуган ») при upsert/clear, но синонимы осознанно НЕ трогаем — это семантика.
function normalizeStoryConditionTag(tag: string): string {
  return tag
    .trim()
    .toLocaleLowerCase('ru')
    .replace(/ё/gu, 'е')
    .replace(/\s+/gu, ' ');
}

function optionalConditionField<K extends 'severity' | 'until' | 'note' | 'visibility'>(
  key: K,
  next: StorySceneCondition[K],
  prev: StorySceneCondition[K],
): Partial<Pick<StorySceneCondition, K>> {
  const value = next ?? prev;

  return value === undefined ? {} : ({ [key]: value } as Pick<StorySceneCondition, K>);
}

function cloneStorySceneGoals(
  goals: Readonly<Record<string, readonly StorySceneGoal[]>>,
): Record<string, StorySceneGoal[]> {
  return Object.fromEntries(
    Object.entries(goals).map(([entityId, entries]) => [
      entityId,
      entries.map((entry) => ({ ...entry })),
    ]),
  );
}

// add — upsert по (entityId, id): сохраняет исходный `since` И накопленный `lastProgressTurn`
// (А2-монотонность), обновляет текст/статус; НОВАЯ цель берёт `since` из дельты и базовый
// `lastProgressTurn = currentTurnCount`, чтобы застой по ней начал считаться сразу (иначе цель,
// добавленная по ходу молчащему НПС, навсегда осталась бы без прогресса → без agenda-pressure).
// update — меняет текст/статус существующей по id (если нет — пропуск). close — снимает цель по id;
// опустевший владелец удаляется. Цель не «испаряется» — снимается явно. `currentTurnCount` —
// пост-инкрементный кадр хода (scene.turnCount после write-back), та же шкала, что читает prepare.
function applyStorySceneGoalDeltas(
  existing: Readonly<Record<string, readonly StorySceneGoal[]>>,
  deltas: readonly StorySceneGoalDelta[],
  currentTurnCount: number | undefined,
): Record<string, StorySceneGoal[]> {
  const next = cloneStorySceneGoals(existing);

  for (const delta of deltas) {
    const id = delta.id.trim();

    if (id.length === 0) {
      continue;
    }

    if (delta.op === 'close') {
      const window = next[delta.entityId];

      if (window === undefined) {
        continue;
      }

      const filtered = window.filter((entry) => entry.id !== id);

      if (filtered.length === 0) {
        delete next[delta.entityId];
      } else {
        next[delta.entityId] = filtered;
      }

      continue;
    }

    const window = next[delta.entityId] ?? [];
    const existingGoal = window.find((entry) => entry.id === id);

    if (delta.op === 'update') {
      // update лишь правит существующую цель — без неё ничего не создаём.
      if (existingGoal === undefined) {
        continue;
      }

      next[delta.entityId] = window.map((entry) =>
        entry.id === id
          ? {
              ...entry,
              ...(delta.text !== undefined ? { text: delta.text } : {}),
              ...(delta.status !== undefined ? { status: delta.status } : {}),
            }
          : entry,
      );

      continue;
    }

    // add: upsert по id, сохраняя исходный `since`.
    const text = delta.text?.trim() ?? existingGoal?.text ?? '';

    if (text.length === 0) {
      continue;
    }

    // А2: существующая цель сохраняет накопленный lastProgressTurn (монотонность — не сбрасываем
    // прогресс при повторном add того же id); новая цель получает базовый штамп currentTurnCount.
    // Без turnCount (не-turn дельта, напр. GM-правка на легаси-снапшоте) поле опускаем (back-compat).
    const lastProgressTurn = existingGoal?.lastProgressTurn ?? currentTurnCount;
    const merged: StorySceneGoal = {
      id,
      text,
      status: delta.status ?? existingGoal?.status ?? 'active',
      since: existingGoal?.since ?? delta.since ?? 0,
      ...(lastProgressTurn === undefined ? {} : { lastProgressTurn }),
    };

    const others = window.filter((entry) => entry.id !== id);
    const updated = [...others, merged];
    next[delta.entityId] =
      updated.length <= MAX_STORY_SCENE_GOALS_PER_ENTITY
        ? updated
        : updated.slice(updated.length - MAX_STORY_SCENE_GOALS_PER_ENTITY);
  }

  return next;
}

// B4/А2 (автономия): штамп прогресса активных целей автором инициирующего бита. Для каждого НПС,
// взявшего слово в этот ход (`speakerEntityIds` = из spokeDeltas / npcPublicOutputs), ставим на его
// АКТИВНЫЕ цели lastProgressTurn = max(текущий, progressTurn); done/dropped не трогаем, владельцы без
// активных целей — no-op. `progressTurn` — ПОСТ-инкрементный scene.turnCount этого хода (тот же кадр,
// что читает prepare), поэтому только что двинутая цель на следующем ходу читается застоем 0 (гасится
// порогом показа), а молчащий НПС сразу читается ≥1 — так анти-луп различает их с первого же цикла.
// Монотонно (max) — прошлый штамп не понижаем.
function applyStorySceneGoalProgress(
  goals: Readonly<Record<string, readonly StorySceneGoal[]>>,
  speakerEntityIds: ReadonlySet<string>,
  progressTurn: number,
): Record<string, StorySceneGoal[]> {
  const next = cloneStorySceneGoals(goals);

  for (const entityId of speakerEntityIds) {
    const window = next[entityId];

    if (window === undefined) {
      continue;
    }

    next[entityId] = window.map((goal) =>
      goal.status === 'active'
        ? { ...goal, lastProgressTurn: Math.max(goal.lastProgressTurn ?? progressTurn, progressTurn) }
        : goal,
    );
  }

  return next;
}

/**
 * Тексты активных целей холдера для приватного промпта НПС (закрытые/снятые не показываем).
 * Чистый хелпер — общий для сборки read-model сцены и для подсказки 9a-экстракту.
 */
export function formatStorySceneActiveGoalTexts(goals: readonly StorySceneGoal[]): string[] {
  return goals.filter((goal) => goal.status === 'active').map((goal) => goal.text);
}

// B4/А0 (автономия): «стоячая повестка» НПС — детерминированный сигнал планировщику, есть ли у НПС
// незакрытый драйв к действию НЕЗАВИСИМО от текущего стимула (в отличие от стимул-относительной
// салиентности Ф6). Только МЕТАДАННЫЕ (число активных целей + флаг драйва + застой) — приватный текст
// цели/драйва сюда НЕ входит: он не должен течь в промпт планировщика → beatHint → писатель/НПС
// (firewall, как в Ф6).
export type StoryNpcAgenda = {
  // Сколько активных целей у холдера в этой сцене (закрытые/снятые не считаем).
  readonly activeGoalCount: number;
  // Есть ли активный волевой драйв (subjective drive) — короткий флаг, сам текст драйва приватен.
  readonly hasDrive: boolean;
  // B4/А2: «застой» — сколько ходов (шкала turnCount) активная цель холдера НЕ двигалась. Берём
  // максимум по активным целям с известным lastProgressTurn (самая запущенная нить). undefined —
  // застой неизвестен (нет currentTurnCount, нет активных целей, или у целей нет lastProgressTurn:
  // старый снапшот). Высокий застой = стоячая повестка «перезрела» → сильнее повод дать слово; после
  // того как НПС взял слово, застой обнуляется → в ambient инициатива ротируется к другим.
  readonly turnsSinceGoalProgress?: number;
};

/**
 * Считает «стоячую повестку» НПС из его активных целей сцены и наличия драйва (B4/А0+А2). Чистый
 * хелпер (тестируется в shared). Если дан `currentTurnCount` — добавляет застой самой запущенной
 * активной цели (max по turnCount − lastProgressTurn среди целей с известным прогрессом), на единой
 * монотонной шкале turnCount (не смешивая со шкалой `since`/beats). Без currentTurnCount застой не
 * считается (поведение А0 — только число целей + драйв).
 */
export function computeStoryNpcAgenda(input: {
  readonly goals: readonly StorySceneGoal[];
  readonly hasDrive: boolean;
  readonly currentTurnCount?: number;
}): StoryNpcAgenda {
  const activeGoals = input.goals.filter((goal) => goal.status === 'active');
  const activeGoalCount = activeGoals.length;

  if (input.currentTurnCount === undefined) {
    return { activeGoalCount, hasDrive: input.hasDrive };
  }

  const currentTurnCount = input.currentTurnCount;
  const stalenesses = activeGoals
    .map((goal) => goal.lastProgressTurn)
    .filter((turn): turn is number => turn !== undefined)
    .map((turn) => Math.max(0, currentTurnCount - turn));

  return {
    activeGoalCount,
    hasDrive: input.hasDrive,
    ...(stalenesses.length > 0 ? { turnsSinceGoalProgress: Math.max(...stalenesses) } : {}),
  };
}

// Ф1 turn-taking: сколько «ходов» (шкала beats) НПС молчит с последнего публичного выхода.
// null = не произносил ничего в этой сцене. Значение — мягкий сигнал ротации планировщику, не точная арифметика
// (шкала beats: ход может добавить 0..N битов, а окно beats тримится — поэтому cap на 0 снизу).
export function storyTurnsSinceLastSpoke(
  spokeLog: Readonly<Record<string, number>> | undefined,
  currentTurnIndex: number,
  entityId: string,
): number | null {
  const last = spokeLog?.[entityId];

  if (last === undefined) {
    return null;
  }

  return Math.max(0, currentTurnIndex - last);
}

/**
 * Детерминированный id цели из её текста (`goal-<slug>`). ЕДИНЫЙ источник правды: им пользуются и
 * посев начальных целей из подготовки сцены, и 9a-экстракт (add/close) — иначе close по тексту не
 * нашёл бы посеянную цель. Чистый, без внешних зависимостей.
 */
export function deriveStorySceneGoalId(text: string): string {
  const slug = text
    .replace(/\s+/gu, ' ')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, 70);

  return slug.length > 0 ? `goal-${slug}` : `goal-${hashStorySceneGoalText(text)}`;
}

function hashStorySceneGoalText(text: string): string {
  let hash = 2_166_136_261;

  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
  }

  return (hash >>> 0).toString(36);
}

/**
 * Посев начальных целей сцены из подготовки: акторы с непустыми `goals` → `scene.goals` (status
 * active, since 0), id — через `deriveStorySceneGoalId`. Дедуп по id внутри актора, лимит окна.
 * Возвращает запись, пригодную прямо в `scene.goals` (пустые акторы опускаются).
 */
export function buildInitialStorySceneGoals(
  actors: ReadonlyArray<{ readonly entityId: string; readonly goals?: readonly string[] }>,
): Record<string, StorySceneGoal[]> {
  const seeded: Record<string, StorySceneGoal[]> = {};

  for (const actor of actors) {
    const byId = new Map<string, StorySceneGoal>();

    for (const raw of actor.goals ?? []) {
      const text = raw.trim();

      if (text.length === 0) {
        continue;
      }

      const id = deriveStorySceneGoalId(text);

      if (!byId.has(id)) {
        // lastProgressTurn: 0 — цель посеяна на старте сцены (turnCount = 0). Дальше застой растёт с
        // каждым ходом, пока НПС её не двинет (A2), давая стоячей повестке пул к слову в ambient.
        byId.set(id, { id, text, status: 'active', since: 0, lastProgressTurn: 0 });
      }
    }

    const goals = [...byId.values()].slice(0, MAX_STORY_SCENE_GOALS_PER_ENTITY);

    if (goals.length > 0) {
      seeded[actor.entityId] = goals;
    }
  }

  return seeded;
}

/**
 * Посев стартовых позиций сцены из подготовки: акторы с непустой `position.pose` → `scene.positions`
 * (entityId, pose). Дедуп по entityId (первый выигрывает), лимит окна. Пустые опускаются.
 */
export function buildInitialStoryScenePositions(
  actors: ReadonlyArray<{
    readonly entityId: string;
    readonly position?: { readonly pose?: string | undefined } | undefined;
  }>,
): StoryScenePosition[] {
  const seen = new Set<string>();
  const positions: StoryScenePosition[] = [];

  for (const actor of actors) {
    const pose = actor.position?.pose?.trim() ?? '';

    if (pose.length === 0 || seen.has(actor.entityId)) {
      continue;
    }

    seen.add(actor.entityId);
    positions.push({ entityId: actor.entityId, pose });

    if (positions.length >= MAX_STORY_SCENE_POSITIONS) {
      break;
    }
  }

  return positions;
}

/**
 * Посев стартовых тегов-состояний из подготовки: акторы с непустыми `conditions` → `scene.conditions`
 * (по тегу, status-less, since 0). Дедуп тегов внутри актора, лимит окна на персонажа; пустые опущены.
 */
export function buildInitialStorySceneConditions(
  actors: ReadonlyArray<{
    readonly entityId: string;
    readonly conditions?: readonly string[] | undefined;
  }>,
): Record<string, StorySceneCondition[]> {
  const seeded: Record<string, StorySceneCondition[]> = {};

  for (const actor of actors) {
    if (seeded[actor.entityId] !== undefined) {
      continue;
    }

    const byTag = new Map<string, StorySceneCondition>();

    for (const raw of actor.conditions ?? []) {
      const tag = raw.trim();

      if (tag.length === 0 || byTag.has(tag)) {
        continue;
      }

      byTag.set(tag, { tag, since: 0 });
    }

    const conditions = [...byTag.values()].slice(0, MAX_STORY_SCENE_CONDITIONS_PER_ENTITY);

    if (conditions.length > 0) {
      seeded[actor.entityId] = conditions;
    }
  }

  return seeded;
}

function cloneStoryScenePerceptionLog(
  log: Readonly<Record<string, readonly StoryScenePersistedPerceptionLogEntry[]>>,
): Record<string, StoryScenePersistedPerceptionLogEntry[]> {
  return Object.fromEntries(
    Object.entries(log).map(([entityId, entries]) => [
      entityId,
      entries.map((entry) => ({ ...entry })),
    ]),
  );
}

// Append-to-window per persona: дописываем наблюдение в конец окна владельца, пропускаем точный
// повтор последней записи, обрезаем окно до MAX_STORY_SCENE_PERCEPTION_LOG_ENTRIES свежих.
function appendStoryScenePerceptionDeltas(
  existing: Readonly<Record<string, readonly StoryScenePersistedPerceptionLogEntry[]>>,
  deltas: ReadonlyArray<{ readonly entityId: string; readonly turnIndex: number; readonly text: string }>,
): Record<string, StoryScenePersistedPerceptionLogEntry[]> {
  const next = cloneStoryScenePerceptionLog(existing);

  for (const delta of deltas) {
    const text = delta.text.trim();

    if (text.length === 0) {
      continue;
    }

    const window = next[delta.entityId] ?? [];
    const last = window.at(-1);

    if (last !== undefined && normalizeStoryPerceptionText(last.text) === normalizeStoryPerceptionText(text)) {
      continue;
    }

    window.push({ turnIndex: delta.turnIndex, text });
    next[delta.entityId] = trimStoryScenePerceptionWindow(window);
  }

  return next;
}

// Pin-aware обрезка окна восприятия: закреплённые (pinned) записи держим всегда, остальные слоты
// заполняем самыми свежими unpinned, сохраняя хронологический порядок. Если одних только pinned
// больше потолка — оставляем все pinned (ручной пин авторитетнее авто-гигиены).
function trimStoryScenePerceptionWindow(
  window: readonly StoryScenePersistedPerceptionLogEntry[],
): StoryScenePersistedPerceptionLogEntry[] {
  if (window.length <= MAX_STORY_SCENE_PERCEPTION_LOG_ENTRIES) {
    return [...window];
  }

  const pinnedCount = window.reduce((count, entry) => (entry.pinned === true ? count + 1 : count), 0);
  const unpinnedSlots = Math.max(0, MAX_STORY_SCENE_PERCEPTION_LOG_ENTRIES - pinnedCount);
  const keptUnpinnedIndices = new Set<number>();
  let kept = 0;

  for (let index = window.length - 1; index >= 0 && kept < unpinnedSlots; index -= 1) {
    if (window[index]?.pinned !== true) {
      keptUnpinnedIndices.add(index);
      kept += 1;
    }
  }

  return window.filter(
    (entry, index) => entry.pinned === true || keptUnpinnedIndices.has(index),
  );
}

// Ручная GM-замена окна по персонажам (пульт сцены): для каждого указанного владельца список
// перезаписывается целиком (с pin-aware триммингом), пустой список — очищает окно. Остальные
// владельцы не трогаются.
function applyStoryScenePerceptionReplace(
  existing: Readonly<Record<string, readonly StoryScenePersistedPerceptionLogEntry[]>>,
  replace: Readonly<Record<string, readonly StoryScenePersistedPerceptionLogEntry[]>>,
): Record<string, StoryScenePersistedPerceptionLogEntry[]> {
  const next = cloneStoryScenePerceptionLog(existing);

  for (const [entityId, entries] of Object.entries(replace)) {
    const trimmed = trimStoryScenePerceptionWindow(entries.map((entry) => ({ ...entry })));

    if (trimmed.length === 0) {
      delete next[entityId];
      continue;
    }

    next[entityId] = trimmed;
  }

  return next;
}

function normalizeStoryPerceptionText(text: string): string {
  return text.replace(/\s+/gu, ' ').trim().toLowerCase();
}

function upsertStorySceneEntries<T>(
  existing: readonly T[],
  additions: readonly T[],
  keyOf: (entry: T) => string,
  max: number,
): T[] {
  const byKey = new Map<string, T>();

  for (const entry of existing) {
    byKey.set(keyOf(entry), entry);
  }
  for (const entry of additions) {
    byKey.set(keyOf(entry), entry);
  }

  const merged = [...byKey.values()];

  return merged.length <= max ? merged : merged.slice(merged.length - max);
}

/**
 * Status-aware мёрж openQuestions (аудит #G): upsert по id (дельта переопределяет статус/текст,
 * порядок хронологический), затем гигиена хранилища `pruneStorySceneOpenQuestions`.
 */
function mergeStorySceneOpenQuestions(
  existing: readonly StorySceneOpenQuestion[],
  additions: readonly StorySceneOpenQuestion[],
): StorySceneOpenQuestion[] {
  const byId = new Map<string, StorySceneOpenQuestion>();

  for (const entry of existing) {
    byId.set(entry.id, entry);
  }
  for (const entry of additions) {
    byId.set(entry.id, entry);
  }

  return pruneStorySceneOpenQuestions([...byId.values()]);
}

/**
 * Гигиена хранилища openQuestions (аудит #G): aging-out самых старых сверх окна. Держим последние
 * STORY_SCENE_OPEN_QUESTIONS_RETAINED открытых и STORY_SCENE_RESOLVED_QUESTIONS_RETAINED закрытых
 * (статусы капаются независимо; остальные сохраняют хронологический порядок). Применяется на КАЖДУЮ
 * запись снапшота, не только когда дельта трогает вопросы — иначе протухшие нити копятся годами
 * (раньше росли до 24 и почти не закрывались, утекая в промпты/пул).
 */
function pruneStorySceneOpenQuestions(
  questions: readonly StorySceneOpenQuestion[],
): StorySceneOpenQuestion[] {
  const openCount = questions.filter((entry) => entry.status === 'open').length;
  const resolvedCount = questions.length - openCount;
  let openToDrop = Math.max(0, openCount - STORY_SCENE_OPEN_QUESTIONS_RETAINED);
  let resolvedToDrop = Math.max(0, resolvedCount - STORY_SCENE_RESOLVED_QUESTIONS_RETAINED);

  // Идём в хронологическом порядке и выкидываем самые старые сверх окна каждого статуса.
  const retained = questions.filter((entry) => {
    if (entry.status === 'open') {
      if (openToDrop > 0) {
        openToDrop -= 1;

        return false;
      }

      return true;
    }

    if (resolvedToDrop > 0) {
      resolvedToDrop -= 1;

      return false;
    }

    return true;
  });

  // Жёсткий потолок схемы (страховка): не больше MAX_STORY_SCENE_OPEN_QUESTIONS всего.
  return retained.length <= MAX_STORY_SCENE_OPEN_QUESTIONS
    ? retained
    : retained.slice(retained.length - MAX_STORY_SCENE_OPEN_QUESTIONS);
}

/**
 * Безусловная гигиена окон снапшота, применяемая на КАЖДУЮ запись (даже если дельта эти поля не
 * трогала): обрезка beats до STORY_SCENE_BEATS_RETAINED и aging openQuestions. Так протухшие
 * вопросы/старые биты гаснут на любом ходе, а не только когда экстракт случайно их затронул.
 * Мутирует переданный scene (он уже свежескопирован в mergeStorySceneState) и возвращает его.
 */
function applyStorySceneRetention(
  scene: StoryMechanicsState['scene'],
): StoryMechanicsState['scene'] {
  if (scene.beats !== undefined && scene.beats.length > STORY_SCENE_BEATS_RETAINED) {
    scene.beats = scene.beats.slice(scene.beats.length - STORY_SCENE_BEATS_RETAINED);
  }
  if (scene.openQuestions !== undefined) {
    scene.openQuestions = pruneStorySceneOpenQuestions(scene.openQuestions);
  }

  return scene;
}

function mergeStoryEstablishedFacts(
  existing: readonly string[],
  additions: readonly string[],
): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];

  for (const fact of [...existing, ...additions]) {
    const trimmed = fact.trim();

    if (trimmed.length === 0 || seen.has(trimmed)) {
      continue;
    }

    seen.add(trimmed);
    merged.push(trimmed);
  }

  return merged.length <= MAX_STORY_ESTABLISHED_FACTS
    ? merged
    : merged.slice(merged.length - MAX_STORY_ESTABLISHED_FACTS);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
