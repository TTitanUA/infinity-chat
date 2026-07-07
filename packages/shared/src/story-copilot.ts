import { z } from 'zod';
import { jsonValueSchema } from './ipc/json';
import { storyEntityKindIdSchema } from './story-codex';
import { storyInitiativeScaleSchema, storyVoiceScaleSchema } from './story-character-agents';
import {
  storyParameterAgencyModeSchema,
  storyParameterDetailLevelSchema,
  storyParameterGenreSchema,
  storyParameterPaceSchema,
  storyParameterPerspectiveSchema,
  storyParameterRatingSchema,
  storyParameterToneSchema,
} from './story-settings';
import { storySceneTempoSchema } from './story-scene-settings';
import { storyProfileFieldCreateSchema } from './story-profile-fields';
import { storyAttributeLibraryCreateSchema } from './story-attribute-library';

const trimmedStringSchema = z.string().trim();
const storyIdSchema = trimmedStringSchema.min(1).max(160);
const isoTimestampSchema = trimmedStringSchema.min(1);

// Соавтор Ф4 (хранение, без LLM) + Ф5 (диспетчер/операции): треды — существующие sessions с
// settings_json.kind = 'copilot-thread'; предложения — типизированные payload'ы, применяемые
// серверными кодекс-сервисами. Ф5 добавляет 'scene.propose' (черновик сцены) и секцию `agent`
// в патч сущности, плюс схему решения диспетчера (reply | operation). Ф7a добавляет 'draft.patch'
// (правка черновика истории целиком) и 'belief.author' (авторское убеждение персонажа о другом).
// Ф7b добавляет 'parameters.patch' (частичная правка параметров истории — жанры/тон/темп/рейтинг).
// Ф7c добавляет 'scene.patch' (правка подготовки существующей сцены), 'profile-field.create'
// (новое поле профиля вида сущности) и 'attribute-template.create' (новый шаблон библиотеки
// атрибутов) — финальная тройка операций, закрывающая снос клиентских drawer-ассистентов.

export const copilotProposalKindSchema = z.enum([
  'entity.patch',
  'entity.create',
  'relation.create',
  'scene.propose',
  'draft.patch',
  'belief.author',
  'parameters.patch',
  'scene.patch',
  'profile-field.create',
  'attribute-template.create',
]);

// Ф5: секция агента персонажа в патче — те же оркестрационные ручки, что и
// storyCharacterAgentConfigSchema (@shared/story-character-agents.ts), но целиком опциональные:
// диспетчер/операция предлагают только то, что реально меняют, остальное сервер не трогает.
export const copilotEntityPatchAgentPayloadSchema = z
  .object({
    enabled: z.boolean().optional(),
    displayName: trimmedStringSchema.max(120).optional(),
    initiative: storyInitiativeScaleSchema.optional(),
    voice: storyVoiceScaleSchema.optional(),
    goals: z.array(trimmedStringSchema.max(500)).max(20).optional(),
    boundaries: z.array(trimmedStringSchema.max(500)).max(20).optional(),
  })
  .strict();

export type CopilotEntityPatchAgentPayload = z.output<typeof copilotEntityPatchAgentPayloadSchema>;

// entityId обязателен, остальное — опциональный патч (сервер мержит attributes/attributeVisibility
// с текущим состоянием сущности — см. copilot-service.ts; storyCodex:updateEntity САМ не мержит).
export const copilotEntityPatchPayloadSchema = z
  .object({
    entityId: storyIdSchema,
    attributes: z.record(z.string(), z.string()).optional(),
    summary: trimmedStringSchema.max(5000).optional(),
    attributeVisibility: z.record(z.string(), z.enum(['public', 'private'])).optional(),
    agent: copilotEntityPatchAgentPayloadSchema.optional(),
  })
  .strict();

const copilotEntityCreateRelationSchema = z
  .object({
    targetEntityId: storyIdSchema,
    relationType: trimmedStringSchema.min(1).max(160),
  })
  .strict();

