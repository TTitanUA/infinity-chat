import { z } from 'zod';
import { decodeJson } from '@main/db/json';
import type { JsonValue } from '@main/db/schema';
import { copilotBeliefAuthorPayloadSchema, type CopilotBeliefAuthorPayload } from '@shared/story-copilot';
import { storyProjectDraftSettingsSchema } from '@shared/story-settings';
import {
  COPILOT_DIRECTORY_LIMIT,
  resolveCopilotEntityRef,
  type CopilotDirectoryEntry,
} from '../copilot-project-snapshot';
import { chunkDraftMarkdown } from './draft-chunking';
import {
  completeCopilotStageJson,
  CopilotOperationError,
  fixCopilotJsonSemicolons,
  type CopilotOperationContext,
  type CopilotOperationResult,
} from './types';

/**
 * Операция «извлечь убеждения персонажей из черновика» (Ф7a): одна LLM-стадия, мульти-proposal
 * (по образцу draft-extract.ts). Промпт унаследован ПО СУТИ от клиентского
 * story-draft-belief-extraction.ts (buildDraftBeliefExtractionPrompt) — та же задача (устойчивые
 * СУБЪЕКТИВНЫЕ убеждения одного персонажа о другом, не объективные факты), но без per-holder
 * scoping (клиентский вариант поддерживал фикс holder — здесь диспетчер передаёт это текстом в
 * instruction, а не отдельным структурным полем, т.к. copilotDispatcherDecisionSchema не несёт
 * специального параметра для этой операции). Каждый кандидат мапится в отдельный proposal kind
 * 'belief.author' — применяется той же механикой, что канал storyCodex:authorCharacterBelief.
 */

const COPILOT_BELIEFS_EXTRACT_RETRY_HINT =
  'Прошлый ответ не распарсился. Верни строго валидный JSON по схеме без markdown и пояснений. Пары ключ-значение внутри объектов разделяй ЗАПЯТЫМИ, не точками с запятой.';
const COPILOT_BELIEFS_EXTRACT_MAX_BELIEFS = 15;
const COPILOT_BELIEFS_EXTRACT_MIN_CHARACTERS = 2;
// Бюджет символов на один кусок черновика — чанкер режет черновик по секциям, стадия обходит все
// куски (см. draft-chunking.ts). Маленький черновик = один кусок = прежнее поведение.
const COPILOT_BELIEFS_EXTRACT_CHUNK_CHARS = 24_000;

const copilotBeliefsExtractDraftItemSchema = z
  .object({
    holder: z.string().trim().min(1).max(300),
    target: z.string().trim().min(1).max(300),
    aboutAttribute: z.string().trim().max(160).optional(),
    belief: z.string().trim().min(1).max(2000),
    confidence: z.number().min(0).max(1).optional(),
  })
  .strict();

const copilotBeliefsExtractDraftSchema = z
  .object({
    beliefs: z.array(copilotBeliefsExtractDraftItemSchema).max(COPILOT_BELIEFS_EXTRACT_MAX_BELIEFS),
  })
  .strict();

