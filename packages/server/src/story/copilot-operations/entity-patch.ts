import { z } from 'zod';
import { decodeJson } from '@main/db/json';
import type { StoryEntityRow } from '@main/db/schema';
import {
  copilotEntityPatchPayloadSchema,
  type CopilotEntityPatchPayload,
} from '@shared/story-copilot';
import {
  formatStoryProfileFieldPromptBlock,
  type StoryProfilePromptJsonValue,
} from '@shared/story-profile-field-prompts';
import { resolveCopilotEntityRef } from '../copilot-project-snapshot';
import {
  completeCopilotStageJson,
  CopilotOperationError,
  type CopilotOperationContext,
  type CopilotOperationResult,
} from './types';

/**
 * Операция «править карточку сущности» (Ф5). Единственная LLM-стадия: модель получает текущую
 * карточку + активные поля вида + найденный контекст + инструкцию, и возвращает частичный патч.
 * Стадия генерации черновика (buildEntityPatchDraft) вынесена отдельно от runEntityPatchOperation,
 * потому что её же переиспользует audit-fill (правило чек-листа 'entity-missing-fields') — без
 * копирования системного промпта/санитайзера/маппинга.
 *
 * Стайл-гайды по заполнению полей (compact tag-list, SD-friendly appearance/clothing, T1 = только
 * объективные факты о самом персонаже) СКОПИРОВАНЫ из клиентского ассистента карточки
 * (packages/web/src/features/story/story-character-assistant-drawer-model.ts,
 * buildCharacterAssistantPrompt) — тот файл НЕ меняем, это лишь перенос формулировок в серверный
 * промпт исполнителя операции.
 */

const COPILOT_ENTITY_PATCH_RETRY_HINT =
  'Прошлый ответ не распарсился. Верни строго валидный JSON по схеме без markdown и пояснений.';

const copilotEntityPatchAgentDraftSchema = z
  .object({
    enabled: z.boolean().optional(),
    displayName: z.string().max(120).optional(),
    initiative: z.enum(['low', 'med', 'high']).optional(),
    voice: z.enum(['terse', 'natural', 'verbose']).optional(),
    goals: z.array(z.string().max(500)).max(20).optional(),
    boundaries: z.array(z.string().max(500)).max(20).optional(),
  })
  .strict();

// Локальная Zod-схема выхода стадии (ДО маппинга в CopilotEntityPatchPayload): summary сюда
// намеренно НЕ включаем (см. mapEntityPatchDraftToPayload) — только пример в промпте формирует
// у модели ожидания, поэтому summary не упоминается и в этой схеме.
const copilotEntityPatchDraftSchema = z
  .object({
    attributes: z.record(z.string(), z.string()).optional(),
    visibility: z.enum(['private', 'assistant-visible', 'user-visible']).optional(),
    fieldVisibility: z.record(z.string(), z.enum(['public', 'private'])).optional(),
    agent: copilotEntityPatchAgentDraftSchema.optional(),
  })
  .strict();

export type CopilotEntityPatchDraft = z.output<typeof copilotEntityPatchDraftSchema>;

export async function runEntityPatchOperation(
  ctx: CopilotOperationContext,
): Promise<CopilotOperationResult> {
  const targetRef = ctx.targetEntityId;

  if (targetRef === undefined) {
    throw new CopilotOperationError('Диспетчер не указал сущность для правки.');
  }

  // targetEntityId может прийти как id, refSlug или имя (локалка сама id почти никогда не знает).
  const resolved = resolveCopilotEntityRef(ctx.snapshot.entityDirectory, targetRef);

  if (resolved === null) {
    throw new CopilotOperationError(`Не удалось найти сущность «${targetRef}» в проекте.`);
  }

  const entities = await ctx.repositories.storyCodex.listEntities({ projectId: ctx.project.id });
  const entity = entities.find((row) => row.id === resolved.id);

  if (entity === undefined) {
    throw new CopilotOperationError(`Не удалось найти сущность «${targetRef}» в проекте.`);
  }

  const draft = await generateCopilotEntityPatchDraft(ctx, entity, ctx.instruction);
  const payload = mapEntityPatchDraftToPayload(entity, draft);

  return {
    kind: 'entity.patch',
    payload,
    summaryText: `Предлагаю правку «${resolved.label}»: ${describeCopilotEntityPatchKeys(draft)}`,
  };
}