export const copilotEntityCreatePayloadSchema = z
  .object({
    kindId: storyEntityKindIdSchema,
    name: trimmedStringSchema.min(1).max(300),
    label: trimmedStringSchema.min(1).max(300).optional(),
    summary: trimmedStringSchema.max(5000).optional(),
    attributes: z.record(z.string(), z.string()),
    // Per-attribute видимость при создании: операции извлечения (draft.extract, entity.create)
    // кладут сюда «всё извлечённое приватно» (см. copilot-operations/extracted-attributes.ts),
    // apply пробрасывает в storyCodex:createEntity ПОВЕРХ default_visibility полей.
    attributeVisibility: z.record(z.string(), z.enum(['public', 'private'])).optional(),
    // Связи новой сущности с существующими. Соавтор их БОЛЬШЕ НЕ генерирует автоматически (решение
    // автора 2026-07-07 — извлечение связей вынесено в отдельную операцию relations.extract): поле
    // остаётся optional только для back-compat с уже сохранёнными в БД предложениями (copilot_
    // proposals.payload_json) и как канал для ручного применения. apply-путь (applyEntityCreate-
    // Proposal) по-прежнему их обрабатывает, если поле присутствует.
    relations: z.array(copilotEntityCreateRelationSchema).max(10).optional(),
  })
  .strict();

// Ф5: черновик новой сцены — участники/место/опенинг, которые автор может принять и сразу сыграть.
// locationEntityId — необязательная привязка к сущности-локации (текстовое location остаётся, если
// диспетчер не смог/не захотел резолвить конкретную сущность).
export const copilotSceneProposePayloadSchema = z
  .object({
    title: trimmedStringSchema.min(1).max(200),
    location: trimmedStringSchema.max(500).optional(),
    locationEntityId: storyIdSchema.optional(),
    participantEntityIds: z.array(storyIdSchema).min(1).max(12),
    openingSituation: trimmedStringSchema.min(1).max(5000),
  })
  .strict();

export type CopilotSceneProposePayload = z.output<typeof copilotSceneProposePayloadSchema>;

// Ф7a: правка черновика истории — ОДНА LLM-стадия с СЫРЫМ текстовым выходом (не JSON — большой
// markdown в JSON-строке ломается на локальной модели из-за экранирования кавычек/переводов строк),
// поэтому payload несёт уже готовый полный текст черновика, а не структурированный патч.
// Кап 200_000 символов совпадает с storyProjectDraftSettingsSchema.draftMarkdown (@shared/story-settings)
// — payload не должен быть жёстче поля, которое в итоге примет значение при apply.
export const copilotDraftPatchPayloadSchema = z
  .object({
    revisedMarkdown: trimmedStringSchema.min(1).max(200_000),
    summary: trimmedStringSchema.min(1).max(500),
  })
  .strict();

export type CopilotDraftPatchPayload = z.output<typeof copilotDraftPatchPayloadSchema>;

// Ф7a: авторское убеждение персонажа (holder) о другом (target) — тот же смысл, что канал
// storyCodex:authorCharacterBelief, но как proposal на подтверждение автору (draft.extract из
// черновика создаёт их пачкой через мульти-proposal). aboutAttribute — необязательная привязка к
// атрибуту цели (для верификации против правды в панели перспектив); confidence — 0..1, по
// умолчанию не задан (аппликатор сам подставит дефолт при необходимости).
export const copilotBeliefAuthorPayloadSchema = z
  .object({
    holderEntityId: storyIdSchema,
    targetEntityId: storyIdSchema,
    aboutAttribute: trimmedStringSchema.min(1).max(160).optional(),
    belief: trimmedStringSchema.min(1).max(2000),
    confidence: z.number().min(0).max(1).optional(),
  })
  .strict();

export type CopilotBeliefAuthorPayload = z.output<typeof copilotBeliefAuthorPayloadSchema>;

