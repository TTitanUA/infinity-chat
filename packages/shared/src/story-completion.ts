import { z } from 'zod';

const trimmedStringSchema = z.string().trim();
const storyIdSchema = trimmedStringSchema.min(1).max(160);
export const storyCompletionTextMaxLength = 5000;
const nonEmptyTextSchema = trimmedStringSchema.min(1).max(storyCompletionTextMaxLength);

// Верхняя граница для коллекций плана завершения сцены (memory-promotions, reflections, canon,
// relations, attributes, ...). Эти массивы масштабируются с длиной сцены: per-turn извлечение даёт
// порядка двух кандидатов на ход, поэтому длинная сцена (сотни ходов) легко переваливает за сотню
// элементов. Прежний кап в 100 ронял `storyScenes:complete` ZodError'ом на легитимных длинных
// сценах. 1000 покрывает любую реалистичную одиночную сцену, оставаясь страховкой от мусора.
export const storyCompletionCollectionMaxItems = 1000;

export const storyCompletionDecisionSchema = z.enum(['approved', 'rejected']);
export const storyCompletionStatusSchema = z.enum(['pending', 'applied']);
export const storyCompletionMemoryTypeSchema = z.enum([
  'fact',
  'preference',
  'rule',
  'note',
  'project-state',
  'session-state',
]);
export const storyCompletionMemoryReflectionRelationSchema = z.enum([
  'new',
  'duplicate',
  'refinement',
  'evolution',
  'replacement',
  'conflict',
]);
export const storyCompletionMemoryReflectionActionSchema = z.enum([
  'create',
  'merge',
  'keep-both',
  'replace',
  'reject',
]);
export const storyCompletionCanonFactRelationSchema = z.enum([
  'new',
  'refinement',
  'duplicate',
  'conflict',
]);
export const storyCompletionStorylineRelationSchema = z.enum([
  'new',
  'refinement',
  'evolution',
  'duplicate',
  'conflict',
]);
export const storyCompletionCodexActionSchema = z.enum(['create', 'update', 'skip']);

export const storyCompletionEventLinkSchema = z
  .object({
    entityId: storyIdSchema,
    role: trimmedStringSchema.min(1).max(120),
  })
  .strict();

export const storyCompletionSourceSchema = z
  .object({
    lastMessageId: storyIdSchema.nullable(),
    stateSnapshotId: storyIdSchema.nullable(),
    summaryId: storyIdSchema.nullable(),
  })
  .strict();

export const storyCompletionMemorySubjectSchema = z
  .object({
    kind: z.enum(['character', 'group', 'world']).default('world'),
    entityId: storyIdSchema.nullable().default(null),
    label: trimmedStringSchema.min(1).max(200).default('мир'),
    refSlug: trimmedStringSchema.max(160).nullable().default(null),
    // Держатели знания памяти (Fix 8-reach, вариант A «subject = держатель»): у character — сам
    // субъект, у group — участники. Из них выводится reach памяти на применении
    // (reachFromStoryCompletionMemorySubject). Data-safe: старые сохранённые ревью без поля получают
    // []. Кап 50 — страховка от мусора.
    memberEntityIds: z.array(storyIdSchema).max(50).default([]),
  })
  .strict()
  .default({
    kind: 'world',
    entityId: null,
    label: 'мир',
    refSlug: null,
    memberEntityIds: [],
  });

export const storyCompletionSceneSummarySchema = z
  .object({
    text: nonEmptyTextSchema,
    decision: storyCompletionDecisionSchema.default('approved'),
    appliedStoryEventId: storyIdSchema.optional(),
  })
  .strict();

export const storyCompletionMemoryPromotionSchema = z
  .object({
    id: storyIdSchema,
    source: z.enum(['candidate', 'session-memory', 'manual']).default('manual'),
    sourceCandidateId: storyIdSchema.optional(),
    sourceMemoryItemId: storyIdSchema.optional(),
    content: nonEmptyTextSchema,
    type: storyCompletionMemoryTypeSchema.default('note'),
    priority: z.number().int().default(0),
    pinned: z.boolean().default(false),
    confidence: z.number().min(0).max(1).nullable().optional(),
    subject: storyCompletionMemorySubjectSchema,
    decision: storyCompletionDecisionSchema.default('approved'),
    appliedMemoryItemId: storyIdSchema.optional(),
  })
  .strict();

export const storyCompletionExistingMemorySchema = z
  .object({
    id: storyIdSchema,
    content: nonEmptyTextSchema,
    type: storyCompletionMemoryTypeSchema.default('note'),
    subject: storyCompletionMemorySubjectSchema,
    // Ф2a (00plans/story-h-gripes-plan.md, H-B, echo-мина): было .default(false) — эта СХЕМА
    // переиспользуется и для полного объекта рефлексии (билдер всегда шлёт явное true/false), и для
    // ЧАСТИЧНОГО apply-input'а (мержится в mergeMemoryReflectionExistingMemoryUpdate,
    // story-scenes-service.ts). Дефолт делал «поле отсутствует» неотличимым от «поле явно false» —
    // любой вызывающий, собравший объект БЕЗ этого поля, молча обнулял выбор супersession при
    // парсинге. Explicit-optional: отсутствие поля теперь значит «не менять», семантику «сохранить
    // прежнее значение» несёт merge-функция на стороне сервиса, а не сама схема.
    selectedForSupersede: z.boolean().optional(),
  })
  .strict();

export const storyCompletionMemoryReflectionResultSchema = z
  .object({
    content: nonEmptyTextSchema,
    type: storyCompletionMemoryTypeSchema.default('note'),
    priority: z.number().int().default(0),
    pinned: z.boolean().default(false),
    confidence: z.number().min(0).max(1).nullable().optional(),
  })
  .strict();