// Общая стадия генерации патча — вызывается и runEntityPatchOperation, и audit-fill (правило
// 'entity-missing-fields' и 'agent-without-goals' в audit-fill.ts).
export async function generateCopilotEntityPatchDraft(
  ctx: CopilotOperationContext,
  entity: StoryEntityRow,
  targetInstruction: string,
): Promise<CopilotEntityPatchDraft> {
  const profileFields = await ctx.repositories.storyProfileFields.listFields({
    projectId: ctx.project.id,
    kindId: entity.kind_id,
  });
  const fieldsBlock = formatStoryProfileFieldPromptBlock(
    profileFields.map((field) => ({
      key: field.key,
      label: field.label,
      description: field.description,
      fieldType: field.field_type,
      valueFormat: field.value_format,
      promptHint: field.prompt_hint,
      settings: decodeJson<StoryProfilePromptJsonValue>(field.settings_json),
      genderScope: field.gender_scope,
      defaultVisibility: field.default_visibility,
      isRequired: field.is_required,
      sortOrder: field.sort_order,
    })),
    { emptyText: 'Активных полей нет.', includeToolContext: true },
  );
  const recall = await ctx.recall(targetInstruction);
  const allowedKeys = new Set([
    ...profileFields.map((field) => field.key),
    'name',
    'description',
  ]);

  const messages = [
    { role: 'system' as const, content: buildEntityPatchSystemPrompt(fieldsBlock) },
    {
      role: 'user' as const,
      content: buildEntityPatchUserPrompt({ entity, recallText: formatRecallText(recall), targetInstruction }),
    },
  ];

  ctx.emitProgress?.('Стадия 1/1: карточка');

  return completeCopilotStageJson({
    call: ctx.call,
    messages,
    schema: copilotEntityPatchDraftSchema,
    sanitize: (raw) => sanitizeCopilotEntityPatchDraft(raw, allowedKeys),
    ...(ctx.captureTrace === undefined ? {} : { captureTrace: ctx.captureTrace }),
    ...(ctx.signal === undefined ? {} : { signal: ctx.signal }),
    retryHint: COPILOT_ENTITY_PATCH_RETRY_HINT,
  });
}

function buildEntityPatchSystemPrompt(fieldsBlock: string): string {
  return [
    'Ты исполнитель операции «править карточку сущности» интерактивной истории.',
    'Верни строго один JSON-объект без markdown и пояснений.',
    'Пример: {"attributes":{"role":"соседка","description":"..."},"fieldVisibility":{"role":"private"},"agent":{"goals":["не выдать тревогу"]}}',
    'Меняй только то, что просит инструкция или очевидно вытекает из найденного контекста — не изобретай лишнего.',
    'attributes — плоский объект ключ→строка. Ключи — только из списка активных полей ниже, либо служебный ключ "description" (текстовое описание сущности).',
    'Поля карточки пиши compact tag-list через "; ", кроме description, где допустима короткая проза.',
    'appearance и clothing пиши как SD-friendly visual prompt: конкретные видимые признаки и предметы, не психологическая или литературная оценка.',
    'appearance: телосложение, рост, волосы, глаза, кожа, лицо, шрамы, татуировки, осанка — конкретика, не оценки. Возраст пиши только в поле age.',
    'clothing: конкретная одежда, обувь, аксессуары, цвет, материал, степень износа.',
    'Атрибуты (T1) — ОБЪЕКТИВНЫЕ факты о самом персонаже. Мнения этого персонажа о ДРУГИХ сюда не пиши.',
    'fieldVisibility — видимость ОТДЕЛЬНЫХ полей: {"ключ":"private"} для секретов (цели, страхи, тайны), которые другие персонажи не знают, пока не узнают по сюжету.',
    'agent — оркестрационные ручки персонажа-агента (НЕ характер): enabled, displayName, initiative (low|med|high), voice (terse|natural|verbose), goals (построчно), boundaries (построчно). Не путай с атрибутами карточки.',
    'НЕ предлагай ключ "summary" — короткая сводка сущности не редактируется этой операцией.',
    'Если инструкция не даёт оснований что-либо менять — верни пустые attributes ({}) без выдумывания правок.',
    'Активные поля профиля и правила заполнения:',
    fieldsBlock,
  ].join('\n');
}