// Ф7b: частичная правка параметров истории (жанры/тон/темп/перспектива/детальность/агентность/
// рейтинг/заметки) — та же форма патча, что клиентский
// story-parameters-assistant-tools.ts StoryParametersPatch (снесён вместе с drawer'ом), перенесённая
// на сервер как операция-исполнитель. Все поля опциональны: и диспетчер, и модель предлагают только
// то, что реально просит автор — остальные параметры аппликатор оставляет как есть (см.
// copilot-service.ts applyParametersPatchProposal, канал projects:updateStoryParameters заменяет
// объект parameters ЦЕЛИКОМ, поэтому мерж с текущим состоянием обязателен на аппликаторе).
export const copilotParametersPatchPayloadSchema = z
  .object({
    patch: z
      .object({
        agencyMode: storyParameterAgencyModeSchema.optional(),
        detailLevel: storyParameterDetailLevelSchema.optional(),
        genres: z.array(storyParameterGenreSchema).min(1).max(8).optional(),
        notes: trimmedStringSchema.max(5000).optional(),
        pace: storyParameterPaceSchema.optional(),
        perspective: storyParameterPerspectiveSchema.optional(),
        rating: storyParameterRatingSchema.optional(),
        toneTags: z.array(storyParameterToneSchema).min(1).max(8).optional(),
      })
      .strict(),
    summary: trimmedStringSchema.min(1).max(500),
  })
  .strict();

export type CopilotParametersPatchPayload = z.output<typeof copilotParametersPatchPayloadSchema>;

// Ф7c: частичная правка подготовки СУЩЕСТВУЮЩЕЙ сцены — та же форма патча, что у клиентского
// снесённого story-scene-assistant-tools.ts SceneProfilePatch, но перенесённая на сервер как
// операция-исполнитель. Лимиты полей actors — ТЕ ЖЕ, что storySceneActorSchema
// (@shared/story-scene-settings.ts): не изобретаем отдельные капы, иначе аппликатор мог бы принять
// патч, который не пройдёт валидацию самой сцены при мерже. locationEntityId: null явно отвязывает
// сцену от сущности-локации (оставляя текстовое `location` как есть) — undefined просто не меняет
// поле (частичный патч).
export const copilotScenePatchPayloadSchema = z
  .object({
    sceneSessionId: storyIdSchema,
    title: trimmedStringSchema.min(1).max(200).optional(),
    location: trimmedStringSchema.max(500).optional(),
    locationEntityId: storyIdSchema.nullable().optional(),
    participantEntityIds: z.array(storyIdSchema).max(50).optional(),
    openingSituation: trimmedStringSchema.max(5000).optional(),
    possibleDevelopments: z.array(trimmedStringSchema.min(1).max(1000)).max(20).optional(),
    direction: z
      .object({
        tempo: storySceneTempoSchema.optional(),
        toneTags: z.array(trimmedStringSchema.max(60)).max(12).optional(),
        notes: trimmedStringSchema.max(2000).optional(),
        maxReactors: z.number().int().min(1).max(8).optional(),
      })
      .strict()
      .optional(),
    actors: z
      .array(
        z
          .object({
            entityId: storyIdSchema,
            roleLabel: trimmedStringSchema.max(240).optional(),
            instructions: trimmedStringSchema.max(2000).optional(),
            goals: z.array(trimmedStringSchema.max(240)).max(10).optional(),
            conditions: z.array(trimmedStringSchema.max(80)).max(10).optional(),
            position: trimmedStringSchema.max(200).optional(),
          })
          .strict(),
      )
      .max(12)
      .optional(),
  })
  .strict();

export type CopilotScenePatchPayload = z.output<typeof copilotScenePatchPayloadSchema>;

// Ф7c: предложение нового поля профиля вида сущности — payload несёт готовый create-запрос (те же
// поля, что и IPC-канал storyCodex:createProfileField, переиспользуем схему целиком импортом, а не
// дублируем поля/лимиты). kindId живёт здесь же — операция создаётся для конкретного вида сущности
// (character/location/faction/...), диспетчер передаёт его через ctx.kindId.
export const copilotProfileFieldCreatePayloadSchema = storyProfileFieldCreateSchema;

export type CopilotProfileFieldCreatePayload = z.output<typeof copilotProfileFieldCreatePayloadSchema>;