export const storyCompletionMemoryReflectionSchema = z
  .object({
    id: storyIdSchema,
    subject: storyCompletionMemorySubjectSchema,
    topic: trimmedStringSchema.min(1).max(500),
    relation: storyCompletionMemoryReflectionRelationSchema,
    action: storyCompletionMemoryReflectionActionSchema,
    existingMemory: z.array(storyCompletionExistingMemorySchema).max(100).default([]),
    candidatePromotionIds: z
      .array(storyIdSchema)
      .max(storyCompletionCollectionMaxItems)
      .default([]),
    result: storyCompletionMemoryReflectionResultSchema,
    decision: storyCompletionDecisionSchema.default('approved'),
    appliedMemoryItemId: storyIdSchema.optional(),
    supersededMemoryItemIds: z
      .array(storyIdSchema)
      .max(storyCompletionCollectionMaxItems)
      .default([]),
  })
  .strict();

// Модель знания в плане завершения (Ф2 связи, 0049 события): кто это знает. all=true → мирознаемое;
// иначе только holders.
const storyCompletionReachSchema = z
  .object({
    all: z.boolean(),
    holders: z.array(storyIdSchema).default([]),
  })
  .strict();

export const storyCompletionCanonEventSchema = z
  .object({
    id: storyIdSchema,
    sourceEventId: storyIdSchema.optional(),
    summary: nonEmptyTextSchema,
    storyTime: trimmedStringSchema.max(500).nullable().optional(),
    sceneKey: trimmedStringSchema.max(500).nullable().optional(),
    entityLinks: z.array(storyCompletionEventLinkSchema).max(200).default([]),
    // Кто узнает о событии (0049). `null` = «охват ещё не задан»: так выглядят пакеты, собранные ДО
    // появления модели знания событий — на применении им выводится охват по составу сцены
    // (applyCanonEventStep), а не молчаливое «знают все». Новые кандидаты несут ЯВНЫЙ reach от
    // продюсера, а `{all:true}` означает осознанный выбор автора «весь мир» — его никто не сузит.
    reachJson: storyCompletionReachSchema.nullable().default(null),
    decision: storyCompletionDecisionSchema.default('approved'),
    appliedStoryEventId: storyIdSchema.optional(),
  })
  .strict();

const canonFactTextSchema = trimmedStringSchema.max(storyCompletionTextMaxLength);
const codexFieldTextSchema = trimmedStringSchema.max(2000);

export const storyCompletionExistingCanonFactSchema = z
  .object({
    id: storyIdSchema,
    refSlug: trimmedStringSchema.max(160).nullable().default(null),
    label: trimmedStringSchema.min(1).max(200),
    name: trimmedStringSchema.max(200).default(''),
    fact: canonFactTextSchema.default(''),
  })
  .strict();

export const storyCompletionCanonFactResultSchema = z
  .object({
    name: trimmedStringSchema.min(1).max(200),
    label: trimmedStringSchema.min(1).max(200),
    summary: canonFactTextSchema.default(''),
    fact: canonFactTextSchema.default(''),
    status: trimmedStringSchema.max(120).default('принято'),
    scope: codexFieldTextSchema.default(''),
    source: codexFieldTextSchema.default(''),
    implications: codexFieldTextSchema.default(''),
    contradictions: codexFieldTextSchema.default(''),
  })
  .strict();

export const storyCompletionCanonFactSchema = z
  .object({
    id: storyIdSchema,
    relation: storyCompletionCanonFactRelationSchema,
    action: storyCompletionCodexActionSchema,
    existingEntity: storyCompletionExistingCanonFactSchema.nullable().default(null),
    result: storyCompletionCanonFactResultSchema,
    decision: storyCompletionDecisionSchema.default('approved'),
    appliedEntityId: storyIdSchema.optional(),
  })
  .strict();

export const storyCompletionExistingStorylineSchema = z
  .object({
    id: storyIdSchema,
    refSlug: trimmedStringSchema.max(160).nullable().default(null),
    label: trimmedStringSchema.min(1).max(200),
    name: trimmedStringSchema.max(200).default(''),
    state: trimmedStringSchema.max(200).default(''),
  })
  .strict();

export const storyCompletionStorylineResultSchema = z
  .object({
    name: trimmedStringSchema.min(1).max(200),
    label: trimmedStringSchema.min(1).max(200),
    summary: canonFactTextSchema.default(''),
    dramatic_question: codexFieldTextSchema.default(''),
    engine: codexFieldTextSchema.default(''),
    stakes: codexFieldTextSchema.default(''),
    entry_point: codexFieldTextSchema.default(''),
    beats: canonFactTextSchema.default(''),
    resolution_options: canonFactTextSchema.default(''),
    related_entities: codexFieldTextSchema.default(''),
    state: trimmedStringSchema.max(200).default(''),
  })
  .strict();

export const storyCompletionStorylineUpdateSchema = z
  .object({
    id: storyIdSchema,
    relation: storyCompletionStorylineRelationSchema,
    action: storyCompletionCodexActionSchema,
    existingEntity: storyCompletionExistingStorylineSchema.nullable().default(null),
    result: storyCompletionStorylineResultSchema,
    decision: storyCompletionDecisionSchema.default('approved'),
    appliedEntityId: storyIdSchema.optional(),
  })
  .strict();

export const storyCompletionRelationChangeRelationSchema = z.enum([
  'new',
  'refinement',
  'evolution',
  'duplicate',
  'conflict',
]);

