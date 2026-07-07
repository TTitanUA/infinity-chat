import { decodeJson } from '@main/db/json';
import { copilotEntityPatchPayloadSchema } from '@shared/story-copilot';
import {
  assembleCopilotAgentSection,
  copilotFillAgentDraftSchema,
  describeAgent,
  resolveCopilotTargetEntityRow,
  sanitizeCopilotFillAgentDraft,
} from './entity-fill-agent-from-draft';
import {
  completeCopilotStageJson,
  CopilotOperationError,
  fixCopilotJsonSemicolons,
  type CopilotOperationContext,
  type CopilotOperationResult,
} from './types';

/**
 * Операция «заполнить АГЕНТА открытой карточки ИЗ МИРА» (матрица заполнения карточки, #8, строгий
 * agent-only). В отличие от entity.fill-agent-from-draft (читает ЧЕРНОВИК) — выводит ОРКЕСТРАЦИОННЫЕ
 * ручки персонажа-агента (цели/границы/инициатива/голос) из уже существующих ДАННЫХ МИРА: карточки
 * самой сущности и найденного RAG-контекста. Возвращает entity.patch СТРОГО с секцией agent (без
 * прочих полей — этим отличается от общего entity.patch, который раньше по инерции обслуживал #8 и
 * заодно правил возраст/пол/роль). Двойник entity.fill-agent-from-draft «из мира» вместо «из
 * черновика»; схема/санитайзер/сборка секции/резолв цели — общие (импорт из from-draft-файла).
 */

const COPILOT_FILL_AGENT_WORLD_RETRY_HINT =
  'Прошлый ответ не распарсился. Верни строго валидный JSON по схеме без markdown и пояснений.';

export async function runEntityFillAgentOperation(
  ctx: CopilotOperationContext,
): Promise<CopilotOperationResult> {
  const entity = await resolveCopilotTargetEntityRow(ctx);

  const attributes = decodeJson<Record<string, unknown>>(entity.attributes_json) ?? {};
  const entityName =
    typeof attributes.name === 'string' && attributes.name.trim().length > 0
      ? attributes.name.trim()
      : entity.label;

  const focusCard = JSON.stringify({ name: entity.label, summary: entity.summary, attributes }, null, 2);
  const recall = await ctx.recall(`${entityName} цели мотивация поведение характер`);

  ctx.emitProgress?.(`Заполняю агента «${entity.label}» из данных мира`);

  const draft = await completeCopilotStageJson({
    call: ctx.call,
    messages: [
      { role: 'system' as const, content: buildFillAgentWorldSystemPrompt(entityName) },
      {
        role: 'user' as const,
        content: [
          `Карточка «${entity.label}»:`,
          focusCard,
          '',
          '[Найденный контекст мира]',
          formatRecall(recall),
        ].join('\n'),
      },
    ],
    schema: copilotFillAgentDraftSchema,
    sanitize: sanitizeCopilotFillAgentDraft,
    preprocessRaw: fixCopilotJsonSemicolons,
    ...(ctx.captureTrace === undefined ? {} : { captureTrace: ctx.captureTrace }),
    ...(ctx.signal === undefined ? {} : { signal: ctx.signal }),
    retryHint: COPILOT_FILL_AGENT_WORLD_RETRY_HINT,
  });

  const agent = assembleCopilotAgentSection(draft);

  if (Object.keys(agent).length === 0) {
    throw new CopilotOperationError('Из данных мира не удалось собрать настройки агента.');
  }

  const payload = copilotEntityPatchPayloadSchema.parse({ entityId: entity.id, agent });

  return {
    kind: 'entity.patch',
    payload,
    summaryText: `Заполнил агента «${entity.label}» из данных мира: ${describeAgent(agent)}`,
  };
}

function buildFillAgentWorldSystemPrompt(entityName: string): string {
  return [
    `Ты собираешь ОРКЕСТРАЦИОННЫЕ настройки персонажа-агента «${entityName}», ОПИРАЯСЬ НА ДАННЫЕ МИРА (её карточку и найденный контекст) — НЕ на черновик.`,
    'Это НЕ характер/атрибуты карточки, а ручки поведения агента в сцене:',
    '- goals — 2-4 короткие ДЕЙСТВЕННЫЕ цели персонажа (чего он добивается), выведенные из данных мира.',
    '- boundaries — 0-3 границы/табу (чего он НЕ станет делать), если следует из данных.',
    '- initiative — насколько активно вступает: low | med | high (по темпераменту; если неясно — не указывай).',
    '- voice — многословность реплик: terse | natural | verbose (если неясно — не указывай).',
    'Бери только ОБОСНОВАННОЕ данными мира, не выдумывай на пустом месте. Формулировки — на русском. Пустые секции не указывай.',
    'Верни строго JSON без markdown: {"goals":["..."],"boundaries":["..."],"initiative":"med","voice":"natural"}.',
  ].join('\n');
}

function formatRecall(recall: {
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