// Ф7c: предложение нового шаблона в глобальную библиотеку атрибутов — payload оборачивает готовый
// create-запрос библиотеки (storyLibrary:createTemplate) полем `template`, а не расплющивает его на
// верхний уровень — так describeCopilotProposal/панель могут строить карточку без риска коллизии
// имён полей с другими kind (напр. будущий summary верхнего уровня).
export const copilotAttributeTemplatePayloadSchema = z
  .object({
    template: storyAttributeLibraryCreateSchema,
  })
  .strict();

export type CopilotAttributeTemplatePayload = z.output<typeof copilotAttributeTemplatePayloadSchema>;

// relation.create (двухступенчатое извлечение связей): связь между ДВУМЯ УЖЕ СУЩЕСТВУЮЩИМИ сущностями
// кодекса. Обе стороны — резолвнутые id (операция relations.extract резолвит имена в id ДО предложения).
// Apply — fail-loud (как entity.create): если любая сторона недоступна/архивна, предложение не применяется.
export const copilotRelationCreatePayloadSchema = z
  .object({
    sourceEntityId: storyIdSchema,
    targetEntityId: storyIdSchema,
    relationType: z.string().trim().min(1).max(160),
    // Подробность связи (стадия деталей relations.extract, 2026-07-07): короткая проза о сути/истории
    // отношения. Пишется в attributes.summary связи и питает текст факта связи в промпте НПС
    // («A → тип → B — summary»). Необязательна — каркасная стадия даёт связь и без неё.
    summary: z.string().trim().max(500).optional(),
  })
  .strict();

export type CopilotRelationCreatePayload = z.output<typeof copilotRelationCreatePayloadSchema>;

export const copilotProposalPayloadSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('entity.patch'), payload: copilotEntityPatchPayloadSchema }).strict(),
  z
    .object({ kind: z.literal('entity.create'), payload: copilotEntityCreatePayloadSchema })
    .strict(),
  z
    .object({ kind: z.literal('relation.create'), payload: copilotRelationCreatePayloadSchema })
    .strict(),
  z
    .object({ kind: z.literal('scene.propose'), payload: copilotSceneProposePayloadSchema })
    .strict(),
  z.object({ kind: z.literal('draft.patch'), payload: copilotDraftPatchPayloadSchema }).strict(),
  z.object({ kind: z.literal('belief.author'), payload: copilotBeliefAuthorPayloadSchema }).strict(),
  z
    .object({ kind: z.literal('parameters.patch'), payload: copilotParametersPatchPayloadSchema })
    .strict(),
  z.object({ kind: z.literal('scene.patch'), payload: copilotScenePatchPayloadSchema }).strict(),
  z
    .object({
      kind: z.literal('profile-field.create'),
      payload: copilotProfileFieldCreatePayloadSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('attribute-template.create'),
      payload: copilotAttributeTemplatePayloadSchema,
    })
    .strict(),
]);

export type CopilotProposalKind = z.output<typeof copilotProposalKindSchema>;
export type CopilotEntityPatchPayload = z.output<typeof copilotEntityPatchPayloadSchema>;
export type CopilotEntityCreatePayload = z.output<typeof copilotEntityCreatePayloadSchema>;
export type CopilotProposalPayload = z.output<typeof copilotProposalPayloadSchema>;