function buildEntityPatchUserPrompt(input: {
  readonly entity: StoryEntityRow;
  readonly recallText: string;
  readonly targetInstruction: string;
}): string {
  const attributes = decodeJson<Record<string, unknown>>(input.entity.attributes_json);

  return [
    'Текущая карточка сущности:',
    JSON.stringify(
      {
        name: input.entity.label,
        description: attributes?.description ?? '',
        importance: attributes?.importance ?? '',
        visibility: input.entity.visibility,
        attributes: attributes ?? {},
      },
      null,
      2,
    ),
    '',
    '[Найденный контекст]',
    input.recallText,
    '',
    '[Инструкция]',
    input.targetInstruction,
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Best-effort санитайзер ДО Zod: значения attributes-примитивы → String(value); вложенные объекты
// отбрасываются; ключи, которых нет среди полей вида ∪ {name, description}, отбрасываются молча
// (лог не нужен — это защита от галлюцинированных ключей, а не диагностируемая ошибка).
function sanitizeCopilotEntityPatchDraft(raw: unknown, allowedKeys: ReadonlySet<string>): unknown {
  if (!isRecord(raw)) {
    return raw;
  }

  const attributes = sanitizeAttributesRecord(raw.attributes, allowedKeys);
  const fieldVisibility = sanitizeVisibilityRecord(raw.fieldVisibility, allowedKeys);
  const agent = isRecord(raw.agent) ? raw.agent : undefined;

  return {
    ...(attributes === undefined ? {} : { attributes }),
    ...(typeof raw.visibility === 'string' ? { visibility: raw.visibility } : {}),
    ...(fieldVisibility === undefined ? {} : { fieldVisibility }),
    ...(agent === undefined ? {} : { agent }),
  };
}

function sanitizeAttributesRecord(
  value: unknown,
  allowedKeys: ReadonlySet<string>,
): Record<string, string> | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  const result: Record<string, string> = {};

  for (const [key, entry] of Object.entries(value)) {
    if (!allowedKeys.has(key) || isRecord(entry) || Array.isArray(entry)) {
      continue;
    }

    result[key] = String(entry);
  }

  return result;
}

function sanitizeVisibilityRecord(
  value: unknown,
  allowedKeys: ReadonlySet<string>,
): Record<string, string> | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  const result: Record<string, string> = {};

  for (const [key, entry] of Object.entries(value)) {
    if (allowedKeys.has(key) && (entry === 'public' || entry === 'private')) {
      result[key] = entry;
    }
  }

  return result;
}

// Маппинг черновика в payload: description сущности живёт в attributes.description (не отдельной
// колонкой) — summary остаётся undefined намеренно (эта операция её не предлагает, см. промпт).
// Экспортируется — audit-fill.ts мапит тем же черновиком свой item чек-листа, не копируя логику.
export function mapEntityPatchDraftToPayload(
  entity: StoryEntityRow,
  draft: CopilotEntityPatchDraft,
): CopilotEntityPatchPayload {
  const hasAttributes = draft.attributes !== undefined && Object.keys(draft.attributes).length > 0;
  const hasAgent = draft.agent !== undefined && Object.keys(draft.agent).length > 0;
  const hasFieldVisibility =
    draft.fieldVisibility !== undefined && Object.keys(draft.fieldVisibility).length > 0;

  // Патч из ОДНОЙ смены видимости полей («сделай цели секретными») — тоже валидная правка.
  if (!hasAttributes && draft.visibility === undefined && !hasAgent && !hasFieldVisibility) {
    throw new CopilotOperationError('Модель не предложила изменений.');
  }

  return copilotEntityPatchPayloadSchema.parse({
    entityId: entity.id,
    ...(hasAttributes ? { attributes: draft.attributes } : {}),
    ...(draft.visibility === undefined ? {} : { visibility: draft.visibility }),
    ...(draft.fieldVisibility === undefined
      ? {}
      : { attributeVisibility: draft.fieldVisibility }),
    ...(hasAgent ? { agent: draft.agent } : {}),
  });
}

export function describeCopilotEntityPatchKeys(draft: CopilotEntityPatchDraft): string {
  const keys = [
    ...Object.keys(draft.attributes ?? {}),
    ...Object.keys(draft.fieldVisibility ?? {}).map((key) => `видимость ${key}`),
    ...(draft.visibility === undefined ? [] : ['visibility']),
    ...(draft.agent === undefined ? [] : ['agent']),
  ];

  return keys.length === 0 ? '(без изменений)' : keys.join(', ');
}
