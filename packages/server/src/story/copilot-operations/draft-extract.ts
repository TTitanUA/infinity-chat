import { z } from 'zod';
import { decodeJson } from '@main/db/json';
import type { JsonValue } from '@main/db/schema';
import { copilotEntityCreatePayloadSchema, type CopilotEntityCreatePayload } from '@shared/story-copilot';
import {
  STORY_ENTITY_KIND_LABELS,
  storyEntityKindIdSchema,
  type StoryEntityKindId,
} from '@shared/story-codex';
import { storyProjectDraftSettingsSchema } from '@shared/story-settings';
import { resolveCopilotEntityRef, type CopilotDirectoryEntry } from '../copilot-project-snapshot';
import { chunkDraftMarkdown } from './draft-chunking';
import {
  buildStoryExtractedAttributeVisibility,
  remapStoryExtractedAttributeKeys,
} from './extracted-attributes';
import {
  completeCopilotStageJson,
  CopilotOperationError,
  fixCopilotJsonSemicolons,
  type CopilotOperationContext,
  type CopilotOperationResult,
} from './types';

/**
 * Операция «извлечь сущности из черновика» (Ф7a): две LLM-стадии — сначала СУЩНОСТИ (по образцу
 * entity-create.ts card-стадии, но пачкой и с дедупом против директории проекта), затем СВЯЗИ новых
 * сущностей с уже существующими (связи новых-с-новыми в v1 не поддерживаются — цель должна
 * существовать на момент apply). Результат — мульти-proposal: первая сущность становится главным
 * CopilotOperationResult, остальные уходят в extraProposals (тот же kind entity.create).
 */

const COPILOT_DRAFT_EXTRACT_ENTITIES_RETRY_HINT =
  'Прошлый ответ не распарсился. Верни строго валидный JSON по схеме без markdown и пояснений. Пары ключ-значение внутри объектов разделяй ЗАПЯТЫМИ, не точками с запятой.';
const COPILOT_DRAFT_EXTRACT_RELATIONS_RETRY_HINT =
  'Прошлый ответ не распарсился. Верни строго валидный JSON по схеме без markdown и пояснений. Пары ключ-значение внутри объектов разделяй ЗАПЯТЫМИ, не точками с запятой.';
const COPILOT_DRAFT_EXTRACT_CONSOLIDATION_RETRY_HINT =
  'Прошлый ответ не распарсился. Верни строго валидный JSON {"groups":[{"keep":<номер>,"drop":[<номера>]}]} без markdown и пояснений.';
// Кап на сущности В ОДНОМ куске (ответ модели на один чанк). Итоговый кап после дедупа по всем
// кускам — COPILOT_DRAFT_EXTRACT_MAX_ENTITIES_TOTAL: свип по большому черновику должен уметь поднять
// больше сущностей, чем помещалось в один обрезанный до 24k промпт (иначе покрытие хвоста бессмысленно).
const COPILOT_DRAFT_EXTRACT_MAX_ENTITIES = 12;
// Итоговый кап (≤ 30 — потолок proposalIds в контракте sendTurn, с запасом на главный proposal).
const COPILOT_DRAFT_EXTRACT_MAX_ENTITIES_TOTAL = 24;
const COPILOT_DRAFT_EXTRACT_MAX_RELATIONS_PER_ENTITY = 10;
// Бюджет символов на один кусок черновика (стадия сущностей): чанкер режет черновик на куски этого
// размера, стадия сущностей обходит все куски (см. draft-chunking.ts).
const COPILOT_DRAFT_EXTRACT_CHUNK_CHARS = 24_000;
// Стадия связей намеренно получает МЕНЬШЕ контекста, чем стадия сущностей: её задача — сопоставить уже
// извлечённые новые сущности с директорией, а не открывать новое, поэтому ей хватает головы каждого
// куска. Держим прежний per-call бюджет 8k (не раздуваем контекст локальной модели): связи свипаются по
// тем же кускам, что и сущности, но каждый вызов берёт лишь первые 8k своего куска.
const COPILOT_DRAFT_EXTRACT_RELATIONS_CHUNK_CHARS = 8_000;

const copilotDraftExtractEntityDraftSchema = z
  .object({
    kindId: z.string().trim().min(1).max(60).optional(),
    name: z.string().trim().min(1).max(300),
    summary: z.string().trim().max(500).optional(),
    attributes: z.record(z.string(), z.string()).optional(),
  })
  .strict();

type CopilotDraftExtractEntityDraft = z.output<typeof copilotDraftExtractEntityDraftSchema>;

const copilotDraftExtractEntitiesDraftSchema = z
  .object({
    entities: z.array(copilotDraftExtractEntityDraftSchema).max(COPILOT_DRAFT_EXTRACT_MAX_ENTITIES),
  })
  .strict();

const copilotDraftExtractRelationDraftSchema = z
  .object({
    sourceName: z.string().trim().min(1).max(300),
    // Цель — ПО ИМЕНИ существующей сущности, не по UUID: локальная модель id копировать не умеет
    // (лепит один и тот же id на все связи). Имя резолвим в реальный id через resolveCopilotEntityRef.
    targetName: z.string().trim().min(1).max(300),
    relationType: z.string().trim().max(160).optional(),
  })
  .strict();