// Ф5: выход диспетчера соавтора — ровно одно из двух: обычный текстовый ответ, либо запуск типовой
// операции (исполнитель — отдельная LLM-стадия/стадии в copilot-operations/*). instruction —
// подробная инструкция исполнителю на русском (см. copilot-dispatcher.ts, системный промпт).
// Ф7a добавляет 'draft.patch' (правка/написание черновика), 'draft.extract' (сущности из черновика)
// и 'beliefs.extract' (убеждения персонажей из черновика) — все три читают черновик сами, поэтому
// не нуждаются в отдельных полях контракта диспетчера (targetEntityId/kindId остаются опциональными).
// Ф7b добавляет 'parameters.patch' (настройка параметров истории) — тоже без отдельных полей.
// Ф7c добавляет 'scene.patch' (targetEntityId несёт ref СЦЕНЫ — резолвится по snapshot.sceneDirectory,
// не entityDirectory), 'profile-field.create' и 'attribute-template.create' (kindId — вид сущности,
// для которой предлагается поле; у attribute-template.create kindId в самом payload шаблона).
export const copilotOperationKindSchema = z.enum([
  'entity.patch',
  'entity.create',
  'entity.fields-preview',
  'entity.fill-from-draft',
  'entity.fill-agent-from-draft',
  'entity.fill-agent',
  'audit.fill',
  'scene.propose',
  'draft.patch',
  'draft.extract',
  'draft.preview',
  'beliefs.extract',
  'relations.extract',
  'relations.suggest',
  'perspectives.suggest',
  'parameters.patch',
  'scene.patch',
  'profile-field.create',
  'attribute-template.create',
]);

export type CopilotOperationKind = z.output<typeof copilotOperationKindSchema>;

export const copilotDispatcherDecisionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('reply'), text: trimmedStringSchema.min(1).max(4000) }).strict(),
  z
    .object({
      action: z.literal('operation'),
      operation: copilotOperationKindSchema,
      instruction: trimmedStringSchema.min(1).max(2000),
      // Для entity.patch / audit.fill — id (или refSlug/label — резолвится на сервере) целевой сущности.
      targetEntityId: storyIdSchema.optional(),
      // Для entity.create — вид создаваемой сущности.
      kindId: storyEntityKindIdSchema.optional(),
    })
    .strict(),
]);

export type CopilotDispatcherDecision = z.output<typeof copilotDispatcherDecisionSchema>;

// Провенанс живёт на строке предложения (кто породил: тред/операция/источник) — замена снесённой
// статусной модели сущностей (00docs/story-author-copilot-design.md, П5).
export const copilotProposalProvenanceSchema = z
  .object({
    source: trimmedStringSchema.min(1).max(120).optional(),
    operation: trimmedStringSchema.min(1).max(120).optional(),
  })
  .catchall(jsonValueSchema);

export type CopilotProposalProvenance = z.output<typeof copilotProposalProvenanceSchema>;

// Контекст-осознанность соавтора: тред создаётся на конкретном экране (surface) и, если открыта
// карточка сущности/сцены, помнит её id. Контекст ФИКСИРУЕТСЯ ПРИ СТАРТЕ треда (заморожен) и
// определяет, какие операции доступны диспетчеру (COPILOT_SURFACE_OPERATIONS) + авто-таргет открытой
// сущности/сцены (см. copilot-service.ts executeCopilotTurnPipeline).
export const copilotSurfaceSchema = z.enum([
  'project', // хаб/неизвестный экран — без ограничений (все операции); фолбэк для легаси-тредов
  'parameters',
  'draft',
  'world-wiki',
  'entity',
  'profile-fields',
  'scene',
  'map',
  'memory',
  'session',
  'library',
]);

export type CopilotSurface = z.output<typeof copilotSurfaceSchema>;

// Каноническая (выходная) форма scope.
export const copilotThreadScopeSchema = z
  .object({
    surface: copilotSurfaceSchema.default('project'),
    entityId: storyIdSchema.optional(),
    entityKindId: storyEntityKindIdSchema.optional(),
    sceneId: storyIdSchema.optional(),
  })
  .strict();

export type CopilotThreadScope = z.output<typeof copilotThreadScopeSchema>;

// Легаси-форма scope была { type: 'project'|'entity'|'scene'|'draft', id? } (до контекст-осознанности).
// Старые треды в БД несут её в settings_json → без нормализации copilotThreadSettingsSchema.safeParse
// упал бы, isCopilotThreadSession вернул бы false и тред ПРОПАЛ бы из списка (parseCopilotThreadSettings
// бросает). Поэтому вход нормализуем: новую форму (есть surface) пропускаем как есть, легаси маппим на
// surface (id → entityId/sceneId).
export const copilotThreadScopeInputSchema = z.preprocess(
  (value) => normalizeLegacyCopilotThreadScope(value),
  copilotThreadScopeSchema,
);

