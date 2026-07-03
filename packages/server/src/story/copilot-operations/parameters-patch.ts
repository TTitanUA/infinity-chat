import { z } from 'zod';
import { decodeJson } from '@main/db/json';
import type { JsonValue } from '@main/db/schema';
import { copilotParametersPatchPayloadSchema } from '@shared/story-copilot';
import {
  createDefaultStoryParameters,
  normalizeStoryParameters,
  storyParameterAgencyModeSchema,
  storyParameterDetailLevelSchema,
  storyParameterGenreValues,
  storyParameterPaceValues,
  storyParameterPerspectiveSchema,
  storyParameterRatingSchema,
  storyParameterToneValues,
  storyProjectDraftSettingsSchema,
  type StoryParameters,
} from '@shared/story-settings';
import {
  completeCopilotStageJson,
  CopilotOperationError,
  fixCopilotJsonSemicolons,
  type CopilotOperationContext,
  type CopilotOperationResult,
} from './types';

/**
 * Операция «настроить параметры истории» (Ф7b): единственная JSON-стадия, унаследованная ПО СУТИ от
 * клиентского ассистента параметров (снесённый story-parameters-assistant-drawer-model.ts
 * buildParametersAssistantPrompt / story-parameters-assistant-tools.ts) — та же роль (жанры, тон,
 * темп, камера, свобода игрока, возрастная рамка, жанровая динамика), но как серверный исполнитель
 * операции соавтора, а не отдельный чат-дровер.
 *
 * Урок Ф7a (fixCopilotJsonSemicolons): локальная модель иногда путает разделитель пар объекта на
 * точку с запятой в стиле compact tag-list — препроцессор чинит именно этот паттерн ДО парсинга.
 */

const COPILOT_PARAMETERS_PATCH_RETRY_HINT =
  'Прошлый ответ не распарсился. Верни строго валидный JSON по схеме без markdown и пояснений.';
const COPILOT_PARAMETERS_PATCH_DRAFT_LIMIT = 24_000;
const COPILOT_PARAMETERS_PATCH_SUMMARY_INSTRUCTION_MAX = 200;

const genreDynamicsPatchSchema = z
  .object({
    baseline: z.string().max(2000).optional(),
    latentLayer: z.string().max(2000).optional(),
    escalationTriggers: z.string().max(2000).optional(),
    deescalationTriggers: z.string().max(2000).optional(),
    upperBound: z.string().max(2000).optional(),
    narratorRule: z.string().max(2000).optional(),
  })
  .strict();

// Локальная Zod-схема выхода стадии — форма патча параметров, которую предлагает модель ДО
// финального parse через copilotParametersPatchPayloadSchema (summary модель тоже возвращает, но
// финальный summary формируется отдельно из instruction — см. описание ниже, как у draft-patch.ts).
const copilotParametersPatchDraftSchema = z
  .object({
    agencyMode: storyParameterAgencyModeSchema.optional(),
    detailLevel: storyParameterDetailLevelSchema.optional(),
    genreDynamics: genreDynamicsPatchSchema.optional(),
    genres: z.array(z.string()).max(8).optional(),
    notes: z.string().max(5000).optional(),
    pace: z.string().optional(),
    perspective: storyParameterPerspectiveSchema.optional(),
    rating: storyParameterRatingSchema.optional(),
    toneTags: z.array(z.string()).max(8).optional(),
  })
  .strict();

export type CopilotParametersPatchDraft = z.output<typeof copilotParametersPatchDraftSchema>;

