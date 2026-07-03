import { z } from 'zod';
import { decodeJson } from '@main/db/json';
import type { JsonValue } from '@main/db/schema';
import { copilotBeliefAuthorPayloadSchema, type CopilotBeliefAuthorPayload } from '@shared/story-copilot';
import { storyProjectDraftSettingsSchema } from '@shared/story-settings';
import { resolveCopilotEntityRef, type CopilotDirectoryEntry } from '../copilot-project-snapshot';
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
const COPILOT_BELIEFS_EXTRACT_DRAFT_CHAR_LIMIT = 24_000;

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

  const roster = ctx.snapshot.entityDirectory.filter((entry) => entry.kindId === 'character');

  if (roster.length < COPILOT_BELIEFS_EXTRACT_MIN_CHARACTERS) {
    throw new CopilotOperationError('Мало персонажей для убеждений.');
  }

  const messages = [
    { role: 'system' as const, content: buildBeliefsExtractSystemPrompt() },
    {
      role: 'user' as const,
      content: [
        'Персонажи проекта (holder и target строго отсюда):',
        formatRosterForPrompt(roster),
        '',
        'Черновик истории:',
        truncateText(draftMarkdown, COPILOT_BELIEFS_EXTRACT_DRAFT_CHAR_LIMIT),
        '',
        '[Инструкция]',
        ctx.instruction,
      ].join('\n'),
    },
  ];

  ctx.emitProgress?.('Стадия 1/1: убеждения');

  const draft = await completeCopilotStageJson({
    call: ctx.call,
    messages,
    schema: copilotBeliefsExtractDraftSchema,
    sanitize: sanitizeCopilotBeliefsExtractDraft,
    preprocessRaw: fixCopilotJsonSemicolons,
    ...(ctx.captureTrace === undefined ? {} : { captureTrace: ctx.captureTrace }),
    ...(ctx.signal === undefined ? {} : { signal: ctx.signal }),
    retryHint: COPILOT_BELIEFS_EXTRACT_RETRY_HINT,
  });

  const payloads = resolveBeliefPayloads(draft.beliefs, roster);

  if (payloads.length === 0) {
    throw new CopilotOperationError('Не удалось выделить убеждения персонажей из черновика.');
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

function resolveBeliefPayloads(
  drafts: readonly z.output<typeof copilotBeliefsExtractDraftItemSchema>[],
  roster: readonly CopilotDirectoryEntry[],
): CopilotBeliefAuthorPayload[] {
  const result: CopilotBeliefAuthorPayload[] = [];

  for (const draft of drafts) {
    const holder = resolveCopilotEntityRef(roster, draft.holder);
    const target = resolveCopilotEntityRef(roster, draft.target);

    // Нерезолвнутый holder/target ИЛИ holder===target — отбрасываем молча (тот же паттерн, что
    // resolveCopilotEntityRef-фильтры в entity-create.ts/scene-propose.ts: несколько неверных
    // ссылок не должны срывать всю пачку кандидатов).
    if (holder === null || target === null || holder.id === target.id) {
      continue;
    }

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

function buildBeliefsExtractSystemPrompt(): string {
  return [
    'Ты исполнитель операции «извлечь убеждения персонажей из черновика» интерактивной истории.',
    'Извлеки из черновика устойчивые УБЕЖДЕНИЯ персонажей друг о друге — что один персонаж думает/знает о другом (в т.ч. возможно ошибочно).',
    'Это НЕ объективные факты о персонаже (те — атрибуты карточки), а его субъективная трактовка другого. Бери только то, что ЯВНО следует из черновика, не выдумывай.',
    'Верни строго JSON без markdown:',
    '{"beliefs":[{"holder":"имя носителя","target":"имя, о ком","aboutAttribute":"ключ атрибута цели или не указывай","belief":"формулировка одной-двумя фразами","confidence":0.7}]}',
    '0-15 убеждений. holder и target — имена строго из списка персонажей ниже, holder не может совпадать с target.',
    'aboutAttribute — необязательный ключ атрибута цели, если убеждение касается конкретного атрибута (иначе не указывай поле).',
    'confidence — необязательная уверенность 0..1.',
  ].join('\n');
}

function formatRosterForPrompt(roster: readonly CopilotDirectoryEntry[]): string {
  return roster.map((entry) => `${entry.label} (${entry.refSlug})`).join('\n');
}

function truncateText(value: string, maxLength: number): string {
  return value.length > maxLength ? `${value.slice(0, maxLength)}\n\n[черновик обрезан]` : value;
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