function normalizeLegacyCopilotThreadScope(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return value;
  }

  const record = value as Record<string, unknown>;

  if ('surface' in record || !('type' in record)) {
    return value;
  }

  const id = typeof record.id === 'string' ? record.id : undefined;

  switch (record.type) {
    case 'entity':
      return id === undefined ? { surface: 'entity' } : { surface: 'entity', entityId: id };
    case 'scene':
      return id === undefined ? { surface: 'scene' } : { surface: 'scene', sceneId: id };
    case 'draft':
      return { surface: 'draft' };
    default:
      return { surface: 'project' };
  }
}

// Операции «наполнения кодекса из черновика» — читают ПРОЕКТНЫЙ черновик и/или работают с кодексом,
// НЕ зависят от конкретной открытой карточки. Доступны на всех авторских экранах кодекса (черновик,
// вики мира, карточка сущности, карта), чтобы «извлеки X из черновика» работало отовсюду, где автор
// строит мир. Иначе диспетчер молча деградирует в ближайшую разрешённую операцию (напр. draft.extract
// → одиночный entity.create), что и ловил пользователь на каждом экране по очереди.
const COPILOT_DRAFT_EXTRACTION_OPERATIONS = [
  'entity.create',
  'draft.extract',
  'draft.preview',
  'beliefs.extract',
  'relations.extract',
] as const satisfies readonly CopilotOperationKind[];

// Карта «экран → доступные операции соавтора». project = все операции (фолбэк/хаб). Диспетчер получает
// промпт только с разрешёнными операциями, раннер деградирует прочее в reply-подсказку (см.
// copilot-service.ts). Принцип: конфиг-экраны (параметры/поля/сцена/библиотека) — только свои операции;
// авторские экраны кодекса делят общий набор наполнения из черновика + свою специфику; auto-target
// открытой сущности/сцены — на entity/scene (см. executeCopilotTurnPipeline).
export const COPILOT_SURFACE_OPERATIONS: Record<CopilotSurface, readonly CopilotOperationKind[]> = {
  project: copilotOperationKindSchema.options,
  parameters: ['parameters.patch'],
  draft: ['draft.patch', ...COPILOT_DRAFT_EXTRACTION_OPERATIONS],
  'world-wiki': ['entity.patch', 'audit.fill', ...COPILOT_DRAFT_EXTRACTION_OPERATIONS],
  entity: [
    'entity.patch',
    'entity.fields-preview',
    'entity.fill-from-draft',
    'entity.fill-agent-from-draft',
    'entity.fill-agent',
    'relations.suggest',
    'perspectives.suggest',
    'audit.fill',
    'profile-field.create',
    ...COPILOT_DRAFT_EXTRACTION_OPERATIONS,
  ],
  'profile-fields': ['profile-field.create', 'attribute-template.create'],
  scene: ['scene.patch', 'scene.propose'],
  map: ['scene.propose', ...COPILOT_DRAFT_EXTRACTION_OPERATIONS],
  memory: [],
  session: [],
  library: ['attribute-template.create'],
};

// Человекочитаемые лейблы экранов — для заголовка панели соавтора и подсказок «доступно на экране X».
export const COPILOT_SURFACE_LABELS: Record<CopilotSurface, string> = {
  project: 'Проект',
  parameters: 'Параметры истории',
  draft: 'Черновик',
  'world-wiki': 'Вики мира',
  entity: 'Карточка сущности',
  'profile-fields': 'Поля профиля',
  scene: 'Подготовка сцены',
  map: 'Карта',
  memory: 'Память',
  session: 'Сессия',
  library: 'Библиотека атрибутов',
};

export function resolveAllowedCopilotOperations(
  scope: CopilotThreadScope | null | undefined,
): readonly CopilotOperationKind[] {
  return COPILOT_SURFACE_OPERATIONS[scope?.surface ?? 'project'];
}

