import { z } from 'zod';
import { decodeJson } from '@main/db/json';
import type { JsonValue, StoryRelationRow } from '@main/db/schema';
import { copilotRelationCreatePayloadSchema, type CopilotRelationCreatePayload } from '@shared/story-copilot';
import { storyProjectDraftSettingsSchema } from '@shared/story-settings';
import {
  COPILOT_DIRECTORY_LIMIT,
  resolveCopilotEntityRef,
  type CopilotDirectoryEntry,
} from '../copilot-project-snapshot';
import { isStoryThemeEntityKindId } from '../story-runtime-context';
import { chunkDraftMarkdown } from './draft-chunking';
import { matchRequestedStoryKinds } from './requested-kinds';
import {
  completeCopilotStageJson,
  CopilotOperationError,
  fixCopilotJsonSemicolons,
  type CopilotOperationContext,
  type CopilotOperationResult,
} from './types';

/**
 * Операция «извлечь связи из черновика» (2026-07-06): в отличие от стадии связей draft.extract
 * (которая относит НОВЫЕ сущности только к УЖЕ СУЩЕСТВУЮЩИМ — связи новых-с-новыми не поддерживает,
 * у новой сущности ещё нет id на момент предложения), эта операция работает по кодексу ПОСЛЕ того,
 * как сущности приняты автором: обе стороны связи резолвятся из директории проекта по имени, оба id
 * уже реальны. Двухшаговый флоу автора: «извлеки персонажей» → «Принять» → «извлеки связи».
 *
 * Как и draft.extract — свип черновика кусками (chunkDraftMarkdown), пер-чанковая деградация
 * (провал ОДНОГО куска после ретраев не роняет весь свип), имена вместо UUID в промпте (локальная
 * модель id копировать не умеет), исключение тематических видов (rule/quest/species/magic-system —
 * это утверждения о сюжете, а не акторы, см. isStoryThemeEntityKindId и story-scene-relation-
 * extractor.ts). Fail-loud — только когда результат ПОЛНОСТЬЮ пуст (директория неготова или ни
 * одной связи не пережило резолв/дедуп), а не на провале отдельного куска.
 */

const COPILOT_RELATIONS_EXTRACT_RETRY_HINT =
  'Прошлый ответ не распарсился. Верни строго валидный JSON по схеме без markdown и пояснений. Пары ключ-значение внутри объектов разделяй ЗАПЯТЫМИ, не точками с запятой.';

// Кап связей В ОДНОМ куске (ответ модели на один чанк).
const COPILOT_RELATIONS_EXTRACT_MAX_PER_CHUNK = 20;
// Итоговый кап после резолва/дедупа по всем кускам.
const COPILOT_RELATIONS_EXTRACT_MAX_TOTAL = 24;
// Тот же бюджет, что и у стадии сущностей draft.extract — операция читает черновик целиком свипом.
const COPILOT_RELATIONS_EXTRACT_CHUNK_CHARS = 24_000;
// Каждый вызов стадии берёт только голову своего куска (тот же дух, что относительно скромный
// бюджет стадии связей draft.extract — задача сопоставить пары сущностей, а не читать вглубь).
const COPILOT_RELATIONS_EXTRACT_PROMPT_CHARS = 8_000;
const COPILOT_RELATIONS_EXTRACT_DEFAULT_TYPE = 'связан с';
// Бюджет контекста для стадии деталей ОДНОЙ связи: куски черновика, где встречаются обе стороны.
const COPILOT_RELATIONS_EXTRACT_DETAIL_CONTEXT_CHARS = 8_000;
const COPILOT_RELATIONS_EXTRACT_DETAIL_RETRY_HINT =
  'Прошлый ответ не распарсился. Верни строго валидный JSON {"summary":"..."} без markdown и пояснений.';

const copilotRelationsExtractRelationDraftSchema = z
  .object({
    sourceName: z.string().trim().min(1).max(300),
    targetName: z.string().trim().min(1).max(300),
    relationType: z.string().trim().max(160).optional(),
  })
  .strict();

