import { z } from 'zod';
import { decodeJson } from '@main/db/json';
import type { CopilotBeliefAuthorPayload } from '@shared/story-copilot';
import {
  COPILOT_DIRECTORY_LIMIT,
  copilotResolutionDirectory,
  resolveCopilotEntityRef,
  type CopilotDirectoryEntry,
} from '../copilot-project-snapshot';
import { resolveBeliefPayloads } from './beliefs-extract';
import {
  completeCopilotStageJson,
  CopilotOperationError,
  fixCopilotJsonSemicolons,
  type CopilotOperationContext,
  type CopilotOperationResult,
} from './types';

/**
 * Операция «заполнить перспективы ОТКРЫТОЙ карточки ИЗ МИРА» (матрица заполнения карточки, #6). В
 * отличие от beliefs.extract (читает ЧЕРНОВИК) — выводит субъективные убеждения из уже существующих
 * ДАННЫХ МИРА: карточки самой сущности, директории прочих персонажей и RAG-контекста. Каждое убеждение
 * касается открытой сущности: она либо носитель («как он видит других»), либо о ней («как его видят»).
 * Одна LLM-стадия; резолв/дедуп через resolveBeliefPayloads (общий с beliefs.extract); каждое —
 * proposal kind 'belief.author'. Двойник beliefs.extract «из мира» вместо «из черновика».
 */

const COPILOT_PERSPECTIVES_SUGGEST_RETRY_HINT =
  'Прошлый ответ не распарсился. Верни строго валидный JSON по схеме без markdown и пояснений. Пары ключ-значение внутри объектов разделяй ЗАПЯТЫМИ, не точками с запятой.';
const COPILOT_PERSPECTIVES_SUGGEST_MAX = 12;

const copilotPerspectivesSuggestItemSchema = z
  .object({
    holder: z.string().trim().min(1).max(300),
    target: z.string().trim().min(1).max(300),
    aboutAttribute: z.string().trim().max(160).optional(),
    belief: z.string().trim().min(1).max(2000),
    confidence: z.number().min(0).max(1).optional(),
  })
  .strict();

const copilotPerspectivesSuggestDraftSchema = z
  .object({
    beliefs: z.array(copilotPerspectivesSuggestItemSchema).max(COPILOT_PERSPECTIVES_SUGGEST_MAX),
  })
  .strict();

export async function runPerspectivesSuggestOperation(
  ctx: CopilotOperationContext,
): Promise<CopilotOperationResult> {
  // resolutionRoster — ПОЛНЫЙ пул персонажей (для фокуса/«других»/дедупа); promptRoster — capped
  // срез только для промпта, чтобы не раздувать его на большом проекте.
  const resolutionRoster = copilotResolutionDirectory(ctx.snapshot).filter(
    (entry) => entry.kindId === 'character',
  );
  const promptRoster = resolutionRoster.slice(0, COPILOT_DIRECTORY_LIMIT);

  const targetRef = ctx.targetEntityId;
  if (targetRef === undefined) {
    throw new CopilotOperationError('Не указана сущность — открой карточку и повтори.');
  }

  const focusEntity = resolveCopilotEntityRef(resolutionRoster, targetRef);
  if (focusEntity === null) {
    throw new CopilotOperationError(
      `Перспективы выводятся только для персонажей — «${targetRef}» не подходит.`,
    );
  }

  if (resolutionRoster.filter((entry) => entry.id !== focusEntity.id).length === 0) {
    throw new CopilotOperationError(
      'В кодексе нет других персонажей, к которым можно вывести перспективы этой сущности.',
    );
  }

  const focusCard = await loadFocusCard(ctx, focusEntity.id);
  const recall = await ctx.recall(`${focusEntity.name || focusEntity.label} мнение отношение перспектива`);

  ctx.emitProgress?.(`Вывожу перспективы «${focusEntity.label}» из данных мира`);

  const draft = await completeCopilotStageJson({
    call: ctx.call,
    messages: [
      { role: 'system' as const, content: buildPerspectivesSuggestSystemPrompt(focusEntity) },
      {
        role: 'user' as const,
        content: [
          'Персонажи проекта (holder и target строго отсюда, по имени):',
          formatRosterForPrompt(promptRoster),
          '',
          `Карточка «${focusEntity.label}»:`,
          focusCard,
          '',
          '[Найденный контекст мира]',
          formatRecall(recall),
        ].join('\n'),
      },
    ],
    schema: copilotPerspectivesSuggestDraftSchema,
    sanitize: sanitizeCopilotPerspectivesSuggestDraft,
    preprocessRaw: fixCopilotJsonSemicolons,
    ...(ctx.captureTrace === undefined ? {} : { captureTrace: ctx.captureTrace }),
    ...(ctx.signal === undefined ? {} : { signal: ctx.signal }),
    retryHint: COPILOT_PERSPECTIVES_SUGGEST_RETRY_HINT,
  });

  // Резолв/дедуп общий с beliefs.extract; затем оставляем ТОЛЬКО перспективы с участием открытой
  // сущности (как holder или target).
  const payloads = resolveBeliefPayloads(draft.beliefs, resolutionRoster).filter(
    (payload) => payload.holderEntityId === focusEntity.id || payload.targetEntityId === focusEntity.id,
  );

  if (payloads.length === 0) {
    throw new CopilotOperationError(
      `Из данных мира не удалось вывести перспектив «${focusEntity.label}».`,
    );
  }

  const [firstPayload, ...restPayloads] = payloads as [
    CopilotBeliefAuthorPayload,
    ...CopilotBeliefAuthorPayload[],
  ];

  return {
    kind: 'belief.author',
    payload: firstPayload,
    summaryText: `Вывел из мира ${payloads.length} перспектив «${focusEntity.label}»`,
    ...(restPayloads.length === 0
      ? {}
      : { extraProposals: restPayloads.map((payload) => ({ kind: 'belief.author' as const, payload })) }),
  };
}