const copilotDraftExtractRelationsDraftSchema = z
  .object({
    relations: z.array(copilotDraftExtractRelationDraftSchema).max(
      COPILOT_DRAFT_EXTRACT_MAX_ENTITIES * COPILOT_DRAFT_EXTRACT_MAX_RELATIONS_PER_ENTITY,
    ),
  })
  .strict();

// Стадия-консолидатор: модель указывает группы дублей одного носителя ссылками на НОМЕРА входного
// списка (1-based) — keep=каноничная запись, drop=варианты под снос. Индексы устойчивее к тому, что
// локалка слегка перепишет имя в ответе, чем матч по строке имени.
const copilotDraftExtractConsolidationGroupSchema = z
  .object({
    keep: z.number().int().min(1),
    drop: z.array(z.number().int().min(1)).max(COPILOT_DRAFT_EXTRACT_MAX_ENTITIES_TOTAL),
  })
  .strict();

const copilotDraftExtractConsolidationSchema = z
  .object({
    groups: z
      .array(copilotDraftExtractConsolidationGroupSchema)
      .max(COPILOT_DRAFT_EXTRACT_MAX_ENTITIES_TOTAL),
  })
  .strict();

export async function runDraftExtractOperation(
  ctx: CopilotOperationContext,
): Promise<CopilotOperationResult> {
  const draftMarkdown = readDraftMarkdown(ctx.project.settings_json);

  if (draftMarkdown.trim().length === 0) {
    throw new CopilotOperationError('Черновик пуст — извлекать нечего.');
  }

  // Свип по всему черновику вместо обрезки на 24k: чанкер режет черновик по секциям, каждая стадия
  // обходит все куски. Маленький черновик = один кусок = прежнее поведение (без лишних вызовов).
  const chunking = chunkDraftMarkdown(draftMarkdown, { maxChars: COPILOT_DRAFT_EXTRACT_CHUNK_CHARS });

  if (chunking.totalChunks > chunking.chunks.length) {
    ctx.emitProgress?.(
      `Черновик крупный — беру первые ${chunking.chunks.length} из ${chunking.totalChunks} частей`,
    );
  }

  // Виды, которые просил автор («извлеки персонажей» → только character): сужают и промпт стадии
  // сущностей, и детерминированный пост-фильтр в dedupeEntityDrafts. Без этого исполнитель хардкодом
  // тащил все виды, игнорируя просьбу автора (инцидент «попросил персонажей — потащил всё»).
  // По сообщению АВТОРА, не по перефразу диспетчера: диспетчер разворачивает «извлеки канон» в
  // «локации/фракции/правила/магсистемы» и парсинг его instruction подтянул бы лишние виды.
  const { kinds: requestedKinds, restricted } = resolveDraftExtractKinds(
    ctx.userMessage ?? ctx.instruction,
  );
  const allowedKinds = new Set<string>(requestedKinds);
  // Единственный запрошенный вид становится дефолтом для сущности с пустым/мусорным kindId (автор
  // просил локации — модель забыла проставить вид — считаем это локацией, а не персонажем-по-умолчанию).
  const fallbackKind: StoryEntityKindId = requestedKinds.length === 1 ? requestedKinds[0]! : 'character';

  const fieldKeysByKind = await loadDraftExtractProfileFieldKeys(ctx, requestedKinds);

  // Пер-чанковая устойчивость: один кусок, не отдавший валидный JSON после ретраев, НЕ должен ронять
  // весь свип (на 5-кусковом черновике слабая локалка легко спотыкается на одной части). Сохраняем
  // сущности успешных кусков; fail-loud остаётся, только если провалились ВСЕ куски — тогда это честная
  // ошибка парсинга, а не ложное «ничего не нашлось» (тот же инвариант, что был у одиночного вызова).
  const entityDrafts: CopilotDraftExtractEntityDraft[] = [];
  let entitiesStageError: CopilotOperationError | null = null;
  let succeededEntityChunks = 0;
  for (const [index, chunk] of chunking.chunks.entries()) {
    ctx.emitProgress?.(formatChunkProgress('Стадия 1/2: сущности', index, chunking.chunks.length));
    // Имена, уже извлечённые из предыдущих кусков, уходят в промпт следующего куска: каждый кусок иначе
    // «слеп» к остальным и заново вводит того же протагониста в другой форме («Элидас»/«Элидас (Эл)»).
    const alreadyExtractedNames = entityDrafts.map((draft) => draft.name);

    try {
      entityDrafts.push(
        ...(await runDraftExtractEntitiesStage(
          ctx,
          chunk,
          fieldKeysByKind,
          alreadyExtractedNames,
          requestedKinds,
          restricted,
        )),
      );
      succeededEntityChunks += 1;
    } catch (error) {
      if (!(error instanceof CopilotOperationError)) {
        throw error;
      }
      entitiesStageError = error;
      // Эта часть не разобралась после ретраев — пропускаем, попытки уже в трассе.
    }
  }

  if (succeededEntityChunks === 0 && entitiesStageError !== null) {
    throw entitiesStageError;
  }

  const dedupedDrafts = dedupeEntityDrafts(entityDrafts, ctx.snapshot.entityDirectory, {
    maxEntities: COPILOT_DRAFT_EXTRACT_MAX_ENTITIES_TOTAL,
    allowedKinds,
    fallbackKind,
  });

  if (dedupedDrafts.length === 0) {
    throw new CopilotOperationError('Новых сущностей в черновике не нашлось.');
  }

  // Финальная консолидация идентичности (как validate-стадия старых тулз): детерминированный дедуп
  // выше схлопывает лишь СОВПАДАЮЩИЕ имена, но при свипе кусками одного носителя модель вводит под
  // разными формами в разных кусках («Элидас» в одном, «Эл» в другом) — их имена не совпадают, дедуп
  // по имени пропускает, а фаззи-мёрдж по префиксу опасен («Эл» ⊂ «Элиара»). Отдельный дешёвый LLM-
  // проход по СПИСКУ извлечённого (не по всему черновику) глобально видит все имена сразу и схлопывает
  // варианты одного носителя под каноничное имя. Fail-soft: провал прохода не роняет извлечение.
  const consolidatedDrafts = await consolidateDraftExtractIdentities(ctx, dedupedDrafts);

  // Связи новых сущностей с уже существующими: без директории связывать не с чем — стадию пропускаем.
  const relationsBySourceName =
    ctx.snapshot.entityDirectory.length > 0
      ? await collectDraftExtractRelations(ctx, chunking.chunks, consolidatedDrafts)
      : new Map<string, { readonly targetEntityId: string; readonly relationType: string }[]>();

  const payloads = consolidatedDrafts.map((draft) => {
    const relations = relationsBySourceName.get(normalizeEntityName(draft.name)) ?? [];
    // Алиасы вольных LLM-ключей → активные поля своего вида (goal→goals), несовпавшие остаются
    // сиротами; всё извлечённое — private (см. extracted-attributes.ts, решение автора 2026-07-05).
    // label поднимаем из attributes в лейбл сущности: поле label хранится в entity.label, а не в
    // attributes.label — оставленный в attributes ключ был бы невидимым мёртвым грузом (схема
    // стадии верхнеуровневого label не имеет, модели больше некуда его положить).
    const { label: extractedLabel, ...attributes } = remapStoryExtractedAttributeKeys({
      attributes: draft.attributes,
      fieldKeys: new Set(fieldKeysByKind.get(draft.kindId) ?? []),
    });
    const attributeVisibility = buildStoryExtractedAttributeVisibility(attributes);
    const label = extractedLabel?.trim().slice(0, 300) ?? '';

    return copilotEntityCreatePayloadSchema.parse({
      kindId: draft.kindId,
      name: draft.name,
      ...(label.length === 0 ? {} : { label }),
      ...(draft.summary === undefined ? {} : { summary: draft.summary }),
      attributes,
      ...(Object.keys(attributeVisibility).length === 0 ? {} : { attributeVisibility }),
      ...(relations.length === 0 ? {} : { relations }),
    });
  });

  const [firstPayload, ...restPayloads] = payloads as [CopilotEntityCreatePayload, ...CopilotEntityCreatePayload[]];
  const names = consolidatedDrafts.map((draft) => draft.name).join(', ');

  return {
    kind: 'entity.create',
    payload: firstPayload,
    summaryText: `Извлёк из черновика ${consolidatedDrafts.length} сущностей: ${names}`,
    ...(restPayloads.length === 0
      ? {}
      : { extraProposals: restPayloads.map((payload) => ({ kind: 'entity.create' as const, payload })) }),
  };
}