const copilotRelationsExtractDraftSchema = z
  .object({
    relations: z
      .array(copilotRelationsExtractRelationDraftSchema)
      .max(COPILOT_RELATIONS_EXTRACT_MAX_PER_CHUNK),
  })
  .strict();

// Стадия деталей (C2): короткая проза о сути отношения. summary может быть пустым, если в черновике
// нет подробностей сверх типа связи — тогда каркасная связь остаётся без summary.
const copilotRelationsExtractDetailSchema = z
  .object({
    summary: z.string().trim().max(500),
  })
  .strict();

export async function runRelationsExtractOperation(
  ctx: CopilotOperationContext,
): Promise<CopilotOperationResult> {
  const draftMarkdown = readDraftMarkdown(ctx.project.settings_json);

  if (draftMarkdown.trim().length === 0) {
    throw new CopilotOperationError('Черновик пуст — извлекать нечего.');
  }

  // Тематические виды (rule/quest/species/magic-system) — утверждения о сюжете, не акторы: не могут
  // быть сторонами объективной связи (тот же лик, что закрыт в story-scene-relation-extractor.ts).
  const nonThemeDirectory = ctx.snapshot.entityDirectory.filter(
    (entry) => !isStoryThemeEntityKindId(entry.kindId),
  );
  // Полнопулный аналог nonThemeDirectory — ТОЛЬКО для резолва фокуса: capped nonThemeDirectory может
  // не содержать открытую сущность, если её вытеснил importance-кап (низко-importance локация и т.п.).
  const resolutionNonTheme = (ctx.snapshot.fullEntityDirectory ?? ctx.snapshot.entityDirectory).filter(
    (entry) => !isStoryThemeEntityKindId(entry.kindId),
  );

  // Скоуп на ОТКРЫТУЮ карточку (#3): на surface entity авто-таргет ставит ctx.targetEntityId → извлекаем
  // связи, где участвует ИМЕННО эта сущность (любой из сторон). Без открытой карточки (surface world/
  // draft) — общий режим. Резолвим против ПОЛНОГО не-тематического пула (сама сущность не должна быть
  // темой) — иначе фокус, вытесненный из capped-директории, не резолвится.
  const focusEntity =
    ctx.targetEntityId === undefined
      ? null
      : resolveCopilotEntityRef(resolutionNonTheme, ctx.targetEntityId);

  // Фильтр по ЯВНО запрошенному виду (C1): «построй связи для персонажей» → только character↔character,
  // иначе в пул лезли связи любых видов (у автора влезала связь локаций, когда он просил персонажей).
  // Общий матчер с draft.extract (requested-kinds.ts). При скоупе на карточку вид НЕ сужаем — сущность
  // может относиться к кому угодно; фокус даёт пост-фильтр ниже.
  const requestedKinds = matchRequestedStoryKinds(ctx.userMessage ?? ctx.instruction);
  const restrictedKinds = new Set<string>(requestedKinds);
  // При запросе КОНКРЕТНОГО вида (и без фокус-карточки) пул этого вида берём из ПОЛНОГО кодекса
  // (snapshot.fullEntityDirectory), а не из nonThemeDirectory (та строится из entityDirectory — top-40
  // по importance): иначе низко-importance виды (локации обычно importance 0) вытесняются из капа
  // персонажами, и операция ложно отказывала «слишком мало сущностей вида», хотя их в кодексе десятки
  // (репорт автора: «у нас 17 локаций»). Пул своего вида режем тем же капом уже среди отфильтрованных.
  // Фолбэк на entityDirectory — для тест-моков без fullEntityDirectory (в проде builder его заполняет).
  const kindPool = ctx.snapshot.fullEntityDirectory ?? ctx.snapshot.entityDirectory;
  // В режиме фокуса (#3) модель ДОЛЖНА увидеть саму фокус-сущность в eligibleDirectory, иначе не
  // сможет назвать её стороной связи — если фокус вытеснен из capped nonThemeDirectory (низкая
  // importance), добавляем его первым явно, не полагаясь на кап.
  const eligibleDirectory =
    restrictedKinds.size > 0 && focusEntity === null
      ? kindPool
          .filter((entry) => restrictedKinds.has(entry.kindId) && !isStoryThemeEntityKindId(entry.kindId))
          .slice(0, COPILOT_DIRECTORY_LIMIT)
      : focusEntity !== null && !nonThemeDirectory.some((entry) => entry.id === focusEntity.id)
        ? [focusEntity, ...nonThemeDirectory]
        : nonThemeDirectory;

  if (eligibleDirectory.length < 2) {
    throw new CopilotOperationError(
      restrictedKinds.size > 0
        ? 'В кодексе слишком мало сущностей запрошенного вида для связей — сначала извлеки их из черновика.'
        : 'В кодексе слишком мало сущностей — сначала извлеки их из черновика.',
    );
  }

  const chunking = chunkDraftMarkdown(draftMarkdown, {
    maxChars: COPILOT_RELATIONS_EXTRACT_CHUNK_CHARS,
  });

  if (chunking.totalChunks > chunking.chunks.length) {
    ctx.emitProgress?.(
      `Черновик крупный — беру первые ${chunking.chunks.length} из ${chunking.totalChunks} частей`,
    );
  }

  // Пер-чанковая устойчивость (как в draft.extract): провал ОДНОГО куска после ретраев не должен
  // ронять весь свип — сохраняем связи успешных кусков; fail-loud остаётся только если провалились
  // ВСЕ куски (честная ошибка парсинга, а не ложное «связей не нашлось»).
  const rawRelations: z.output<typeof copilotRelationsExtractRelationDraftSchema>[] = [];
  let stageError: CopilotOperationError | null = null;
  let succeededChunks = 0;

  for (const [index, chunk] of chunking.chunks.entries()) {
    ctx.emitProgress?.(formatChunkProgress('Извлечение связей', index, chunking.chunks.length));

    try {
      const draft = await runRelationsExtractChunkStage(ctx, chunk, eligibleDirectory, focusEntity);
      rawRelations.push(...draft.relations);
      succeededChunks += 1;
    } catch (error) {
      if (!(error instanceof CopilotOperationError)) {
        throw error;
      }
      stageError = error;
      // Эта часть не разобралась после ретраев — пропускаем, попытки уже в трассе.
    }
  }

  if (succeededChunks === 0 && stageError !== null) {
    throw stageError;
  }

  const existingRelations = await ctx.repositories.storyCodex.listRelations({
    projectId: ctx.project.id,
  });
  const existingTriples = indexExistingRelationTriples(existingRelations);

  const resolvedAll = resolveAndDedupeRelations(rawRelations, eligibleDirectory, existingTriples);

  // Скоуп на карточку (#3): оставляем только связи, где участвует открытая сущность (любой стороной).
  const resolved =
    focusEntity === null
      ? resolvedAll
      : resolvedAll.filter(
          (relation) => relation.source.id === focusEntity.id || relation.target.id === focusEntity.id,
        );

  if (resolved.length === 0) {
    throw new CopilotOperationError(
      focusEntity === null
        ? 'Связей между существующими сущностями в черновике не нашлось.'
        : `Связей с участием «${focusEntity.label}» в черновике не нашлось.`,
    );
  }

  // Стадия 2/2 (C2, «два этапа как с сущностями»): подробность на КАЖДУЮ связь отдельным
  // сфокусированным вызовом (локалка тянет короткий промпт надёжнее батча — тот же приём, что и в
  // пер-сущностном fill draft.extract). Пер-связная устойчивость: провал одной связи после ретраев
  // деградирует в пустую подробность (каркас связи не теряется, summary необязателен).
  const summaries: (string | undefined)[] = [];
  for (const [index, relation] of resolved.entries()) {
    ctx.emitProgress?.(
      formatChunkProgress(
        `Подробности связи «${relation.source.label} → ${relation.target.label}»`,
        index,
        resolved.length,
      ),
    );

    try {
      summaries.push(await runRelationsExtractDetailStage(ctx, relation, chunking.chunks));
    } catch (error) {
      if (!(error instanceof CopilotOperationError)) {
        throw error;
      }
      summaries.push(undefined);
    }
  }

  const payloads = resolved.map((relation, index) =>
    copilotRelationCreatePayloadSchema.parse({
      sourceEntityId: relation.source.id,
      targetEntityId: relation.target.id,
      relationType: relation.relationType,
      ...(summaries[index] === undefined || summaries[index]!.length === 0
        ? {}
        : { summary: summaries[index] }),
    }),
  );

  const [firstPayload, ...restPayloads] = payloads as [
    CopilotRelationCreatePayload,
    ...CopilotRelationCreatePayload[],
  ];

  return {
    kind: 'relation.create',
    payload: firstPayload,
    summaryText: buildRelationsExtractSummary(resolved),
    ...(restPayloads.length === 0
      ? {}
      : { extraProposals: restPayloads.map((payload) => ({ kind: 'relation.create' as const, payload })) }),
  };
}