// Форма session.settings_json для тредов соавтора; закрытие треда пишет ДЕТЕРМИНИРОВАННУЮ сводку
// (никакого LLM в Ф4 — см. copilot-service.ts closeThread).
export const copilotThreadSettingsSchema = z
  .object({
    kind: z.literal('copilot-thread'),
    scope: copilotThreadScopeInputSchema.optional(),
    closedSummary: trimmedStringSchema.max(5000).optional(),
  })
  .strict();

export type CopilotThreadSettings = z.output<typeof copilotThreadSettingsSchema>;

export function isCopilotThreadSession(settings: unknown): settings is CopilotThreadSettings {
  return copilotThreadSettingsSchema.safeParse(settings).success;
}

export function buildCopilotThreadSettings(input: {
  readonly scope?: CopilotThreadScope;
  readonly closedSummary?: string;
}): CopilotThreadSettings {
  return copilotThreadSettingsSchema.parse({
    kind: 'copilot-thread',
    ...(input.scope === undefined ? {} : { scope: input.scope }),
    ...(input.closedSummary === undefined ? {} : { closedSummary: input.closedSummary }),
  });
}

export const copilotProposalStatusSchema = z.enum(['pending', 'accepted', 'rejected']);

export const copilotProposalDtoSchema = z
  .object({
    id: storyIdSchema,
    projectId: storyIdSchema,
    threadSessionId: storyIdSchema,
    messageId: storyIdSchema.nullable(),
    kind: copilotProposalKindSchema,
    payload: jsonValueSchema,
    status: copilotProposalStatusSchema,
    provenance: jsonValueSchema,
    appliedAt: isoTimestampSchema.nullable(),
    error: trimmedStringSchema.nullable(),
    createdAt: isoTimestampSchema,
    updatedAt: isoTimestampSchema,
  })
  .strict();

export type CopilotProposalDto = z.output<typeof copilotProposalDtoSchema>;

export const copilotThreadStatusSchema = z.enum(['active', 'archived']);

export const copilotThreadDtoSchema = z
  .object({
    id: storyIdSchema,
    title: trimmedStringSchema.min(1),
    status: copilotThreadStatusSchema,
    scope: copilotThreadScopeSchema.nullable(),
    closedSummary: trimmedStringSchema.nullable(),
    createdAt: isoTimestampSchema,
    pendingProposalCount: z.number().int().nonnegative(),
  })
  .strict();

export type CopilotThreadDto = z.output<typeof copilotThreadDtoSchema>;

// Маркер скрытого служебного проекта-контейнера соавтора библиотеки (снос пикера проектов на
// /library*, жёсткий фидбек пользователя — «Какие нах проекты, это БИБЛИОТЕКА!!!»). Треды соавтора
// физически живут в сессиях проекта (sessions.project_id NOT NULL), поэтому под капотом заводится
// ОДИН project с settings_json.systemRole === этому маркеру — пользователь его никогда не видит
// (projects:list фильтрует такие проекты на сервере, см. projects-service.ts). Живёт в shared, а не
// только на сервере, потому что и сервер (copilot-service.ts ensureLibraryScope/sendTurn), и тесты
// (register-ipc-handlers.test.ts, copilot-service.test.ts) должны сравниваться с ОДНИМ значением.
export const COPILOT_LIBRARY_SYSTEM_ROLE = 'copilot-library';

const copilotLibraryProjectSettingsSchema = z
  .object({ systemRole: z.literal(COPILOT_LIBRARY_SYSTEM_ROLE) })
  .catchall(jsonValueSchema);

/** true, если project.settings_json несёт маркер служебного контейнера библиотеки соавтора — та же
 * форма проверки (safeParse без throw), что и isCopilotThreadSession выше. Используется и на сервере
 * (projects-service.ts фильтрует список, copilot-service.ts резолвит/детектит library-режим), и в
 * тестах — единая точка правды о форме маркера, а не россыпь `settings.systemRole === '...'` инлайн. */
export function isCopilotLibraryProjectSettings(settings: unknown): boolean {
  return copilotLibraryProjectSettingsSchema.safeParse(settings).success;
}