export async function runBeliefsExtractOperation(
  ctx: CopilotOperationContext,
): Promise<CopilotOperationResult> {
  const draftMarkdown = readDraftMarkdown(ctx.project.settings_json);

  if (draftMarkdown.trim().length === 0) {
    throw new CopilotOperationError('Черновик пуст — извлекать нечего.');
  }

  // Пул персонажей — из ПОЛНОГО кодекса (fullEntityDirectory), а не из entityDirectory: та обрезана
  // importance-капом (40), из-за чего на большом проекте персонажи вытесняются из топа локациями/
  // предметами и гейт ложно роняет «мало персонажей» (тот же класс, что фикс связей 3d40bc03; репорт
  // автора: 8 персонажей → «мало персонажей»). Фолбэк на entityDirectory — для тест-моков.
  const characterPool = (ctx.snapshot.fullEntityDirectory ?? ctx.snapshot.entityDirectory).filter(
    (entry) => entry.kindId === 'character',
  );

  if (characterPool.length < COPILOT_BELIEFS_EXTRACT_MIN_CHARACTERS) {
    throw new CopilotOperationError('Мало персонажей для убеждений.');
  }

  // Ростер для промпта/резолва — top-N ПЕРСОНАЖЕЙ из полного пула (а не top-N всех сущностей, где
  // персонажи тонут за локациями/предметами). Модель видит только его — резолв holder/target тоже по нему.
  const roster = characterPool.slice(0, COPILOT_DIRECTORY_LIMIT);

  // Скоуп на ОТКРЫТУЮ карточку (#5): авто-таргет ставит ctx.targetEntityId → извлекаем перспективы, где
  // участвует ИМЕННО эта сущность (как holder — «как он видит», или как target — «как его видят»).
  // Резолвим по ПОЛНОМУ пулу персонажей (characterPool), а не по capped roster — иначе фокусная
  // сущность, вытесненная из промпт-ростера, «не находится».
  const focusEntity =
    ctx.targetEntityId === undefined ? null : resolveCopilotEntityRef(characterPool, ctx.targetEntityId);

  // Свип по всему черновику вместо обрезки на 24k. Единственная стадия — fail-loud (провал куска
  // после ретраев роняет операцию, как и на одном вызове раньше): ложное «убеждений не нашлось» на
  // живом черновике хуже честной ошибки парсинга. Дедуп между кусками — в resolveBeliefPayloads.
  const chunking = chunkDraftMarkdown(draftMarkdown, { maxChars: COPILOT_BELIEFS_EXTRACT_CHUNK_CHARS });

  if (chunking.totalChunks > chunking.chunks.length) {
    ctx.emitProgress?.(
      `Черновик крупный — беру первые ${chunking.chunks.length} из ${chunking.totalChunks} частей`,
    );
  }

  // Пер-чанковая устойчивость (как в draft-extract): один кусок, не отдавший валидный JSON после
  // ретраев, не роняет весь свип; fail-loud остаётся, только если провалились ВСЕ куски (честная
  // ошибка парсинга вместо ложного «убеждений не нашлось»).
  const beliefDrafts: z.output<typeof copilotBeliefsExtractDraftItemSchema>[] = [];
  let beliefsStageError: CopilotOperationError | null = null;
  let succeededBeliefChunks = 0;
  for (const [index, chunk] of chunking.chunks.entries()) {
    ctx.emitProgress?.(formatChunkProgress('Стадия 1/1: убеждения', index, chunking.chunks.length));

    try {
      beliefDrafts.push(...(await runBeliefsExtractChunkStage(ctx, chunk, roster, focusEntity)).beliefs);
      succeededBeliefChunks += 1;
    } catch (error) {
      if (!(error instanceof CopilotOperationError)) {
        throw error;
      }
      beliefsStageError = error;
    }
  }

  if (succeededBeliefChunks === 0 && beliefsStageError !== null) {
    throw beliefsStageError;
  }

  // Резолв/дедуп holder/target — тоже по ПОЛНОМУ пулу персонажей, не по capped roster (иначе
  // существующий персонаж вне capped-топа не резолвится как holder/target и убеждение теряется).
  const payloadsAll = resolveBeliefPayloads(beliefDrafts, characterPool);

  // Скоуп на карточку (#5): оставляем перспективы, где участвует открытая сущность (любой стороной).
  const payloads =
    focusEntity === null
      ? payloadsAll
      : payloadsAll.filter(
          (payload) => payload.holderEntityId === focusEntity.id || payload.targetEntityId === focusEntity.id,
        );

  if (payloads.length === 0) {
    throw new CopilotOperationError(
      focusEntity === null
        ? 'Не удалось выделить убеждения персонажей из черновика.'
        : `Перспектив с участием «${focusEntity.label}» в черновике не нашлось.`,
    );
  }

  const [firstPayload, ...restPayloads] = payloads as [CopilotBeliefAuthorPayload, ...CopilotBeliefAuthorPayload[]];

  return {
    kind: 'belief.author',
    payload: firstPayload,
    summaryText: `Извлёк ${payloads.length} убеждений персонажей`,
    ...(restPayloads.length === 0
      ? {}
      : { extraProposals: restPayloads.map((payload) => ({ kind: 'belief.author' as const, payload })) }),
  };
}

async function runBeliefsExtractChunkStage(
  ctx: CopilotOperationContext,
  chunk: string,
  roster: readonly CopilotDirectoryEntry[],
  focusEntity: CopilotDirectoryEntry | null,
): Promise<z.output<typeof copilotBeliefsExtractDraftSchema>> {
  const messages = [
    { role: 'system' as const, content: buildBeliefsExtractSystemPrompt(focusEntity) },
    {
      role: 'user' as const,
      content: [
        'Персонажи проекта (holder и target строго отсюда):',
        formatRosterForPrompt(roster),
        '',
        'Черновик истории:',
        chunk,
        '',
        '[Инструкция]',
        ctx.instruction,
      ].join('\n'),
    },
  ];

  return completeCopilotStageJson({
    call: ctx.call,
    messages,
    schema: copilotBeliefsExtractDraftSchema,
    sanitize: sanitizeCopilotBeliefsExtractDraft,
    preprocessRaw: fixCopilotJsonSemicolons,
    ...(ctx.captureTrace === undefined ? {} : { captureTrace: ctx.captureTrace }),
    ...(ctx.signal === undefined ? {} : { signal: ctx.signal }),
    retryHint: COPILOT_BELIEFS_EXTRACT_RETRY_HINT,
  });
}

// Прогресс стадии: одночанковый (маленький) черновик — прежний короткий лейбл; свип — с номером части.
function formatChunkProgress(label: string, index: number, total: number): string {
  return total <= 1 ? label : `${label} (часть ${index + 1}/${total})`;
}