async function runRelationsExtractChunkStage(
  ctx: CopilotOperationContext,
  chunk: string,
  eligibleDirectory: readonly CopilotDirectoryEntry[],
  focusEntity: CopilotDirectoryEntry | null,
): Promise<z.output<typeof copilotRelationsExtractDraftSchema>> {
  const messages = [
    { role: 'system' as const, content: buildRelationsExtractSystemPrompt(focusEntity) },
    {
      role: 'user' as const,
      content: [
        'Сущности кодекса (только эти, по имени):',
        formatDirectoryForPrompt(eligibleDirectory),
        '',
        'Черновик истории (фрагмент):',
        chunk.slice(0, COPILOT_RELATIONS_EXTRACT_PROMPT_CHARS),
      ].join('\n'),
    },
  ];

  return completeCopilotStageJson({
    call: ctx.call,
    messages,
    schema: copilotRelationsExtractDraftSchema,
    sanitize: sanitizeCopilotRelationsExtractDraft,
    preprocessRaw: fixCopilotJsonSemicolons,
    ...(ctx.captureTrace === undefined ? {} : { captureTrace: ctx.captureTrace }),
    ...(ctx.signal === undefined ? {} : { signal: ctx.signal }),
    retryHint: COPILOT_RELATIONS_EXTRACT_RETRY_HINT,
  });
}