export const storyCompletionExistingRelationSchema = z
  .object({
    id: storyIdSchema,
    sourceEntityId: storyIdSchema,
    targetEntityId: storyIdSchema,
    relationType: trimmedStringSchema.min(1).max(120),
  })
  .strict();

export const storyCompletionRelationChangeResultSchema = z
  .object({
    sourceEntityId: storyIdSchema,
    targetEntityId: storyIdSchema,
    sourceLabel: trimmedStringSchema.min(1).max(200),
    targetLabel: trimmedStringSchema.min(1).max(200),
    relationType: trimmedStringSchema.min(1).max(120),
    // Ф1 (00plans/story-h-gripes-plan.md, H-A): дефолт остаётся мирознаемым ради совместимости
    // (ручной apply-input без reachJson, старые сохранённые пакеты) — но новые кандидаты
    // (story-scene-relation-extractor.ts) теперь несут ЯВНЫЙ reach, выведенный из visibility модели,
    // а не полагаются на этот дефолт молча.
    reachJson: storyCompletionReachSchema.default({ all: true, holders: [] }),
    note: codexFieldTextSchema.default(''),
  })
  .strict();

// Objective-layer relation change extracted from a completed scene (Ф5.2). Mirrors the canon-fact
// envelope: a deterministic relation/action classification + an existing-relation match, with the
// model writing only the prose/type. Applies to `story_relations` and is logged as a revision.
export const storyCompletionRelationChangeSchema = z
  .object({
    id: storyIdSchema,
    relation: storyCompletionRelationChangeRelationSchema,
    action: storyCompletionCodexActionSchema,
    existingRelation: storyCompletionExistingRelationSchema.nullable().default(null),
    result: storyCompletionRelationChangeResultSchema,
    decision: storyCompletionDecisionSchema.default('approved'),
    appliedRelationId: storyIdSchema.optional(),
  })
  .strict();

export const storyCompletionAttributeVisibilitySchema = z.enum(['public', 'private']);

export const storyCompletionAttributeChangeResultSchema = z
  .object({
    entityId: storyIdSchema,
    entityLabel: trimmedStringSchema.min(1).max(200),
    attributeKey: trimmedStringSchema.min(1).max(120),
    value: trimmedStringSchema.max(2000),
    visibility: storyCompletionAttributeVisibilitySchema.default('public'),
    note: codexFieldTextSchema.default(''),
  })
  .strict();

// Durable character-attribute change extracted from a completed scene (Ф5.2). Always targets an
// EXISTING entity (a trait gained/changed in play); applied by merging into `attributes_json` +
// `attribute_visibility_json` and logged as an entity revision. `existingAttributeValue` is the
// prior value, shown in review.
export const storyCompletionAttributeChangeSchema = z
  .object({
    id: storyIdSchema,
    action: storyCompletionCodexActionSchema,
    existingAttributeValue: trimmedStringSchema.max(2000).nullable().default(null),
    result: storyCompletionAttributeChangeResultSchema,
    decision: storyCompletionDecisionSchema.default('approved'),
    appliedEntityId: storyIdSchema.optional(),
  })
  .strict();

export const storyCompletionBeliefKindSchema = z.enum(['belief', 'sentiment']);

export const storyCompletionBeliefChangeResultSchema = z
  .object({
    holderEntityId: storyIdSchema,
    holderLabel: trimmedStringSchema.min(1).max(200),
    targetEntityId: storyIdSchema,
    targetLabel: trimmedStringSchema.min(1).max(200),
    kind: storyCompletionBeliefKindSchema.default('belief'),
    stateKey: trimmedStringSchema.min(1).max(120),
    summary: trimmedStringSchema.min(1).max(storyCompletionTextMaxLength),
    confidence: z.number().min(0).max(1).default(0.6),
    note: codexFieldTextSchema.default(''),
  })
  .strict();

// Durable L2 consolidation extracted at scene completion (Ф5.2): a holder's lasting belief or
// sentiment ABOUT a target, promoted from the played scene into the project-scope subjective layer
// and logged as a `subjective` revision. Review-gated, distinct from the per-turn 9b proposals.
export const storyCompletionBeliefChangeSchema = z
  .object({
    id: storyIdSchema,
    action: storyCompletionCodexActionSchema,
    result: storyCompletionBeliefChangeResultSchema,
    decision: storyCompletionDecisionSchema.default('approved'),
    appliedStateId: storyIdSchema.optional(),
  })
  .strict();

// Что свидетель УЗНАЛ/составил впечатление о конкретном АТРИБУТЕ цели в сыгранной сцене (Ф5,
// рефлексия→фантом), ИЛИ какое УБЕЖДЕНИЕ о ПРИЧИНЕ/ФАКТЕ события составил (без цели-персонажа и без
// атрибута). `subjectKind` различает две формы:
// - 'attribute' — как раньше: фантом привязан к реальному атрибуту цели через `attributeKey` →
//   пишется как durable L2 `kind=phantom` с `aboutAttribute`. Контент `summary` НЕЗАВИСИМ от правды
//   (решение 2b): может расходиться с L1 → панель перспектив пометит «неверно». `attributeKey`
//   детерминированно гейтится экстрактором по реальным атрибутам цели.
// - 'proposition' — свободное убеждение о событии/причине, НЕ привязанное ни к персонажу-цели, ни к
//   атрибуту: `targetEntityId`/`targetLabel`/`attributeKey`/`truthValue` пустые, само убеждение несёт
//   `summary`. Нет снимка правды — вердикт «верно/неверно» для такого фантома не строится.
// `.default('attribute')` на `subjectKind` + дефолты на полях цели/атрибута сохраняют парсинг уже
// сохранённых пакетов (созданных до появления proposition-формы).
export const storyCompletionPhantomSubjectKindSchema = z.enum(['attribute', 'proposition']);