export async function runParametersPatchOperation(
  ctx: CopilotOperationContext,
): Promise<CopilotOperationResult> {
  const currentParameters = readCurrentParameters(ctx.project.settings_json);
  const draftMarkdown = readDraftMarkdown(ctx.project.settings_json);
  const recall = await ctx.recall(ctx.instruction);

  const messages = [
    { role: 'system' as const, content: buildParametersPatchSystemPrompt() },
    {
      role: 'user' as const,
      content: buildParametersPatchUserPrompt({
        currentParameters,
        draftMarkdown,
        recallText: formatRecallText(recall),
        targetInstruction: ctx.instruction,
      }),
    },
  ];

  ctx.emitProgress?.('Стадия 1/1: параметры истории');

  const draft = await completeCopilotStageJson({
    call: ctx.call,
    messages,
    schema: copilotParametersPatchDraftSchema,
    sanitize: sanitizeCopilotParametersPatchDraft,
    preprocessRaw: fixCopilotJsonSemicolons,
    ...(ctx.captureTrace === undefined ? {} : { captureTrace: ctx.captureTrace }),
    ...(ctx.signal === undefined ? {} : { signal: ctx.signal }),
    retryHint: COPILOT_PARAMETERS_PATCH_RETRY_HINT,
  });

  if (Object.keys(draft).length === 0) {
    throw new CopilotOperationError('Модель не предложила изменений параметров.');
  }

  const summaryInstruction = truncateText(
    ctx.instruction,
    COPILOT_PARAMETERS_PATCH_SUMMARY_INSTRUCTION_MAX,
  );
  const payload = copilotParametersPatchPayloadSchema.parse({
    patch: draft,
    summary: `Настройка параметров: ${summaryInstruction}`,
  });

  return {
    kind: 'parameters.patch',
    payload,
    summaryText: `Предлагаю изменить параметры: ${Object.keys(draft).join(', ')}`,
  };
}

function buildParametersPatchSystemPrompt(): string {
  return [
    'Ты исполнитель операции «настроить параметры истории» интерактивной истории.',
    'Верни строго один JSON-объект без markdown и пояснений — частичный патч параметров.',
    'Пример: {"genres":["Драма"],"toneTags":["Тревожный"],"pace":"Медленный","perspective":"third-person-limited","detailLevel":"balanced","agencyMode":"hybrid","rating":"teen","genreDynamics":{"narratorRule":"..."},"notes":"..."}',
    'Меняй только то, что просит инструкция или явно вытекает из найденного контекста/черновика — не изобретай лишнего. Не заполняй поле, если нет оснований для уверенного значения.',
    `Допустимые genres: ${storyParameterGenreValues.join(', ')}.`,
    `Допустимые toneTags: ${storyParameterToneValues.join(', ')}.`,
    `Допустимые pace: ${storyParameterPaceValues.join(', ')}.`,
    `Допустимые perspective: ${storyParameterPerspectiveSchema.options.join(', ')}.`,
    `Допустимые detailLevel: ${storyParameterDetailLevelSchema.options.join(', ')}.`,
    `Допустимые agencyMode: ${storyParameterAgencyModeSchema.options.join(', ')}.`,
    `Допустимые rating: ${storyParameterRatingSchema.options.join(', ')}.`,
    'genreDynamics — жанровая динамика; правь ТОЛЬКО те подполя (baseline, latentLayer, escalationTriggers, deescalationTriggers, upperBound, narratorRule), которые просит инструкция — это частичный патч, не переписывай всё целиком.',
    'genres и toneTags — если меняешь, верни ПОЛНЫЙ желаемый список (замена, а не добавление одного элемента).',
    'Если инструкция не даёт оснований что-либо менять — верни пустой JSON-объект {} без выдумывания правок.',
  ].join('\n');
}

function buildParametersPatchUserPrompt(input: {
  readonly currentParameters: StoryParameters;
  readonly draftMarkdown: string;
  readonly recallText: string;
  readonly targetInstruction: string;
}): string {
  return [
    'Текущие параметры истории:',
    JSON.stringify(input.currentParameters, null, 2),
    '',
    '[Найденный контекст]',
    input.recallText,
    '',
    'Черновик истории:',
    truncateDraftForPrompt(input.draftMarkdown),
    '',
    '[Инструкция]',
    input.targetInstruction,
  ].join('\n');
}

function formatRecallText(recall: {
  readonly canonContext: string | null;
  readonly memories: readonly string[];
}): string {
  const lines: string[] = [];

  if (recall.canonContext !== null) {
    lines.push(recall.canonContext);
  }

  if (recall.memories.length > 0) {
    lines.push('Память:', ...recall.memories.map((memory) => `- ${memory}`));
  }

  return lines.length === 0 ? 'ничего не найдено' : lines.join('\n');
}

function truncateDraftForPrompt(draftMarkdown: string): string {
  if (draftMarkdown.length <= COPILOT_PARAMETERS_PATCH_DRAFT_LIMIT) {
    return draftMarkdown.trim().length === 0 ? '(пуст)' : draftMarkdown;
  }

  return `${draftMarkdown.slice(0, COPILOT_PARAMETERS_PATCH_DRAFT_LIMIT)}\n\n[черновик обрезан для промпта]`;
}