function buildRelationsExtractSystemPrompt(focusEntity: CopilotDirectoryEntry | null): string {
  return [
    'Ты извлекаешь СВЯЗИ между УЖЕ СУЩЕСТВУЮЩИМИ сущностями кодекса из черновика.',
    'Для пар сущностей из директории, между которыми в тексте есть отношение, верни связь.',
    ...(focusEntity === null
      ? []
      : [
          `ФОКУС: интересуют ТОЛЬКО связи, где участвует «${focusEntity.name || focusEntity.label}» (как source ИЛИ target). Связи, не касающиеся этой сущности, НЕ возвращай.`,
        ]),
    'Верни строго JSON без markdown:',
    '{"relations":[{"sourceName":"ТОЧНОЕ имя из директории","targetName":"ТОЧНОЕ имя из директории","relationType":"..."}]}',
    'sourceName и targetName — ТОЧНЫЕ имена из директории ниже (первый столбец), НЕ пиши id/UUID, не выдумывай новых.',
    'relationType — на русском языке проекта, направленный (от source к target).',
    '0-20 связей. Бери только то, что ЯВНО следует из черновика.',
  ].join('\n');
}

// Стадия 2/2 (C2): подробность ОДНОЙ связи отдельным сфокусированным вызовом. Возвращает короткую
// прозу о сути/истории отношения или undefined, если сверх типа связи в черновике ничего нет.
async function runRelationsExtractDetailStage(
  ctx: CopilotOperationContext,
  relation: CopilotRelationsExtractResolved,
  chunks: readonly string[],
): Promise<string | undefined> {
  const context = selectRelationDetailContext(relation, chunks);

  const messages = [
    {
      role: 'system' as const,
      content: [
        'Ты уточняешь ОДНУ связь между двумя сущностями кодекса по черновику интерактивной истории.',
        `Связь: «${relation.source.label}» → ${relation.relationType} → «${relation.target.label}».`,
        'Опиши СУТЬ/историю этого отношения 1–2 короткими фразами — только то, что ЯВНО следует из черновика (как возникло, чем важно, нюансы). Факты не выдумывай.',
        'Если сверх самого типа связи в черновике ничего нет — верни пустую строку.',
        'ЯЗЫК — русский. Верни строго JSON без markdown: {"summary":"..."}.',
      ].join('\n'),
    },
    {
      role: 'user' as const,
      content: ['Черновик истории (фрагменты про эти сущности):', context].join('\n'),
    },
  ];

  const draft = await completeCopilotStageJson({
    call: ctx.call,
    messages,
    schema: copilotRelationsExtractDetailSchema,
    sanitize: sanitizeCopilotRelationsExtractDetail,
    preprocessRaw: fixCopilotJsonSemicolons,
    ...(ctx.captureTrace === undefined ? {} : { captureTrace: ctx.captureTrace }),
    ...(ctx.signal === undefined ? {} : { signal: ctx.signal }),
    retryHint: COPILOT_RELATIONS_EXTRACT_DETAIL_RETRY_HINT,
  });

  const summary = draft.summary.trim();

  return summary.length > 0 ? summary : undefined;
}