type CopilotDraftExtractResolvedEntityDraft = {
  readonly kindId: CopilotEntityCreatePayload['kindId'];
  readonly name: string;
  readonly summary?: string;
  readonly attributes: Record<string, string>;
};

// Все виды кодекса, которые draft.extract умеет извлечь по ЯВНОМУ запросу автора (решение автора
// 2026-07-05 — «все 8 видов»; species/magic-system извлекаются, хотя своей вики-страницы не имеют).
const DRAFT_EXTRACT_ALL_KIND_IDS: readonly StoryEntityKindId[] = [
  'character',
  'location',
  'faction',
  'item',
  'quest',
  'rule',
  'species',
  'magic-system',
];

// Набор ПО УМОЛЧАНИЮ — когда автор не назвал вид явно («извлеки сущности из черновика»). Канон (rule),
// сюжетные линии (quest), виды существ (species) и магсистемы в него НЕ входят (решение автора — тащить
// их только по явному запросу, чтобы не зашумлять обычное извлечение); их поднимает лишь ключевое слово.
const DRAFT_EXTRACT_DEFAULT_KIND_IDS: readonly StoryEntityKindId[] = [
  'character',
  'location',
  'faction',
  'item',
];

// Стволы слов, которыми инструкция автора сужает извлечение до конкретных видов («извлеки персонажей»
// → только character). Для 4 базовых видов — широкие (частый запрос); для «по запросу»-видов (канон/
// линии/виды/магсистемы) — узкие, чтобы не поднимать их случайно. Пост-фильтр делается ещё и
// детерминированно (см. dedupeEntityDrafts) — на слово в промпте локальная модель полагаться не даёт.
const DRAFT_EXTRACT_KIND_KEYWORDS: Record<StoryEntityKindId, RegExp> = {
  character: /персонаж|геро|действующ|протагонист|антагонист|character/u,
  location: /локац|город|планет|деревн|замок|остров|локейшн|location/u,
  faction: /фракц|групп|гильди|орден|культ|организац|клан|faction/u,
  item: /предмет|артефакт|вещ[ьи]|item/u,
  quest: /сюжетн|сюжетную|сюжетных|квест|storyline|quest/u,
  rule: /канон|\bлор\b|мироустройств|world.?rule|rule/u,
  species: /рас[аыу]|расо|вид[а-я]*\s+сущест|species/u,
  'magic-system': /магическ\w*\s*систем|систем\w*\s*маги|magic.?system/u,
};