function buildPerspectivesSuggestSystemPrompt(focusEntity: CopilotDirectoryEntry): string {
  const name = focusEntity.name || focusEntity.label;

  return [
    `Ты выводишь субъективные УБЕЖДЕНИЯ (перспективы), касающиеся «${name}», ОПИРАЯСЬ НА ДАННЫЕ МИРА (её карточку, директорию прочих персонажей, найденный контекст) — НЕ на черновик.`,
    `Каждое убеждение ОБЯЗАНО касаться «${name}»: либо ОНА носитель (holder — «как ${name} видит другого»), либо о НЕЙ (target — «как другой видит ${name}»).`,
    'Это НЕ объективные факты (те — атрибуты карточки), а субъективная трактовка. Бери только ОБОСНОВАННОЕ данными мира, не выдумывай на пустом месте.',
    'holder и target — ТОЧНЫЕ имена из списка персонажей ниже, holder ≠ target. belief — 1-2 фразы на русском. confidence — 0..1 (необязательно).',
    'Верни строго JSON без markdown:',
    '{"beliefs":[{"holder":"...","target":"...","belief":"...","confidence":0.7}]}',
    '0-12 убеждений. Если обоснованных нет — верни {"beliefs":[]}.',
  ].join('\n');
}

async function loadFocusCard(ctx: CopilotOperationContext, entityId: string): Promise<string> {
  const entities = await ctx.repositories.storyCodex.listEntities({ projectId: ctx.project.id });
  const entity = entities.find((row) => row.id === entityId);

  if (entity === undefined) {
    return '(карточка недоступна)';
  }

  const attributes = decodeJson<Record<string, unknown>>(entity.attributes_json) ?? {};

  return JSON.stringify({ name: entity.label, summary: entity.summary, attributes }, null, 2);
}

function formatRosterForPrompt(roster: readonly CopilotDirectoryEntry[]): string {
  return roster.map((entry) => `${entry.name || entry.label} (${entry.refSlug})`).join('\n');
}

function formatRecall(recall: { readonly canonContext: string | null; readonly memories: readonly string[] }): string {
  const lines: string[] = [];

  if (recall.canonContext !== null) {
    lines.push(recall.canonContext);
  }

  if (recall.memories.length > 0) {
    lines.push('Память:', ...recall.memories.map((memory) => `- ${memory}`));
  }

  return lines.length === 0 ? 'ничего не найдено' : lines.join('\n');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeCopilotPerspectivesSuggestDraft(raw: unknown): unknown {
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
    .slice(0, COPILOT_PERSPECTIVES_SUGGEST_MAX);

  return { beliefs };
}