// Контекст стадии деталей: куски черновика, где встречаются ОБЕ стороны связи (по имени, ё→е,
// регистронезависимо); фолбэк — куски с любой из сторон; крайний фолбэк — голова первого куска.
function selectRelationDetailContext(
  relation: CopilotRelationsExtractResolved,
  chunks: readonly string[],
): string {
  const source = normalizeRelationName(relation.source.name || relation.source.label);
  const target = normalizeRelationName(relation.target.name || relation.target.label);
  const both = chunks.filter((chunk) => {
    const normalized = normalizeRelationName(chunk);

    return normalized.includes(source) && normalized.includes(target);
  });
  const either = chunks.filter((chunk) => {
    const normalized = normalizeRelationName(chunk);

    return normalized.includes(source) || normalized.includes(target);
  });
  const source_ = both.length > 0 ? both : either.length > 0 ? either : chunks.slice(0, 1);

  return source_.join('\n\n').slice(0, COPILOT_RELATIONS_EXTRACT_DETAIL_CONTEXT_CHARS);
}

function normalizeRelationName(value: string): string {
  return value.trim().toLocaleLowerCase('ru').replace(/ё/gu, 'е');
}

// Санитайзер стадии деталей: не-объект / summary не строка → возвращаем как есть, чтобы safeParse
// провалился и стадия ушла в retry (деталь необязательна, но мусор — честный retry, как в chunk-стадии).
function sanitizeCopilotRelationsExtractDetail(raw: unknown): unknown {
  if (!isRecord(raw) || typeof raw.summary !== 'string') {
    return raw;
  }

  return { summary: raw.summary };
}

export type CopilotRelationsExtractResolved = {
  readonly source: CopilotDirectoryEntry;
  readonly target: CopilotDirectoryEntry;
  readonly relationType: string;
};

// Резолв имён в id + дедуп: отбрасываем нерезолвнутые стороны, самосвязи и связи с тематической
// стороной (защитная перепроверка — директория уже отфильтрована выше, но дешёвая страховка), затем
// пропускаем то, что уже есть в БД (existingTriples) и дубли внутри этого же извлечения. Кап — на
// итоговом множестве резолвнутых связей.
export function resolveAndDedupeRelations(
  rawRelations: readonly z.output<typeof copilotRelationsExtractRelationDraftSchema>[],
  eligibleDirectory: readonly CopilotDirectoryEntry[],
  existingTriples: ReadonlySet<string>,
): CopilotRelationsExtractResolved[] {
  const seenTriples = new Set<string>();
  const result: CopilotRelationsExtractResolved[] = [];

  for (const raw of rawRelations) {
    const source = resolveCopilotEntityRef(eligibleDirectory, raw.sourceName);
    const target = resolveCopilotEntityRef(eligibleDirectory, raw.targetName);

    if (source === null || target === null || source.id === target.id) {
      continue;
    }

    if (isStoryThemeEntityKindId(source.kindId) || isStoryThemeEntityKindId(target.kindId)) {
      continue;
    }

    const relationType =
      raw.relationType !== undefined && raw.relationType.length > 0
        ? raw.relationType
        : COPILOT_RELATIONS_EXTRACT_DEFAULT_TYPE;
    const tripleKey = relationTripleKey(source.id, target.id, relationType);

    if (existingTriples.has(tripleKey) || seenTriples.has(tripleKey)) {
      continue;
    }

    seenTriples.add(tripleKey);
    result.push({ source, target, relationType });

    if (result.length >= COPILOT_RELATIONS_EXTRACT_MAX_TOTAL) {
      break;
    }
  }

  return result;
}