function resolveDraftExtractKinds(instruction: string): {
  readonly kinds: readonly StoryEntityKindId[];
  readonly restricted: boolean;
} {
  const normalized = instruction.toLocaleLowerCase('ru');
  const matched = DRAFT_EXTRACT_ALL_KIND_IDS.filter((kindId) =>
    DRAFT_EXTRACT_KIND_KEYWORDS[kindId].test(normalized),
  );

  // Ни один вид не назван — набор по умолчанию (4 базовых), без жёсткого «ТОЛЬКО» в промпте.
  return matched.length > 0
    ? { kinds: matched, restricted: true }
    : { kinds: DRAFT_EXTRACT_DEFAULT_KIND_IDS, restricted: false };
}

// «character (персонаж)» — модель получает и англ. kindId для enum, и русскую подсказку из общего реестра.
function draftExtractKindPromptLabel(kindId: StoryEntityKindId): string {
  return `${kindId} (${STORY_ENTITY_KIND_LABELS[kindId].toLocaleLowerCase('ru')})`;
}

// Активные ключи полей per-вид: питают и подсказку ключей в промпте стадии сущностей, и
// алиас-перекладку вольных LLM-ключей при сборке payload'ов (extracted-attributes.ts). Грузим только
// запрошенные виды — незапрошенные всё равно отфильтруются, читать их поля незачем.
async function loadDraftExtractProfileFieldKeys(
  ctx: CopilotOperationContext,
  kinds: readonly StoryEntityKindId[],
): Promise<ReadonlyMap<string, readonly string[]>> {
  const entries = await Promise.all(
    kinds.map(async (kindId) => {
      const fields = await ctx.repositories.storyProfileFields.listFields({
        projectId: ctx.project.id,
        kindId,
      });

      return [kindId, fields.map((field) => field.key)] as const;
    }),
  );

  return new Map(entries);
}

async function runDraftExtractEntitiesStage(
  ctx: CopilotOperationContext,
  chunk: string,
  fieldKeysByKind: ReadonlyMap<string, readonly string[]>,
  alreadyExtractedNames: readonly string[],
  requestedKinds: readonly StoryEntityKindId[],
  restricted: boolean,
): Promise<readonly CopilotDraftExtractEntityDraft[]> {
  // Подсказка ключей (атрибуты-сироты, 2026-07-05): модель пишет вольные ключи attributes, которых
  // нет среди полей профиля — такие значения падают в «Прочее» вики приватными сиротами вместо
  // нормальных полей. Список активных ключей per-вид в промпте мягко направляет извлечение в поля
  // БЕЗ жёсткого фильтра (несовпавший ключ не выбрасывается — данные дороже чистоты). fieldKeysByKind
  // уже содержит только запрошенные виды (loadDraftExtractProfileFieldKeys), фильтровать не нужно.
  const fieldKeysHint = [...fieldKeysByKind.entries()]
    .filter(([, keys]) => keys.length > 0)
    .map(([kindId, keys]) => `${kindId}: ${keys.join(', ')}`)
    .join('\n');

  const messages = [
    {
      role: 'system' as const,
      content: buildDraftExtractEntitiesSystemPrompt(fieldKeysHint, requestedKinds, restricted),
    },
    {
      role: 'user' as const,
      content: [
        'Директория проекта (не дублируй уже существующее):',
        formatDirectoryForPrompt(ctx.snapshot.entityDirectory),
        ...(alreadyExtractedNames.length === 0
          ? []
          : [
              '',
              'Уже извлечено из предыдущих частей черновика (НЕ повторяй эти сущности, ни в какой другой форме имени — включая их краткие формы, сокращения, инициалы, титулы и прозвища):',
              alreadyExtractedNames.join(', '),
            ]),
        '',
        'Черновик истории:',
        chunk,
        '',
        '[Инструкция]',
        ctx.instruction,
      ].join('\n'),
    },
  ];

  const draft = await completeCopilotStageJson({
    call: ctx.call,
    messages,
    schema: copilotDraftExtractEntitiesDraftSchema,
    sanitize: sanitizeCopilotDraftExtractEntitiesDraft,
    preprocessRaw: fixCopilotJsonSemicolons,
    ...(ctx.captureTrace === undefined ? {} : { captureTrace: ctx.captureTrace }),
    ...(ctx.signal === undefined ? {} : { signal: ctx.signal }),
    retryHint: COPILOT_DRAFT_EXTRACT_ENTITIES_RETRY_HINT,
  });

  return draft.entities;
}