export const storyCompletionPhantomChangeResultSchema = z
  .object({
    holderEntityId: storyIdSchema,
    holderLabel: trimmedStringSchema.min(1).max(200),
    subjectKind: storyCompletionPhantomSubjectKindSchema.default('attribute'),
    targetEntityId: storyIdSchema.nullable().default(null),
    targetLabel: trimmedStringSchema.max(200).default(''),
    attributeKey: trimmedStringSchema.max(120).default(''),
    attributeLabel: trimmedStringSchema.max(200).default(''),
    summary: trimmedStringSchema.min(1).max(storyCompletionTextMaxLength),
    confidence: z.number().min(0).max(1).default(0.6),
    note: codexFieldTextSchema.default(''),
    // Текущее L1-значение атрибута цели на момент извлечения — снимок ПРАВДЫ, по которому ревью
    // показывает вердикт (верно/неверно/частично) фантома, не загружая сущности. Пустая строка =
    // у цели нет значения (или это proposition-фантом без атрибута). Не мутируется при regenerate
    // (правда не меняется от переписи впечатления).
    truthValue: trimmedStringSchema.max(2000).default(''),
  })
  .strict();

export const storyCompletionPhantomChangeSchema = z
  .object({
    id: storyIdSchema,
    action: storyCompletionCodexActionSchema,
    result: storyCompletionPhantomChangeResultSchema,
    decision: storyCompletionDecisionSchema.default('approved'),
    appliedStateId: storyIdSchema.optional(),
  })
  .strict();

// Наблюдаемость извлечения кодекса на завершении сцены (Ф-observability): какие из шести секций
// codex-экстракции были пропущены (зависимость не сконфигурирована) или упали с ошибкой — в отличие
// от «извлечение честно вернуло пусто». Массив собирается на сервере в `extractCompletionCodexCandidates`
// и не влияет на маршрутизацию канона/памяти — только на то, что видит ревьюер в UI. `.default([])`
// обязателен: уже сохранённые пакеты без этого поля должны парситься как «проблем нет».
// Ф1 (00plans/story-stress-gripes-plan.md, G-E): section расширен значением 'canonEvents', status —
// значением 'truncated' (адаптивный кап вех canonEvents всё равно был превышен, часть событий
// срезана — droppedCount несёт сколько). Аддитивно: старые пакеты без этих значений/поля парсятся
// как раньше (`.strict()` не ломается — droppedCount опционален).
// Ф4 (00plans/story-stress-gripes-plan.md, G-B): status расширен значением 'all-rejected' — сырых
// кандидатов канон-фактов от модели было >0, но ни один не выжил (либо молчаливая схема отвергла все
// айтемы на парсе, либо пост-дедуп факт-vs-событие/факт-vs-факт признал их все почти-дословной
// копипастой/дублем). Оба случая для ревьюера неотличимы по сути («сцена явно что-то раскрыла, но
// канон снова пуст») — единый статус вместо молчаливого 'ok' при 0 фактов. Аддитивно, как и выше.
// Ф2a (00plans/story-h-gripes-plan.md, H-B, п.4): section расширен значением 'memoryReflections',
// status — значением 'empty-supersede': merge/replace-рефлексия применилась, но НИ ОДНА существующая
// запись не была отмечена на замену (echo-мина обнулившая selectedForSupersede — либо осознанный
// выбор ревьюера снять все галочки). droppedCount переиспользован как счётчик таких рефлексий за один
// apply-шаг. Аддитивно: старые пакеты без этих значений/поля парсятся как раньше.
export const storyCompletionCodexExtractionIssueSchema = z
  .object({
    section: z.enum([
      'canonFacts',
      'storylineUpdates',
      'relationChanges',
      'attributeChanges',
      'beliefChanges',
      'phantomChanges',
      'canonEvents',
      'memoryReflections',
    ]),
    status: z.enum(['skipped', 'failed', 'truncated', 'all-rejected', 'empty-supersede']),
    droppedCount: z.number().int().positive().optional(),
  })
  .strict();

export const storyCompletionAppliedSchema = z
  .object({
    memoryItemIds: z.array(storyIdSchema).default([]),
    storyEventIds: z.array(storyIdSchema).default([]),
    storyEntityIds: z.array(storyIdSchema).default([]),
    storyRelationIds: z.array(storyIdSchema).default([]),
  })
  .strict()
  .default({
    memoryItemIds: [],
    storyEventIds: [],
    storyEntityIds: [],
    storyRelationIds: [],
  });