export function resolveBeliefPayloads(
  drafts: readonly z.output<typeof copilotBeliefsExtractDraftItemSchema>[],
  roster: readonly CopilotDirectoryEntry[],
): CopilotBeliefAuthorPayload[] {
  const result: CopilotBeliefAuthorPayload[] = [];
  // Дедуп между кусками: при свипе одно и то же убеждение легко приходит из соседних частей.
  const seen = new Set<string>();

  for (const draft of drafts) {
    const holder = resolveCopilotEntityRef(roster, draft.holder);
    const target = resolveCopilotEntityRef(roster, draft.target);

    // Нерезолвнутый holder/target ИЛИ holder===target — отбрасываем молча (тот же паттерн, что
    // resolveCopilotEntityRef-фильтры в entity-create.ts/scene-propose.ts: несколько неверных
    // ссылок не должны срывать всю пачку кандидатов).
    if (holder === null || target === null || holder.id === target.id) {
      continue;
    }

    const dedupKey = `${holder.id}|${target.id}|${draft.belief.trim().toLocaleLowerCase('ru')}`;

    if (seen.has(dedupKey)) {
      continue;
    }

    seen.add(dedupKey);

    result.push(
      copilotBeliefAuthorPayloadSchema.parse({
        holderEntityId: holder.id,
        targetEntityId: target.id,
        ...(draft.aboutAttribute === undefined ? {} : { aboutAttribute: draft.aboutAttribute }),
        belief: draft.belief,
        ...(draft.confidence === undefined ? {} : { confidence: draft.confidence }),
      }),
    );

    if (result.length >= COPILOT_BELIEFS_EXTRACT_MAX_BELIEFS) {
      break;
    }
  }

  return result;
}

function buildBeliefsExtractSystemPrompt(focusEntity: CopilotDirectoryEntry | null): string {
  return [
    'Ты исполнитель операции «извлечь убеждения персонажей из черновика» интерактивной истории.',
    'Извлеки из черновика устойчивые УБЕЖДЕНИЯ персонажей друг о друге — что один персонаж думает/знает о другом (в т.ч. возможно ошибочно).',
    ...(focusEntity === null
      ? []
      : [
          `ФОКУС: интересуют ТОЛЬКО убеждения, где участвует «${focusEntity.name || focusEntity.label}» — либо ОН носитель (holder, «как он видит других»), либо о НЁМ (target, «как его видят»). Прочие убеждения НЕ возвращай.`,
        ]),
    'Это НЕ объективные факты о персонаже (те — атрибуты карточки), а его субъективная трактовка другого. Бери только то, что ЯВНО следует из черновика, не выдумывай.',
    'Верни строго JSON без markdown:',
    '{"beliefs":[{"holder":"имя носителя","target":"имя, о ком","aboutAttribute":"ключ атрибута цели или не указывай","belief":"формулировка одной-двумя фразами","confidence":0.7}]}',
    '0-15 убеждений. holder и target — имена строго из списка персонажей ниже, holder не может совпадать с target.',
    'aboutAttribute — необязательный ключ атрибута цели, если убеждение касается конкретного атрибута (иначе не указывай поле).',
    'confidence — необязательная уверенность 0..1.',
    'ЯЗЫК: belief пиши на русском языке проекта, не на английском. holder, target, aboutAttribute оставляй как в списке (как заданы).',
  ].join('\n');
}

function formatRosterForPrompt(roster: readonly CopilotDirectoryEntry[]): string {
  return roster.map((entry) => `${entry.label} (${entry.refSlug})`).join('\n');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Санитайзер: beliefs не-массив → []; кап на длину массива режем сами (как в draft-extract.ts —
// иначе .max() схемы забраковал бы ВЕСЬ ответ из-за одного лишнего кандидата и сжёг бы retry).
function sanitizeCopilotBeliefsExtractDraft(raw: unknown): unknown {
  // Мусорный вход НЕ маскируем в «валидное пусто» — вернуть как есть, чтобы safeParse провалился
  // и стадия ушла в retry (тот же урок live-гейта Ф7a, что и в draft-extract.ts).
  if (!isRecord(raw) || !Array.isArray(raw.beliefs)) {
    return raw;
  }

  const beliefs = raw.beliefs
    .filter(isRecord)
    .filter(
      (item) =>
        typeof item.holder === 'string' && typeof item.target === 'string' && typeof item.belief === 'string',
    )
    .map((item) => ({
      holder: item.holder,
      target: item.target,
      belief: item.belief,
      ...(typeof item.aboutAttribute === 'string' ? { aboutAttribute: item.aboutAttribute } : {}),
      ...(typeof item.confidence === 'number' ? { confidence: item.confidence } : {}),
    }))
    .slice(0, COPILOT_BELIEFS_EXTRACT_MAX_BELIEFS);

  return { beliefs };
}

// Копия узкого среза copilot-project-snapshot.ts readDraftMarkdown (см. draft-patch.ts).
function readDraftMarkdown(settingsJson: JsonValue): string {
  const settings = decodeJson<unknown>(settingsJson);
  const storySettings = isRecord(settings) && isRecord(settings.story) ? settings.story : {};
  const parsed = storyProjectDraftSettingsSchema.safeParse(storySettings);

  return parsed.success ? parsed.data.draftMarkdown : '';
}