// Дедуп: против директории проекта (resolveCopilotEntityRef резолвится → сущность уже есть,
// отбрасываем) и между собой (повторное имя — оставляем первое вхождение; при свипе по кускам одна
// сущность легко всплывает в нескольких соседних частях). Итоговый кап maxEntities применяется здесь
// на выходе поверх пер-чанковых ответов.
function dedupeEntityDrafts(
  drafts: readonly CopilotDraftExtractEntityDraft[],
  directory: readonly CopilotDirectoryEntry[],
  options: {
    readonly maxEntities: number;
    readonly allowedKinds: ReadonlySet<string>;
    readonly fallbackKind: StoryEntityKindId;
  },
): CopilotDraftExtractResolvedEntityDraft[] {
  const seenNames = new Set<string>();
  const result: CopilotDraftExtractResolvedEntityDraft[] = [];

  for (const draft of drafts) {
    const normalizedName = normalizeEntityName(draft.name);

    if (normalizedName.length === 0 || seenNames.has(normalizedName)) {
      continue;
    }

    if (resolveCopilotEntityRef(directory, draft.name) !== null) {
      // Уже есть в директории проекта — сущность не новая, отбрасываем молча (это ожидаемый путь
      // фильтра, не ошибка формы).
      continue;
    }

    const kindId = normalizeKindId(draft.kindId, options.fallbackKind);

    if (!options.allowedKinds.has(kindId)) {
      // Вид не запрошен автором (или вне 4 видов draft.extract) — отбрасываем, НЕ занимая слот имени:
      // тот же name правильного вида из другого куска ещё сможет пройти. Детерминированный пост-фильтр
      // поверх промпта, потому что локальная модель на «только персонажей» полагаться не даёт.
      continue;
    }

    seenNames.add(normalizedName);
    result.push({
      kindId,
      name: draft.name,
      ...(draft.summary === undefined ? {} : { summary: draft.summary }),
      attributes: draft.attributes ?? {},
    });

    if (result.length >= options.maxEntities) {
      break;
    }
  }

  return result;
}

// Финальная консолидация идентичности (аналог validate-стадии старых standalone-тулз извлечения,
// удалённых в 944f007e). Детерминированный дедуп по имени схлопывает лишь СОВПАДЕНИЯ; при свипе
// кусками один носитель приходит под разными формами из разных кусков («Элидас»/«Эл»), их имена не
// совпадают, а фаззи-мёрдж по префиксу опасен («Эл» ⊂ «Элиара»). Один дешёвый LLM-проход по СПИСКУ
// извлечённого (не по всему черновику) видит все имена сразу и глобально схлопывает варианты одного
// носителя под каноничное имя. Fail-soft: провал прохода после ретраев возвращает исходный список —
// консолидация необязательна, ронять уже извлечённые сущности из-за неё нельзя.
async function consolidateDraftExtractIdentities(
  ctx: CopilotOperationContext,
  drafts: readonly CopilotDraftExtractResolvedEntityDraft[],
): Promise<CopilotDraftExtractResolvedEntityDraft[]> {
  // 0-1 сущность — пар для схлопывания нет.
  if (drafts.length < 2) {
    return [...drafts];
  }

  ctx.emitProgress?.('Сверка дублей извлечённого');

  let parsed: z.output<typeof copilotDraftExtractConsolidationSchema>;
  try {
    parsed = await completeCopilotStageJson({
      call: ctx.call,
      messages: [
        { role: 'system' as const, content: buildDraftExtractConsolidationSystemPrompt() },
        {
          role: 'user' as const,
          content: [
            'Извлечённые сущности (номер. имя | вид | описание):',
            drafts
              .map((draft, index) => `${index + 1}. ${draft.name} | ${draft.kindId} | ${draft.summary ?? ''}`)
              .join('\n'),
          ].join('\n'),
        },
      ],
      schema: copilotDraftExtractConsolidationSchema,
      sanitize: sanitizeCopilotDraftExtractConsolidation,
      preprocessRaw: fixCopilotJsonSemicolons,
      ...(ctx.captureTrace === undefined ? {} : { captureTrace: ctx.captureTrace }),
      ...(ctx.signal === undefined ? {} : { signal: ctx.signal }),
      retryHint: COPILOT_DRAFT_EXTRACT_CONSOLIDATION_RETRY_HINT,
    });
  } catch (error) {
    if (!(error instanceof CopilotOperationError)) {
      throw error;
    }
    // Провал прохода после ретраев (или отмена — тогда это не CopilotOperationError и пробрасывается
    // выше) не должен терять уже извлечённое: отдаём детерминированно-дедуплицированный список как есть.
    return [...drafts];
  }

  // Собираем индексы-дубли под снос (1-based → 0-based). Жёстко валидируем ответ модели: keep НИКОГДА
  // не дропаем, drop вне диапазона игнорируем, самоссылку keep=drop игнорируем.
  const dropIndexes = new Set<number>();
  for (const group of parsed.groups) {
    const keepIndex = group.keep - 1;
    for (const rawDrop of group.drop) {
      const dropIndex = rawDrop - 1;

      if (dropIndex === keepIndex || dropIndex < 0 || dropIndex >= drafts.length) {
        continue;
      }

      dropIndexes.add(dropIndex);
    }
  }

  if (dropIndexes.size === 0) {
    return [...drafts];
  }

  const consolidated = drafts.filter((_, index) => !dropIndexes.has(index));

  // Страховка от вырожденного ответа (модель предложила снести всё): пустой результат откатываем.
  return consolidated.length > 0 ? consolidated : [...drafts];
}