function truncateText(value: string, maxLength: number): string {
  const normalized = value.replace(/\s+/gu, ' ').trim();

  return normalized.length > maxLength ? `${normalized.slice(0, maxLength).trimEnd()}…` : normalized;
}

// Копия узкого среза copilot-project-snapshot.ts readDraftMarkdown — операция читает draftMarkdown
// САМА (снапшот сознательно его не тянет, см. draft-patch.ts тот же паттерн), поэтому нужен тот же
// парсинг project.settings_json.story.draftMarkdown.
function readDraftMarkdown(settingsJson: JsonValue): string {
  const settings = decodeJson<unknown>(settingsJson);
  const storySettings = isRecord(settings) && isRecord(settings.story) ? settings.story : {};
  const parsed = storyProjectDraftSettingsSchema.safeParse(storySettings);

  return parsed.success ? parsed.data.draftMarkdown : '';
}

// Текущие параметры проекта: project.settings_json.story.parameters, тем же путём, каким их читает
// клиентский экран (story-parameters-screen.tsx storySetup.parameters) — при отсутствии/повреждении
// откатываемся на дефолт (normalizeStoryParameters сама это делает при невалидном значении).
function readCurrentParameters(settingsJson: JsonValue): StoryParameters {
  const settings = decodeJson<unknown>(settingsJson);
  const storySettings = isRecord(settings) && isRecord(settings.story) ? settings.story : {};
  const parsed = storyProjectDraftSettingsSchema.safeParse(storySettings);

  if (!parsed.success || parsed.data.parameters === undefined) {
    return createDefaultStoryParameters();
  }

  return normalizeStoryParameters(parsed.data.parameters);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Best-effort санитайзер ДО Zod (как sanitizeCopilotEntityPatchDraft в entity-patch.ts): не-record
// вход → return raw (retry, урок Ф7a — не маскируем мусор в валидное пусто); enum-невалидные
// значения ОТДЕЛЬНОГО поля отбрасываются (поле пропускается), а не роняют весь патч.
function sanitizeCopilotParametersPatchDraft(raw: unknown): unknown {
  if (!isRecord(raw)) {
    return raw;
  }

  const genres = sanitizeEnumArray(raw.genres, storyParameterGenreValues);
  const toneTags = sanitizeEnumArray(raw.toneTags, storyParameterToneValues);
  const pace = sanitizeEnumValue(raw.pace, storyParameterPaceValues);
  const perspective = sanitizeEnumValue(raw.perspective, storyParameterPerspectiveSchema.options);
  const detailLevel = sanitizeEnumValue(raw.detailLevel, storyParameterDetailLevelSchema.options);
  const agencyMode = sanitizeEnumValue(raw.agencyMode, storyParameterAgencyModeSchema.options);
  const rating = sanitizeEnumValue(raw.rating, storyParameterRatingSchema.options);
  const genreDynamics = isRecord(raw.genreDynamics) ? raw.genreDynamics : undefined;
  const notes = typeof raw.notes === 'string' ? raw.notes : undefined;

  return {
    ...(genres === undefined ? {} : { genres }),
    ...(toneTags === undefined ? {} : { toneTags }),
    ...(pace === undefined ? {} : { pace }),
    ...(perspective === undefined ? {} : { perspective }),
    ...(detailLevel === undefined ? {} : { detailLevel }),
    ...(agencyMode === undefined ? {} : { agencyMode }),
    ...(rating === undefined ? {} : { rating }),
    ...(genreDynamics === undefined ? {} : { genreDynamics }),
    ...(notes === undefined ? {} : { notes }),
  };
}

function sanitizeEnumValue(value: unknown, allowedValues: readonly string[]): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  const normalized = value.trim();

  return allowedValues.includes(normalized) ? normalized : undefined;
}

function sanitizeEnumArray(
  value: unknown,
  allowedValues: readonly string[],
): readonly string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }

  const filtered = value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => allowedValues.includes(item));
  const unique = [...new Set(filtered)];

  return unique.length > 0 ? unique : undefined;
}