const storyCompletionReviewPacketObjectSchema = z
  .object({
    version: z.literal(1),
    id: storyIdSchema,
    status: storyCompletionStatusSchema.default('pending'),
    projectId: storyIdSchema,
    sessionId: storyIdSchema,
    createdAt: trimmedStringSchema.min(1),
    updatedAt: trimmedStringSchema.min(1),
    completedAt: trimmedStringSchema.min(1),
    appliedAt: trimmedStringSchema.min(1).optional(),
    source: storyCompletionSourceSchema,
    sceneSummary: storyCompletionSceneSummarySchema,
    memoryPromotions: z
      .array(storyCompletionMemoryPromotionSchema)
      .max(storyCompletionCollectionMaxItems)
      .default([]),
    memoryReflections: z
      .array(storyCompletionMemoryReflectionSchema)
      .max(storyCompletionCollectionMaxItems)
      .default([]),
    canonEvents: z
      .array(storyCompletionCanonEventSchema)
      .max(storyCompletionCollectionMaxItems)
      .default([]),
    canonFacts: z
      .array(storyCompletionCanonFactSchema)
      .max(storyCompletionCollectionMaxItems)
      .default([]),
    storylineUpdates: z
      .array(storyCompletionStorylineUpdateSchema)
      .max(storyCompletionCollectionMaxItems)
      .default([]),
    relationChanges: z
      .array(storyCompletionRelationChangeSchema)
      .max(storyCompletionCollectionMaxItems)
      .default([]),
    attributeChanges: z
      .array(storyCompletionAttributeChangeSchema)
      .max(storyCompletionCollectionMaxItems)
      .default([]),
    beliefChanges: z
      .array(storyCompletionBeliefChangeSchema)
      .max(storyCompletionCollectionMaxItems)
      .default([]),
    phantomChanges: z
      .array(storyCompletionPhantomChangeSchema)
      .max(storyCompletionCollectionMaxItems)
      .default([]),
    codexExtractionIssues: z
      .array(storyCompletionCodexExtractionIssueSchema)
      .max(storyCompletionCollectionMaxItems)
      .default([]),
    applied: storyCompletionAppliedSchema,
  })
  .strict()
  .superRefine((input, ctx) => {
    if (input.status === 'pending' && input.appliedAt !== undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'Pending completion reviews cannot have appliedAt.',
        path: ['appliedAt'],
      });
    }
  });

// Data-safe (Fix 12): старые завершённые сцены хранят completionReview.patchNotes:[] в settings
// (мёртвая фича «Заметки правок» — без единого производителя, всегда 0/0 — снесена целиком). Снимаем
// легаси-ключ ПЕРЕД strict-парсом, чтобы не уронить загрузку старых сцен ZodError'ом
// «Unrecognized key patchNotes». Поле снесено из типа — preprocess только защищает старые данные.
export const storyCompletionReviewPacketSchema = z.preprocess((value) => {
  if (value !== null && typeof value === 'object' && !Array.isArray(value) && 'patchNotes' in value) {
    const { patchNotes: _legacyPatchNotes, ...rest } = value as Record<string, unknown>;
    return rest;
  }

  return value;
}, storyCompletionReviewPacketObjectSchema);

export const storyCompletionReviewApplySceneSummarySchema = z
  .object({
    text: nonEmptyTextSchema,
    decision: storyCompletionDecisionSchema,
  })
  .strict();

export const storyCompletionReviewApplyMemoryPromotionSchema = z
  .object({
    id: storyIdSchema,
    decision: storyCompletionDecisionSchema,
    content: nonEmptyTextSchema.optional(),
    type: storyCompletionMemoryTypeSchema.optional(),
    priority: z.number().int().optional(),
    pinned: z.boolean().optional(),
  })
  .strict();

export const storyCompletionReviewApplyMemoryReflectionSchema = z
  .object({
    id: storyIdSchema,
    decision: storyCompletionDecisionSchema,
    action: storyCompletionMemoryReflectionActionSchema.optional(),
    result: storyCompletionMemoryReflectionResultSchema.optional(),
    existingMemory: z.array(storyCompletionExistingMemorySchema).max(100).optional(),
  })
  .strict();

export const storyCompletionReviewApplyCanonEventSchema = z
  .object({
    id: storyIdSchema,
    decision: storyCompletionDecisionSchema,
    summary: nonEmptyTextSchema.optional(),
    storyTime: trimmedStringSchema.max(500).nullable().optional(),
    sceneKey: trimmedStringSchema.max(500).nullable().optional(),
    // Автор в ревью может переключить охват знания события (0049): «только участники сцены» ↔ «весь
    // мир». undefined → оставить охват пакета как есть; null → вернуть «вывести из состава сцены».
    reachJson: storyCompletionReachSchema.nullable().optional(),
    entityLinks: z.array(storyCompletionEventLinkSchema).max(200).optional(),
  })
  .strict();

export const storyCompletionReviewApplyCanonFactSchema = z
  .object({
    id: storyIdSchema,
    decision: storyCompletionDecisionSchema,
    action: storyCompletionCodexActionSchema.optional(),
    result: storyCompletionCanonFactResultSchema.optional(),
  })
  .strict();

export const storyCompletionReviewApplyStorylineSchema = z
  .object({
    id: storyIdSchema,
    decision: storyCompletionDecisionSchema,
    action: storyCompletionCodexActionSchema.optional(),
    result: storyCompletionStorylineResultSchema.optional(),
  })
  .strict();

export const storyCompletionReviewApplyRelationChangeSchema = z
  .object({
    id: storyIdSchema,
    decision: storyCompletionDecisionSchema,
    action: storyCompletionCodexActionSchema.optional(),
    result: storyCompletionRelationChangeResultSchema.optional(),
  })
  .strict();

export const storyCompletionReviewApplyAttributeChangeSchema = z
  .object({
    id: storyIdSchema,
    decision: storyCompletionDecisionSchema,
    action: storyCompletionCodexActionSchema.optional(),
    result: storyCompletionAttributeChangeResultSchema.optional(),
  })
  .strict();

export const storyCompletionReviewApplyBeliefChangeSchema = z
  .object({
    id: storyIdSchema,
    decision: storyCompletionDecisionSchema,
    action: storyCompletionCodexActionSchema.optional(),
    result: storyCompletionBeliefChangeResultSchema.optional(),
  })
  .strict();