function buildDraftExtractConsolidationSystemPrompt(): string {
  return [
    'Ты финальный проход-консолидатор операции «извлечь сущности из черновика».',
    'На входе — пронумерованный список уже извлечённых сущностей (имя | вид | краткое описание).',
    'Задача: найти записи, обозначающие ОДНОГО И ТОГО ЖЕ реального носителя под разными формами имени — полное имя и его краткую форму, сокращение, инициал, прозвище, титул или ранг (напр. «Элидас» и «Эл»; «Александр» и «Саша»; персонаж и запись его ранга/маски). Для каждой такой группы оставь КАНОНИЧНУЮ запись (обычно полное собственное имя) и перечисли остальные как дубли.',
    'КОНСЕРВАТИВНО: объединяй ТОЛЬКО при явной уверенности по описаниям, что это один носитель. Разные носители с похожими или префиксными именами («Эл», «Элиара», «Элена») — НЕ дубли. Сомневаешься — НЕ объединяй.',
    'Объединяй только записи ОДНОГО вида. Верни строго JSON без markdown:',
    '{"groups":[{"keep":<номер каноничной записи>,"drop":[<номера дублей>]}]}',
    'Номера — из входного списка (1-based). Если дублей нет — верни {"groups":[]}.',
  ].join('\n');
}

// Санитайзер стадии консолидации: в ОТЛИЧИЕ от стадий сущностей/связей нераспознанную форму (не объект
// / без groups-массива) трактуем как «дублей нет» (пустые группы), а НЕ гоняем ретраи. Консолидация
// необязательна, и ложное «не сливать» безвредно (максимум дубль остаётся, как было до стадии) —
// ретраить дорогой вызов на локалке ради необязательного улучшения незачем. Внутри — отбрасываем
// группы без числового keep и нечисловые элементы drop.
function sanitizeCopilotDraftExtractConsolidation(raw: unknown): unknown {
  if (!isRecord(raw) || !Array.isArray(raw.groups)) {
    return { groups: [] };
  }

  const isPositiveInt = (value: unknown): value is number =>
    typeof value === 'number' && Number.isInteger(value) && value >= 1;

  const groups = raw.groups
    .filter(isRecord)
    .filter((group) => isPositiveInt(group.keep))
    .map((group) => ({
      keep: group.keep,
      drop: Array.isArray(group.drop) ? group.drop.filter(isPositiveInt) : [],
    }));

  return { groups };
}

// Свип стадии связей по всем кускам черновика. Каждая часть — свой LLM-вызов; провал ОДНОЙ части
// после ретраев не должен терять связи из успешных частей (пер-чанковый try/catch), а полный провал
// всех частей операция и так переживает деградацией в «без связей» (см. вызывающую сторону: связи —
// необязательное дополнение к извлечённым сущностям).
async function collectDraftExtractRelations(
  ctx: CopilotOperationContext,
  chunks: readonly string[],
  entityDrafts: readonly CopilotDraftExtractResolvedEntityDraft[],
): Promise<Map<string, { readonly targetEntityId: string; readonly relationType: string }[]>> {
  const rawRelations: z.output<typeof copilotDraftExtractRelationDraftSchema>[] = [];

  for (const [index, chunk] of chunks.entries()) {
    ctx.emitProgress?.(formatChunkProgress('Стадия 2/2: связи', index, chunks.length));

    try {
      const draft = await runDraftExtractRelationsChunkStage(ctx, chunk, entityDrafts);
      rawRelations.push(...draft.relations);
    } catch (error) {
      if (!(error instanceof CopilotOperationError)) {
        throw error;
      }
      // Эта часть провалила стадию связей после всех ретраев — пропускаем её, попытки уже в трассе.
    }
  }

  return mergeDraftExtractRelations(rawRelations, ctx.snapshot.entityDirectory);
}

async function runDraftExtractRelationsChunkStage(
  ctx: CopilotOperationContext,
  chunk: string,
  entityDrafts: readonly CopilotDraftExtractResolvedEntityDraft[],
): Promise<z.output<typeof copilotDraftExtractRelationsDraftSchema>> {
  const messages = [
    { role: 'system' as const, content: buildDraftExtractRelationsSystemPrompt() },
    {
      role: 'user' as const,
      content: [
        'Новые сущности (ещё не в директории):',
        formatNewEntitiesForPrompt(entityDrafts),
        '',
        'Директория проекта (targetName бери ТОЛЬКО из первого столбца — имя):',
        formatDirectoryForPrompt(ctx.snapshot.entityDirectory),
        '',
        'Черновик истории (фрагмент):',
        chunk.slice(0, COPILOT_DRAFT_EXTRACT_RELATIONS_CHUNK_CHARS),
      ].join('\n'),
    },
  ];

  return completeCopilotStageJson({
    call: ctx.call,
    messages,
    schema: copilotDraftExtractRelationsDraftSchema,
    sanitize: sanitizeCopilotDraftExtractRelationsDraft,
    preprocessRaw: fixCopilotJsonSemicolons,
    ...(ctx.captureTrace === undefined ? {} : { captureTrace: ctx.captureTrace }),
    ...(ctx.signal === undefined ? {} : { signal: ctx.signal }),
    retryHint: COPILOT_DRAFT_EXTRACT_RELATIONS_RETRY_HINT,
  });
}

