import { copilotDraftPatchPayloadSchema } from '@shared/story-copilot';
import { decodeJson } from '@main/db/json';
import type { JsonValue } from '@main/db/schema';
import { storyProjectDraftSettingsSchema } from '@shared/story-settings';
import { toStoryStageTrace } from '../story-llm-json';
import { CopilotOperationError, type CopilotOperationContext, type CopilotOperationResult } from './types';

/**
 * Операция «править/написать черновик истории» (Ф7a): единственная LLM-стадия, но НЕ через
 * completeCopilotStageJson — модель возвращает СЫРОЙ полный Markdown-текст черновика, а не JSON.
 * Большой markdown внутри JSON-строки на локальной модели регулярно ломается из-за экранирования
 * кавычек/переводов строк — этот риск исключается тем, что стадия вообще не просит структуру.
 *
 * Промпт унаследован ПО СУТИ от клиентского ассистента черновика (theme:
 * story-draft-assistant-drawer-model.ts, buildDraftCreativePatchPrompt/buildDraftFormatterPrompt) —
 * тот двухшаговый pipeline (творческая правка → форматирование в tool-call) здесь схлопнут в один
 * шаг: сервер просто просит полный Markdown без JSON-обёртки, форматирующий шаг не нужен.
 */

const COPILOT_DRAFT_PATCH_MAX_ATTEMPTS = 3;
const COPILOT_DRAFT_PATCH_RETRY_HINT =
  'Прошлый ответ был пустым или недопустимым. Верни ТОЛЬКО полный обновлённый Markdown-текст черновика — без JSON, без пояснений, без ограждений ``` .';
const COPILOT_DRAFT_PATCH_SUMMARY_INSTRUCTION_MAX = 200;

export async function runDraftPatchOperation(
  ctx: CopilotOperationContext,
): Promise<CopilotOperationResult> {
  const draftMarkdown = readDraftMarkdown(ctx.project.settings_json);
  const recall = await ctx.recall(ctx.instruction);

  const messages = [
    { role: 'system' as const, content: buildDraftPatchSystemPrompt() },
    {
      role: 'user' as const,
      content: [
        ctx.snapshot.storySettingsBlock,
        '',
        '[Найденный контекст]',
        formatRecallText(recall),
        '',
        'Текущий черновик:',
        draftMarkdown.trim().length === 0 ? '(пуст)' : draftMarkdown,
        '',
        '[Инструкция]',
        ctx.instruction,
      ].join('\n'),
    },
  ];

  ctx.emitProgress?.('Стадия 1/1: правка черновика');

  const revisedMarkdown = await completeDraftPatchStage(ctx, messages);
  const summary = `Правка черновика: ${truncateText(ctx.instruction, COPILOT_DRAFT_PATCH_SUMMARY_INSTRUCTION_MAX)}`;

  const payload = copilotDraftPatchPayloadSchema.parse({ revisedMarkdown, summary });

  const beforeWords = countWords(draftMarkdown);
  const afterWords = countWords(revisedMarkdown);

  return {
    kind: 'draft.patch',
    payload,
    summaryText: `Предлагаю новую редакцию черновика (${afterWords} слов; было ${beforeWords})`,
  };
}

// Собственный retry-цикл (не completeCopilotStageJson — тот жёстко завязан на JSON-схему): пустой
// ответ после срезки фенсов — единственный критерий провала попытки, дальше — retry-hint репликой,
// как у остальных LLM-стадий соавтора.
async function completeDraftPatchStage(
  ctx: CopilotOperationContext,
  messages: readonly { readonly role: 'system' | 'user'; readonly content: string }[],
): Promise<string> {
  let lastRaw = '';

  for (let attempt = 1; attempt <= COPILOT_DRAFT_PATCH_MAX_ATTEMPTS; attempt += 1) {
    const attemptMessages =
      attempt === 1
        ? messages
        : [...messages, { role: 'system' as const, content: COPILOT_DRAFT_PATCH_RETRY_HINT }];

    const completion = await ctx.call.adapter.completeChat({
      providerId: ctx.call.providerId,
      model: ctx.call.model,
      messages: attemptMessages,
      settings: ctx.call.settings,
      signal: ctx.signal ?? new AbortController().signal,
    });

    ctx.captureTrace?.(
      toStoryStageTrace(attemptMessages, completion.content, {
        providerId: ctx.call.providerId,
        model: ctx.call.model,
      }),
    );

    const cleaned = stripMarkdownFences(completion.content);
    lastRaw = completion.content;

    if (cleaned.length > 0) {
      return cleaned;
    }
  }

  throw new CopilotOperationError(
    `Модель не вернула текст черновика после ${COPILOT_DRAFT_PATCH_MAX_ATTEMPTS} попыток (последний ответ: ${lastRaw.length} симв.).`,
  );
}

function buildDraftPatchSystemPrompt(): string {
  return [
    'Ты редактор черновика интерактивной истории. Перепиши черновик по инструкции автора.',
    'Верни ТОЛЬКО полный обновлённый Markdown-текст черновика — без JSON, без пояснений, без ограждений ``` .',
    'Сделай качественную литературную правку по запросу автора.',
    'Сохраняй исходные факты, имена, возраст, ограничения автора и уже заданные сюжетные установки, если инструкция явно не просит их поменять.',
    'Не переименовывай персонажей, локации и важные сущности без прямой просьбы.',
    'Если черновик пуст, а инструкция просит написать его с нуля — напиши полный черновик по инструкции.',
    'Если инструкция просит доработать по указаниям в конце черновика — выполни эти указания и интегрируй их в чистый текст.',
  ].join('\n');
}

function formatRecallText(recall: { readonly canonContext: string | null; readonly memories: readonly string[] }): string {
  const lines: string[] = [];

  if (recall.canonContext !== null) {
    lines.push(recall.canonContext);
  }

  if (recall.memories.length > 0) {
    lines.push('Память:', ...recall.memories.map((memory) => `- ${memory}`));
  }

  return lines.length === 0 ? 'ничего не найдено' : lines.join('\n');
}

// Срезает обрамляющие ```/```markdown фенсы (модель иногда всё же оборачивает ответ, несмотря на
// прямой запрет в промпте) и trim'ит результат — best-effort пост-обработка, не парсер.
function stripMarkdownFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:markdown|md)?\s*([\s\S]*?)\s*```$/iu);

  return (fenced?.[1] ?? trimmed).trim();
}

function countWords(text: string): number {
  const trimmed = text.trim();

  return trimmed.length === 0 ? 0 : trimmed.split(/\s+/u).length;
}

function truncateText(value: string, maxLength: number): string {
  const normalized = value.replace(/\s+/gu, ' ').trim();

  return normalized.length > maxLength ? `${normalized.slice(0, maxLength).trimEnd()}…` : normalized;
}

// Копия узкого среза copilot-project-snapshot.ts readDraftMarkdown — операция читает draftMarkdown
// САМА (не из снапшота: снапшот сознательно его не тянет, см. карта Ф7 §1), поэтому нужен тот же
// парсинг project.settings_json.story.draftMarkdown.
function readDraftMarkdown(settingsJson: JsonValue): string {
  const settings = decodeJson<unknown>(settingsJson);
  const storySettings = isRecord(settings) && isRecord(settings.story) ? settings.story : {};
  const parsed = storyProjectDraftSettingsSchema.safeParse(storySettings);

  return parsed.success ? parsed.data.draftMarkdown : '';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