export const storyCompletionReviewApplyPhantomChangeSchema = z
  .object({
    id: storyIdSchema,
    decision: storyCompletionDecisionSchema,
    action: storyCompletionCodexActionSchema.optional(),
    result: storyCompletionPhantomChangeResultSchema.optional(),
  })
  .strict();

export const storyCompletionReviewApplyInputSchema = z
  .object({
    projectId: storyIdSchema,
    sessionId: storyIdSchema,
    reviewId: storyIdSchema,
    sceneSummary: storyCompletionReviewApplySceneSummarySchema.optional(),
    memoryPromotions: z
      .array(storyCompletionReviewApplyMemoryPromotionSchema)
      .max(storyCompletionCollectionMaxItems)
      .default([]),
    memoryReflections: z
      .array(storyCompletionReviewApplyMemoryReflectionSchema)
      .max(storyCompletionCollectionMaxItems)
      .default([]),
    canonEvents: z
      .array(storyCompletionReviewApplyCanonEventSchema)
      .max(storyCompletionCollectionMaxItems)
      .default([]),
    canonFacts: z
      .array(storyCompletionReviewApplyCanonFactSchema)
      .max(storyCompletionCollectionMaxItems)
      .default([]),
    storylineUpdates: z
      .array(storyCompletionReviewApplyStorylineSchema)
      .max(storyCompletionCollectionMaxItems)
      .default([]),
    relationChanges: z
      .array(storyCompletionReviewApplyRelationChangeSchema)
      .max(storyCompletionCollectionMaxItems)
      .default([]),
    attributeChanges: z
      .array(storyCompletionReviewApplyAttributeChangeSchema)
      .max(storyCompletionCollectionMaxItems)
      .default([]),
    beliefChanges: z
      .array(storyCompletionReviewApplyBeliefChangeSchema)
      .max(storyCompletionCollectionMaxItems)
      .default([]),
    phantomChanges: z
      .array(storyCompletionReviewApplyPhantomChangeSchema)
      .max(storyCompletionCollectionMaxItems)
      .default([]),
  })
  .strict()
  .superRefine((input, ctx) => {
    addDuplicateIdIssues(
      input.memoryPromotions.map((item) => item.id),
      ctx,
      ['memoryPromotions'],
    );
    addDuplicateIdIssues(
      input.memoryReflections.map((item) => item.id),
      ctx,
      ['memoryReflections'],
    );
    addDuplicateIdIssues(
      input.canonEvents.map((item) => item.id),
      ctx,
      ['canonEvents'],
    );
    addDuplicateIdIssues(
      input.canonFacts.map((item) => item.id),
      ctx,
      ['canonFacts'],
    );
    addDuplicateIdIssues(
      input.storylineUpdates.map((item) => item.id),
      ctx,
      ['storylineUpdates'],
    );
    addDuplicateIdIssues(
      input.relationChanges.map((item) => item.id),
      ctx,
      ['relationChanges'],
    );
    addDuplicateIdIssues(
      input.attributeChanges.map((item) => item.id),
      ctx,
      ['attributeChanges'],
    );
    addDuplicateIdIssues(
      input.beliefChanges.map((item) => item.id),
      ctx,
      ['beliefChanges'],
    );
    addDuplicateIdIssues(
      input.phantomChanges.map((item) => item.id),
      ctx,
      ['phantomChanges'],
    );
  });

export const storyCompletionReviewStepSchema = z.enum([
  'scene-summary',
  'memory-promotions',
  'memory-reflections',
  'canon-events',
  'canon-facts',
  'storylines',
  'relations',
  'attributes',
  'beliefs',
  'durable',
]);

export const storyCompletionReviewApplyStepInputSchema =
  storyCompletionReviewApplyInputSchema.extend({
    step: storyCompletionReviewStepSchema,
  });

export const storyCompletionReviewFinalizeInputSchema = z
  .object({
    projectId: storyIdSchema,
    sessionId: storyIdSchema,
    reviewId: storyIdSchema,
  })
  .strict();

export const storyCompletionReviewRegenerateSceneSummaryInputSchema = z
  .object({
    projectId: storyIdSchema,
    sessionId: storyIdSchema,
    reviewId: storyIdSchema,
    instructions: trimmedStringSchema.max(2000).default(''),
  })
  .strict();

export const storyCompletionReviewRegenerateMemoryReflectionInputSchema = z
  .object({
    projectId: storyIdSchema,
    sessionId: storyIdSchema,
    reviewId: storyIdSchema,
    reflectionId: storyIdSchema,
    instructions: trimmedStringSchema.max(2000).default(''),
  })
  .strict();

export const storyCompletionReviewRegenerateCanonFactInputSchema = z
  .object({
    projectId: storyIdSchema,
    sessionId: storyIdSchema,
    reviewId: storyIdSchema,
    canonFactId: storyIdSchema,
    instructions: trimmedStringSchema.max(2000).default(''),
  })
  .strict();

export const storyCompletionReviewRegenerateStorylineInputSchema = z
  .object({
    projectId: storyIdSchema,
    sessionId: storyIdSchema,
    reviewId: storyIdSchema,
    storylineId: storyIdSchema,
    instructions: trimmedStringSchema.max(2000).default(''),
  })
  .strict();

export const storyCompletionReviewRegenerateRelationChangeInputSchema = z
  .object({
    projectId: storyIdSchema,
    sessionId: storyIdSchema,
    reviewId: storyIdSchema,
    relationChangeId: storyIdSchema,
    instructions: trimmedStringSchema.max(2000).default(''),
  })
  .strict();

export const storyCompletionReviewRegenerateAttributeChangeInputSchema = z
  .object({
    projectId: storyIdSchema,
    sessionId: storyIdSchema,
    reviewId: storyIdSchema,
    attributeChangeId: storyIdSchema,
    instructions: trimmedStringSchema.max(2000).default(''),
  })
  .strict();

