import { z } from 'zod';
import { decodeJson } from '@main/db/json';
import type { StoryEntityRow } from '@main/db/schema';
import { copilotEntityPatchPayloadSchema } from '@shared/story-copilot';
import { resolveCopilotEntityRef } from '../copilot-project-snapshot';
import { chunkDraftMarkdown } from './draft-chunking';
import { COPILOT_DRAFT_EXTRACT_CHUNK_CHARS, readDraftMarkdown } from './draft-extract';
import {
  completeCopilotStageJson,
  CopilotOperationError,
  fixCopilotJsonSemicolons,
  type CopilotOperationContext,
  type CopilotOperationResult,
} from './types';

/**
 * Операция «заполнить АГЕНТА открытой карточки ИЗ ЧЕРНОВИКА» (матрица заполнения карточки, #7).
 * Извлекает из черновика ОРКЕСТРАЦИОННЫЕ ручки персонажа-агента (цели/границы/инициатива/голос) — НЕ
 * атрибуты характера (те — entity.fill-from-draft/поля). Возвращает entity.patch с секцией agent.
 * «Из мира» (#8) — отдельная операция entity.fill-agent (см. entity-fill-agent.ts), тоже строго
 * agent-only; здесь источник — ЧЕРНОВИК. Общие части (схема/санитайзер/сборка секции/резолв цели)
 * экспортируются и переиспользуются миром.
 */

const COPILOT_FILL_AGENT_RETRY_HINT =
  'Прошлый ответ не распарсился. Верни строго валидный JSON по схеме без markdown и пояснений.';
const COPILOT_FILL_AGENT_CONTEXT_CHARS = 16_000;

// Схема/санитайзер/сборка секции agent общие с entity.fill-agent (источник — мир): экспортируются.
export const copilotFillAgentDraftSchema = z
  .object({
    goals: z.array(z.string().trim().min(1).max(500)).max(20).optional(),
    boundaries: z.array(z.string().trim().min(1).max(500)).max(20).optional(),
    initiative: z.enum(['low', 'med', 'high']).optional(),
    voice: z.enum(['terse', 'natural', 'verbose']).optional(),
  })
  .strict();

export type CopilotFillAgentDraft = z.output<typeof copilotFillAgentDraftSchema>;

// Сборка секции agent из ответа модели: пустые списки/неуказанные ручки отбрасываем.
export function assembleCopilotAgentSection(draft: CopilotFillAgentDraft): {
  readonly goals?: readonly string[];
  readonly boundaries?: readonly string[];
  readonly initiative?: 'low' | 'med' | 'high';
  readonly voice?: 'terse' | 'natural' | 'verbose';
} {
  return {
    ...(draft.goals !== undefined && draft.goals.length > 0 ? { goals: draft.goals } : {}),
    ...(draft.boundaries !== undefined && draft.boundaries.length > 0 ? { boundaries: draft.boundaries } : {}),
    ...(draft.initiative === undefined ? {} : { initiative: draft.initiative }),
    ...(draft.voice === undefined ? {} : { voice: draft.voice }),
  };
}

export async function runEntityFillAgentFromDraftOperation(
  ctx: CopilotOperationContext,
): Promise<CopilotOperationResult> {
  const entity = await resolveCopilotTargetEntityRow(ctx);

  const draftMarkdown = readDraftMarkdown(ctx.project.settings_json);
  if (draftMarkdown.trim().length === 0) {
    throw new CopilotOperationError('Черновик пуст — заполнять агента из него нечего.');
  }

  const attributes = decodeJson<Record<string, unknown>>(entity.attributes_json) ?? {};
  const entityName =
    typeof attributes.name === 'string' && attributes.name.trim().length > 0
      ? attributes.name.trim()
      : entity.label;

  const chunking = chunkDraftMarkdown(draftMarkdown, { maxChars: COPILOT_DRAFT_EXTRACT_CHUNK_CHARS });
  const context = selectAgentContext(entityName, chunking.chunks);

  ctx.emitProgress?.(`Заполняю агента «${entity.label}» из черновика`);

  const draft = await completeCopilotStageJson({
    call: ctx.call,
    messages: [
      { role: 'system' as const, content: buildFillAgentSystemPrompt(entityName) },
      {
        role: 'user' as const,
        content: ['Черновик истории (фрагменты про эту сущность):', context].join('\n'),
      },
    ],
    schema: copilotFillAgentDraftSchema,
    sanitize: sanitizeCopilotFillAgentDraft,
    preprocessRaw: fixCopilotJsonSemicolons,
    ...(ctx.captureTrace === undefined ? {} : { captureTrace: ctx.captureTrace }),
    ...(ctx.signal === undefined ? {} : { signal: ctx.signal }),
    retryHint: COPILOT_FILL_AGENT_RETRY_HINT,
  });

  const agent = assembleCopilotAgentSection(draft);

  if (Object.keys(agent).length === 0) {
    throw new CopilotOperationError('Из черновика не удалось собрать настройки агента.');
  }

  const payload = copilotEntityPatchPayloadSchema.parse({ entityId: entity.id, agent });

  return {
    kind: 'entity.patch',
    payload,
    summaryText: `Заполнил агента «${entity.label}» из черновика: ${describeAgent(agent)}`,
  };
}