function mergeDraftExtractRelations(
  rawRelations: readonly z.output<typeof copilotDraftExtractRelationDraftSchema>[],
  directory: readonly CopilotDirectoryEntry[],
): Map<string, { readonly targetEntityId: string; readonly relationType: string }[]> {
  const bySourceName = new Map<string, { readonly targetEntityId: string; readonly relationType: string }[]>();

  for (const relation of rawRelations) {
    // Нерезолвнутая цель ИЛИ цель среди только что извлечённых новых сущностей — отбрасываем: связи
    // новых-с-новыми в v1 не поддерживаются (targetEntityId должен существовать на момент apply,
    // а новая сущность ещё не создана и своего id не имеет).
    const target = resolveCopilotEntityRef(directory, relation.targetName);

    if (target === null) {
      continue;
    }

    const normalizedSource = normalizeEntityName(relation.sourceName);
    const existing = bySourceName.get(normalizedSource) ?? [];

    if (existing.length >= COPILOT_DRAFT_EXTRACT_MAX_RELATIONS_PER_ENTITY) {
      continue;
    }

    // Дедуп цели внутри источника: при свипе одна и та же связь легко приходит из нескольких кусков.
    if (existing.some((entry) => entry.targetEntityId === target.id)) {
      continue;
    }

    existing.push({
      targetEntityId: target.id,
      relationType: relation.relationType && relation.relationType.length > 0 ? relation.relationType : 'связан с',
    });
    bySourceName.set(normalizedSource, existing);
  }

  return bySourceName;
}

function buildDraftExtractEntitiesSystemPrompt(
  fieldKeysHint: string,
  requestedKinds: readonly StoryEntityKindId[],
  restricted: boolean,
): string {
  const kindsEnum = requestedKinds.join('|');
  const kindsDescription = requestedKinds.map(draftExtractKindPromptLabel).join(', ');

  return [
    'Ты исполнитель операции «извлечь сущности из черновика» интерактивной истории.',
    restricted
      ? `Извлеки из черновика ТОЛЬКО сущности этих видов: ${kindsDescription}. Сущности прочих видов НЕ включай.`
      : 'Извлеки из черновика ключевые СУЩНОСТИ, которых ещё нет в директории проекта.',
    'Верни строго JSON без markdown:',
    `{"entities":[{"kindId":"${kindsEnum}","name":"...","summary":"1-2 предложения","attributes":{"description":"...", ...}}]}`,
    '0-12 сущностей. Не включай то, что уже есть в директории проекта ниже (по имени или по смыслу).',
    `kindId — вид сущности: ${kindsDescription}.`,
    'ИМЯ И ИДЕНТИЧНОСТЬ (не дроби одного носителя на несколько сущностей):',
    '- Одна сущность = один конкретный носитель (человек, место, группа, предмет), а НЕ его роль, ранг, класс, титул, тип, функция, эпитет, прозвище или маска.',
    '- Бери СОБСТВЕННОЕ ИМЯ из черновика. Родовое или ролевое обозначение («Протагонист», «Трактирщик», «Божество», «Стартовая локация», «Эльфийская фракция») ставь в name ТОЛЬКО когда собственного имени у носителя в черновике нет; иначе имя — в name, а роль/ранг/титул/тип — в attributes (role/type/description).',
    '- Если у персонажа есть имя, то его ранг, класс, титул, скрытая роль или маска (напр. имя + ранг «Высший», «паладин», «оборотень», «трактирщик-под-прикрытием») — это НЕ отдельная сущность: это тот же персонаж, опиши ранг/маску в attributes.',
    '- Один и тот же носитель под полным именем и его краткой формой, сокращением, инициалом или прозвищем — это ОДНА сущность под ПОЛНЫМ именем, а не две (не заводи отдельную запись на короткую форму уже названного).',
    '- Не переименовывай, не сокращай, не меняй пол, не подменяй имя прозвищем или уменьшительной формой.',
    'attributes — плоский объект ключ→строка, служебный ключ "description" — текстовое описание.',
    'Поля пиши compact tag-list через "; ", кроме description, где допустима короткая проза.',
    'ЯЗЫК: все текстовые ЗНАЧЕНИЯ (name, summary, значения attributes) пиши на русском языке проекта, не на английском. Идентификаторы схемы — kindId и КЛЮЧИ attributes (role, type, appearance…) — оставляй как заданы (латиницей), не переводи.',
    ...(fieldKeysHint.length === 0
      ? []
      : [
          'Предпочитай для attributes ключи активных полей своего вида (иные ключи допустимы, но станут приватными заметками вне профиля):',
          fieldKeysHint,
        ]),
  ].join('\n');
}

function buildDraftExtractRelationsSystemPrompt(): string {
  return [
    'Ты исполнитель второй стадии операции «извлечь сущности из черновика» — связи.',
    'Для каждой новой сущности предложи связи с СУЩЕСТВУЮЩИМИ сущностями директории проекта.',
    'Верни строго JSON без markdown:',
    '{"relations":[{"sourceName":"имя новой сущности","targetName":"ТОЧНОЕ имя из директории","relationType":"..."}]}',
    '0-20 связей суммарно. targetName — ТОЧНОЕ имя существующей сущности из директории проекта (первый столбец). Не пиши id/UUID, не выдумывай, не ссылайся на другие новые сущности.',
    'relationType пиши на русском языке проекта. sourceName — имя новой сущности как есть.',
  ].join('\n');
}