export const storyCompletionReviewRegenerateBeliefChangeInputSchema = z
  .object({
    projectId: storyIdSchema,
    sessionId: storyIdSchema,
    reviewId: storyIdSchema,
    beliefChangeId: storyIdSchema,
    instructions: trimmedStringSchema.max(2000).default(''),
  })
  .strict();

export const storyCompletionReviewRegeneratePhantomChangeInputSchema = z
  .object({
    projectId: storyIdSchema,
    sessionId: storyIdSchema,
    reviewId: storyIdSchema,
    phantomChangeId: storyIdSchema,
    instructions: trimmedStringSchema.max(2000).default(''),
  })
  .strict();

function addDuplicateIdIssues(
  ids: readonly string[],
  ctx: z.RefinementCtx,
  path: readonly (string | number)[],
): void {
  const seen = new Set<string>();

  for (const id of ids) {
    if (seen.has(id)) {
      ctx.addIssue({
        code: 'custom',
        message: `Duplicate completion review item id: ${id}.`,
        path: [...path],
      });
      return;
    }

    seen.add(id);
  }
}

export type StoryCompletionReviewPacket = z.output<typeof storyCompletionReviewPacketSchema>;
export type StoryCompletionReviewApplyInput = z.output<
  typeof storyCompletionReviewApplyInputSchema
>;
export type StoryCompletionReviewApplyStepInput = z.output<
  typeof storyCompletionReviewApplyStepInputSchema
>;
export type StoryCompletionReviewFinalizeInput = z.output<
  typeof storyCompletionReviewFinalizeInputSchema
>;
export type StoryCompletionReviewRegenerateSceneSummaryInput = z.output<
  typeof storyCompletionReviewRegenerateSceneSummaryInputSchema
>;
export type StoryCompletionReviewRegenerateMemoryReflectionInput = z.output<
  typeof storyCompletionReviewRegenerateMemoryReflectionInputSchema
>;
export type StoryCompletionReviewRegenerateCanonFactInput = z.output<
  typeof storyCompletionReviewRegenerateCanonFactInputSchema
>;
export type StoryCompletionReviewRegenerateStorylineInput = z.output<
  typeof storyCompletionReviewRegenerateStorylineInputSchema
>;
export type StoryCompletionReviewRegenerateRelationChangeInput = z.output<
  typeof storyCompletionReviewRegenerateRelationChangeInputSchema
>;
export type StoryCompletionReviewRegenerateAttributeChangeInput = z.output<
  typeof storyCompletionReviewRegenerateAttributeChangeInputSchema
>;
export type StoryCompletionReviewRegenerateBeliefChangeInput = z.output<
  typeof storyCompletionReviewRegenerateBeliefChangeInputSchema
>;
export type StoryCompletionReviewRegeneratePhantomChangeInput = z.output<
  typeof storyCompletionReviewRegeneratePhantomChangeInputSchema
>;
export type StoryCompletionReviewStep = z.output<typeof storyCompletionReviewStepSchema>;
export type StoryCompletionMemorySubject = z.output<typeof storyCompletionMemorySubjectSchema>;
export type StoryCompletionMemoryPromotion = z.output<typeof storyCompletionMemoryPromotionSchema>;
export type StoryCompletionMemoryReflection = z.output<
  typeof storyCompletionMemoryReflectionSchema
>;
export type StoryCompletionCanonEvent = z.output<typeof storyCompletionCanonEventSchema>;
export type StoryCompletionCanonFact = z.output<typeof storyCompletionCanonFactSchema>;
export type StoryCompletionCanonFactResult = z.output<typeof storyCompletionCanonFactResultSchema>;
export type StoryCompletionStorylineUpdate = z.output<typeof storyCompletionStorylineUpdateSchema>;
export type StoryCompletionStorylineResult = z.output<typeof storyCompletionStorylineResultSchema>;
export type StoryCompletionRelationChange = z.output<typeof storyCompletionRelationChangeSchema>;
export type StoryCompletionRelationChangeResult = z.output<
  typeof storyCompletionRelationChangeResultSchema
>;
export type StoryCompletionAttributeChange = z.output<
  typeof storyCompletionAttributeChangeSchema
>;
export type StoryCompletionAttributeChangeResult = z.output<
  typeof storyCompletionAttributeChangeResultSchema
>;
export type StoryCompletionBeliefChange = z.output<typeof storyCompletionBeliefChangeSchema>;
export type StoryCompletionBeliefChangeResult = z.output<
  typeof storyCompletionBeliefChangeResultSchema
>;
export type StoryCompletionPhantomChange = z.output<typeof storyCompletionPhantomChangeSchema>;
export type StoryCompletionPhantomChangeResult = z.output<
  typeof storyCompletionPhantomChangeResultSchema
>;
export type StoryCompletionPhantomSubjectKind = z.output<
  typeof storyCompletionPhantomSubjectKindSchema
>;
export type StoryCompletionCodexExtractionIssue = z.output<
  typeof storyCompletionCodexExtractionIssueSchema
>;

// --- Посекционный сбор завершения (экран сбора, 00plans/story-completion-gathering-plan.md) ---
// Кнопка «Завершить сцену» больше не запускает монолитный RPC: клиент с экрана завершения гоняет
// секции сбора по одной (каждая ≈ 1 LLM-вызов), партиалы персистятся в settings.story после каждой
// секции. Статуса 'running' в персисте нет — in-flight знает только клиент (упавший сервер не
// оставляет зависших статусов). Протухание партиалов невозможно по построению: в фазе 'completing'
// ходы заблокированы, а отмена сбора сбрасывает состояние целиком.