function buildFillAgentSystemPrompt(entityName: string): string {
  return [
    `Ты собираешь ОРКЕСТРАЦИОННЫЕ настройки персонажа-агента «${entityName}» из черновика интерактивной истории.`,
    'Это НЕ характер/атрибуты карточки, а ручки поведения агента в сцене:',
    '- goals — 2-4 короткие ДЕЙСТВЕННЫЕ цели персонажа в истории (чего он добивается), из черновика.',
    '- boundaries — 0-3 границы/табу (чего он НЕ станет делать), если следует из черновика.',
    '- initiative — насколько активно вступает: low | med | high (по темпераменту из черновика; если неясно — не указывай).',
    '- voice — многословность реплик: terse | natural | verbose (если неясно — не указывай).',
    'Бери только обоснованное черновиком, формулировки — на русском. Пустые секции не указывай.',
    'Верни строго JSON без markdown: {"goals":["..."],"boundaries":["..."],"initiative":"med","voice":"natural"}.',
  ].join('\n');
}

// Контекст: куски черновика с именем сущности (ё→е, регистронезависимо), фолбэк — голова первого куска.
function selectAgentContext(entityName: string, chunks: readonly string[]): string {
  const needle = entityName.trim().toLocaleLowerCase('ru').replace(/ё/gu, 'е');
  const matching = chunks.filter((chunk) => chunk.toLocaleLowerCase('ru').replace(/ё/gu, 'е').includes(needle));
  const source = matching.length > 0 ? matching : chunks.slice(0, 1);

  return source.join('\n\n').slice(0, COPILOT_FILL_AGENT_CONTEXT_CHARS);
}

export function describeAgent(agent: {
  readonly goals?: readonly string[];
  readonly boundaries?: readonly string[];
  readonly initiative?: string;
  readonly voice?: string;
}): string {
  const parts: string[] = [];
  if (agent.goals !== undefined) parts.push(`цели ${agent.goals.length}`);
  if (agent.boundaries !== undefined) parts.push(`границы ${agent.boundaries.length}`);
  if (agent.initiative !== undefined) parts.push(`инициатива ${agent.initiative}`);
  if (agent.voice !== undefined) parts.push(`голос ${agent.voice}`);

  return parts.join(', ');
}

export async function resolveCopilotTargetEntityRow(ctx: CopilotOperationContext): Promise<StoryEntityRow> {
  const targetRef = ctx.targetEntityId;
  if (targetRef === undefined) {
    throw new CopilotOperationError('Не указана сущность — открой карточку и повтори.');
  }

  const resolved = resolveCopilotEntityRef(ctx.snapshot.entityDirectory, targetRef);
  if (resolved === null) {
    throw new CopilotOperationError(`Не удалось найти сущность «${targetRef}» в проекте.`);
  }

  const entities = await ctx.repositories.storyCodex.listEntities({ projectId: ctx.project.id });
  const entity = entities.find((row) => row.id === resolved.id);
  if (entity === undefined) {
    throw new CopilotOperationError(`Не удалось найти сущность «${targetRef}» в проекте.`);
  }

  return entity;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function sanitizeCopilotFillAgentDraft(raw: unknown): unknown {
  if (!isRecord(raw)) {
    return raw;
  }

  const toStringArray = (value: unknown): string[] | undefined =>
    Array.isArray(value)
      ? value.filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
      : undefined;
  const goals = toStringArray(raw.goals);
  const boundaries = toStringArray(raw.boundaries);

  return {
    ...(goals === undefined ? {} : { goals }),
    ...(boundaries === undefined ? {} : { boundaries }),
    ...(raw.initiative === 'low' || raw.initiative === 'med' || raw.initiative === 'high'
      ? { initiative: raw.initiative }
      : {}),
    ...(raw.voice === 'terse' || raw.voice === 'natural' || raw.voice === 'verbose' ? { voice: raw.voice } : {}),
  };
}