function formatDirectoryForPrompt(directory: readonly CopilotDirectoryEntry[]): string {
  if (directory.length === 0) {
    return 'Сущностей пока нет.';
  }

  // Имя-первым, БЕЗ UUID: и для дедупа (стадия сущностей), и как ключ ссылки (стадия связей) модели
  // нужно имя, а не id, который локальная модель копировать не умеет.
  return directory
    .map((entry) => `${entry.label} | ${entry.kindId} | ${entry.summary}`)
    .join('\n');
}

function formatNewEntitiesForPrompt(entities: readonly CopilotDraftExtractResolvedEntityDraft[]): string {
  return entities.map((entity) => `${entity.name} | ${entity.kindId} | ${entity.summary ?? ''}`).join('\n');
}

function normalizeKindId(
  value: string | undefined,
  fallback: StoryEntityKindId,
): CopilotEntityCreatePayload['kindId'] {
  const parsed = storyEntityKindIdSchema.safeParse(value);

  return parsed.success ? parsed.data : fallback;
}

function normalizeEntityName(value: string): string {
  // Складываем ё→е: при свипе локалка легко пишет одно имя то через «е», то через «ё» в разных
  // кусках («Звездный»/«Звёздный»), и без этого дедуп по имени их не схлопнет.
  return value.trim().toLocaleLowerCase('ru').replace(/ё/gu, 'е');
}

// Прогресс стадии: одночанковый (маленький) черновик — прежний короткий лейбл; свип — с номером части.
function formatChunkProgress(label: string, index: number, total: number): string {
  return total <= 1 ? label : `${label} (часть ${index + 1}/${total})`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Санитайзер стадии 1: entities не-массив → []; каждый элемент — kindId вне enum остаётся как есть
// (нормализация в конкретный kindId происходит позже, в normalizeKindId, ПОСЛЕ дедупа — здесь схема
// проверяет только форму строки); name обязателен (без name — отбрасываем); attributes — примитивы
// в строки, как у entity-create.ts. Кап на длину массива режем сами (см. entity-create.ts — иначе
// схема .max() забраковала бы ВЕСЬ ответ из-за одной лишней сущности и сожгла бы retry).
function sanitizeCopilotDraftExtractEntitiesDraft(raw: unknown): unknown {
  // Мусорный вход (JSON не распарсился → null, или форма без entities-массива) НЕ маскируем в
  // «валидное пусто» — возвращаем как есть, чтобы safeParse провалился и стадия ушла в retry.
  // Ложное «Новых сущностей не нашлось» на живом черновике хуже честного ретрая (live-гейт Ф7a).
  if (!isRecord(raw) || !Array.isArray(raw.entities)) {
    return raw;
  }

  const entities = raw.entities
    .filter(isRecord)
    .filter((entity) => typeof entity.name === 'string' && entity.name.trim().length > 0)
    .map((entity) => ({
      ...(typeof entity.kindId === 'string' ? { kindId: entity.kindId } : {}),
      name: entity.name,
      ...(typeof entity.summary === 'string' ? { summary: entity.summary } : {}),
      attributes: sanitizeAttributesRecord(entity.attributes),
    }))
    .slice(0, COPILOT_DRAFT_EXTRACT_MAX_ENTITIES);

  return { entities };
}

function sanitizeAttributesRecord(value: unknown): Record<string, string> {
  if (!isRecord(value)) {
    return {};
  }

  const result: Record<string, string> = {};

  for (const [key, entry] of Object.entries(value)) {
    if (key === 'name' || isRecord(entry) || Array.isArray(entry)) {
      continue;
    }

    result[key] = String(entry);
  }

  return result;
}

function sanitizeCopilotDraftExtractRelationsDraft(raw: unknown): unknown {
  // Тот же принцип, что у стадии сущностей: мусор → retry, а не тихое «связей нет». Полный провал
  // стадии связей операция переживает деградацией (см. try/catch в runDraftExtractOperation).
  if (!isRecord(raw) || !Array.isArray(raw.relations)) {
    return raw;
  }

  const relations = raw.relations
    .filter(isRecord)
    .filter((relation) => typeof relation.sourceName === 'string' && typeof relation.targetName === 'string')
    .map((relation) => ({
      sourceName: relation.sourceName,
      targetName: relation.targetName,
      ...(typeof relation.relationType === 'string' ? { relationType: relation.relationType } : {}),
    }))
    .slice(0, COPILOT_DRAFT_EXTRACT_MAX_ENTITIES * COPILOT_DRAFT_EXTRACT_MAX_RELATIONS_PER_ENTITY);

  return { relations };
}

// Копия узкого среза copilot-project-snapshot.ts readDraftMarkdown (см. draft-patch.ts — та же
// причина: снапшот сознательно не тянет draftMarkdown, операции читают его сами).
function readDraftMarkdown(settingsJson: JsonValue): string {
  const settings = decodeJson<unknown>(settingsJson);
  const storySettings = isRecord(settings) && isRecord(settings.story) ? settings.story : {};
  const parsed = storyProjectDraftSettingsSchema.safeParse(storySettings);

  return parsed.success ? parsed.data.draftMarkdown : '';
}