export const storyCompletionGatheringSectionIds = [
  'tail-checkpoint',
  'scene-summary',
  'canon-events',
  'canon-facts',
  'storylines',
  'relations',
  'attributes',
  'beliefs',
  'phantoms',
] as const;

export const storyCompletionGatheringSectionIdSchema = z.enum(storyCompletionGatheringSectionIds);

export const storyCompletionGatheringSectionStateSchema = z
  .object({
    // 'skipped' — экстрактор секции не сконфигурирован (терминально, ретрай бессмыслен);
    // финализация отразит это в codexExtractionIssues как status 'skipped' (как сегодня).
    status: z.enum(['pending', 'done', 'failed', 'skipped']),
    // Причина фейла для UI (ретрай-кнопка); null/omit — нет ошибки.
    error: z.string().trim().max(2000).nullish(),
    updatedAt: trimmedStringSchema.min(1),
  })
  .strict();

// Контент атрибут-форварда (Fix 10-real C.2): то, что attribute-экстрактор classified как
// «не атрибут» и форвардит в holder-scoped память при финализации. Зеркалит серверный
// StoryAttributeForward — партиал должен пережить перезагрузку страницы/сервера.
export const storyCompletionGatheringAttributeForwardSchema = z
  .object({
    holderEntityId: storyIdSchema,
    holderLabel: trimmedStringSchema.min(1).max(200),
    holderRefSlug: trimmedStringSchema.min(1).max(200).nullable(),
    attributeKey: trimmedStringSchema.min(1).max(200),
    value: z.string().trim().max(4000),
    note: z.string().trim().max(4000),
  })
  .strict();

const gatheringCollection = <T extends z.ZodTypeAny>(schema: T) =>
  z.array(schema).max(storyCompletionCollectionMaxItems).optional();

export const storyCompletionGatheringSchema = z
  .object({
    version: z.literal(1),
    id: storyIdSchema,
    startedAt: trimmedStringSchema.min(1),
    updatedAt: trimmedStringSchema.min(1),
    // Якорь старта (информационный + защитный ассерт финализации): последний message id сцены на
    // момент старта сбора. Ходы в 'completing' заблокированы, так что расходиться ему не с чем.
    sourceLastMessageId: storyIdSchema.nullable(),
    // Куда возвращает «Отменить сбор»: фаза сцены на момент старта (ready — ходов ещё не было).
    resumePhase: z.enum(['ready', 'playing']),
    turnCount: z.number().int().min(0),
    sections: z
      .object({
        'tail-checkpoint': storyCompletionGatheringSectionStateSchema,
        'scene-summary': storyCompletionGatheringSectionStateSchema,
        'canon-events': storyCompletionGatheringSectionStateSchema,
        'canon-facts': storyCompletionGatheringSectionStateSchema,
        storylines: storyCompletionGatheringSectionStateSchema,
        relations: storyCompletionGatheringSectionStateSchema,
        attributes: storyCompletionGatheringSectionStateSchema,
        beliefs: storyCompletionGatheringSectionStateSchema,
        phantoms: storyCompletionGatheringSectionStateSchema,
      })
      .strict(),
    partials: z
      .object({
        // Готовый LLM-итог сцены (секция scene-summary). Отсутствует до её завершения; fallback-стич
        // финализация построит сама (buildStorySceneCompletionReview).
        sceneSummary: z.string().trim().min(1).optional(),
        canonEvents: gatheringCollection(storyCompletionCanonEventSchema),
        canonEventsDroppedCount: z.number().int().min(0).optional(),
        canonFacts: gatheringCollection(storyCompletionCanonFactSchema),
        canonFactsRawCount: z.number().int().min(0).optional(),
        storylineUpdates: gatheringCollection(storyCompletionStorylineUpdateSchema),
        relationChanges: gatheringCollection(storyCompletionRelationChangeSchema),
        attributeChanges: gatheringCollection(storyCompletionAttributeChangeSchema),
        attributeForwards: gatheringCollection(storyCompletionGatheringAttributeForwardSchema),
        beliefChanges: gatheringCollection(storyCompletionBeliefChangeSchema),
        phantomChanges: gatheringCollection(storyCompletionPhantomChangeSchema),
      })
      .strict(),
  })
  .strict();

export type StoryCompletionGatheringSectionId = z.output<
  typeof storyCompletionGatheringSectionIdSchema
>;
export type StoryCompletionGatheringSectionState = z.output<
  typeof storyCompletionGatheringSectionStateSchema
>;
export type StoryCompletionGathering = z.output<typeof storyCompletionGatheringSchema>;
export type StoryCompletionGatheringAttributeForward = z.output<
  typeof storyCompletionGatheringAttributeForwardSchema
>;

// Зависимости секций (единый источник для сервера-валидатора и клиент-оркестратора):
// tail-checkpoint → scene-summary → {canon-events → canon-facts; storylines/relations/attributes/
// beliefs/phantoms}.
export const storyCompletionGatheringSectionDependencies: Readonly<
  Record<StoryCompletionGatheringSectionId, readonly StoryCompletionGatheringSectionId[]>
> = {
  'tail-checkpoint': [],
  'scene-summary': ['tail-checkpoint'],
  'canon-events': ['scene-summary'],
  'canon-facts': ['canon-events'],
  storylines: ['scene-summary'],
  relations: ['scene-summary'],
  attributes: ['scene-summary'],
  beliefs: ['scene-summary'],
  phantoms: ['scene-summary'],
};