export function indexExistingRelationTriples(relations: readonly StoryRelationRow[]): ReadonlySet<string> {
  const triples = new Set<string>();

  for (const relation of relations) {
    if (relation.status !== 'active') {
      continue;
    }

    triples.add(relationTripleKey(relation.source_entity_id, relation.target_entity_id, relation.relation_type));
  }

  return triples;
}

function relationTripleKey(sourceId: string, targetId: string, relationType: string): string {
  return `${sourceId}|${targetId}|${relationType.trim().toLocaleLowerCase('ru')}`;
}

function buildRelationsExtractSummary(resolved: readonly CopilotRelationsExtractResolved[]): string {
  const list = resolved
    .map((relation) => `${relation.source.label} → ${relation.relationType} → ${relation.target.label}`)
    .join('; ');
  const truncatedList = list.length > 300 ? `${list.slice(0, 300)}…` : list;

  return `Извлёк ${resolved.length} связей: ${truncatedList}`;
}

// Директория показана модели ТОЛЬКО по имени (label | kindId | summary), без UUID — тот же формат,
// что и формaтtер draft-extract.ts (локальная модель id копировать не умеет).
function formatDirectoryForPrompt(directory: readonly CopilotDirectoryEntry[]): string {
  if (directory.length === 0) {
    return 'Сущностей пока нет.';
  }

  // Первый столбец — собственное ИМЯ (entry.name), а не label: модель возвращает sourceName/targetName
  // ровно из первого столбца, а резолвер матчит и name, и label (resolveCopilotEntityRef). Имя —
  // потому что черновик называет сущностей по имени, и так модели проще их сопоставить.
  return directory.map((entry) => `${entry.name} | ${entry.kindId} | ${entry.summary}`).join('\n');
}

function formatChunkProgress(label: string, index: number, total: number): string {
  return total <= 1 ? label : `${label} (часть ${index + 1}/${total})`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Санитайзер: мусорный вход (не объект / без relations-массива) НЕ маскируем в «валидное пусто» —
// возвращаем как есть, чтобы safeParse провалился и стадия ушла в retry (тот же принцип, что у
// draft-extract.ts — ложное «связей нет» на живом черновике хуже честного ретрая). Иначе — фильтруем
// элементы до тех, что несут строковые sourceName+targetName, и режем кап сами (иначе .max() схемы
// забраковал бы ВЕСЬ ответ из-за одного лишнего элемента и сжёг бы retry).
function sanitizeCopilotRelationsExtractDraft(raw: unknown): unknown {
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
    .slice(0, COPILOT_RELATIONS_EXTRACT_MAX_PER_CHUNK);

  return { relations };
}

// Копия узкого среза storyProjectDraftSettingsSchema-чтения (та же копия, что и draft-extract.ts —
// снапшот сознательно не тянет draftMarkdown, операции читают его сами).
function readDraftMarkdown(settingsJson: JsonValue): string {
  const settings = decodeJson<unknown>(settingsJson);
  const storySettings = isRecord(settings) && isRecord(settings.story) ? settings.story : {};
  const parsed = storyProjectDraftSettingsSchema.safeParse(storySettings);

  return parsed.success ? parsed.data.draftMarkdown : '';
}
