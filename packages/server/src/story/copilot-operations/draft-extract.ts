import { z } from 'zod';
import { decodeJson } from '@main/db/json';
import type { JsonValue } from '@main/db/schema';
import { copilotEntityCreatePayloadSchema, type CopilotEntityCreatePayload } from '@shared/story-copilot';
import { storyEntityKindIdSchema } from '@shared/story-codex';
import { storyProjectDraftSettingsSchema } from '@shared/story-settings';
import { resolveCopilotEntityRef, type CopilotDirectoryEntry } from '../copilot-project-snapshot';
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
const COPILOT_DRAFT_EXTRACT_MAX_ENTITIES = 12;
const COPILOT_DRAFT_EXTRACT_MAX_RELATIONS_PER_ENTITY = 10;
const COPILOT_DRAFT_EXTRACT_DRAFT_CHAR_LIMIT_ENTITIES = 24_000;
const COPILOT_DRAFT_EXTRACT_DRAFT_CHAR_LIMIT_RELATIONS = 8_000;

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
    targetEntityId: z.string().trim().min(1).max(160),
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

export async function runDraftExtractOperation(
  ctx: CopilotOperationContext,
): Promise<CopilotOperationResult> {
  const draftMarkdown = readDraftMarkdown(ctx.project.settings_json);

  if (draftMarkdown.trim().length === 0) {
    throw new CopilotOperationError('Черновик пуст — извлекать нечего.');
  }

  const fieldKeysByKind = await loadDraftExtractProfileFieldKeys(ctx);
  const entityDrafts = await runDraftExtractEntitiesStage(ctx, draftMarkdown, fieldKeysByKind);
  const dedupedDrafts = dedupeEntityDrafts(entityDrafts, ctx.snapshot.entityDirectory);

  if (dedupedDrafts.length === 0) {
    throw new CopilotOperationError('Новых сущностей в черновике не нашлось.');
  }

  let relationsBySourceName: ReadonlyMap<
    string,
    { readonly targetEntityId: string; readonly relationType: string }[]
  > = new Map();

  if (ctx.snapshot.entityDirectory.length > 0) {
    try {
      relationsBySourceName = await runDraftExtractRelationsStage(ctx, draftMarkdown, dedupedDrafts);
    } catch (error) {
      if (!(error instanceof CopilotOperationError)) {
        throw error;
      }
      // Связи — необязательное дополнение к извлечённым сущностям: полный провал стадии связей не
      // должен терять всё извлечение. Деградируем в «без связей»; попытки стадии уже сняты в трассу.
    }
  }

  const payloads = dedupedDrafts.map((draft) => {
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
  const names = dedupedDrafts.map((draft) => draft.name).join(', ');

  return {
    kind: 'entity.create',
    payload: firstPayload,
    summaryText: `Извлёк из черновика ${dedupedDrafts.length} сущностей: ${names}`,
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

// Виды, которые извлекает draft.extract (тот же список, что в системном промпте стадии сущностей).
const DRAFT_EXTRACT_KIND_IDS = ['character', 'location', 'faction', 'item'] as const;

// Активные ключи полей per-вид: питают и подсказку ключей в промпте стадии сущностей, и
// алиас-перекладку вольных LLM-ключей при сборке payload'ов (extracted-attributes.ts).
async function loadDraftExtractProfileFieldKeys(
  ctx: CopilotOperationContext,
): Promise<ReadonlyMap<string, readonly string[]>> {
  const entries = await Promise.all(
    DRAFT_EXTRACT_KIND_IDS.map(async (kindId) => {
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
  draftMarkdown: string,
  fieldKeysByKind: ReadonlyMap<string, readonly string[]>,
): Promise<readonly CopilotDraftExtractEntityDraft[]> {
  // Подсказка ключей (атрибуты-сироты, 2026-07-05): модель пишет вольные ключи attributes, которых
  // нет среди полей профиля — такие значения падают в «Прочее» вики приватными сиротами вместо
  // нормальных полей. Список активных ключей per-вид в промпте мягко направляет извлечение в поля
  // БЕЗ жёсткого фильтра (несовпавший ключ не выбрасывается — данные дороже чистоты).
  const fieldKeysHint = [...fieldKeysByKind.entries()]
    .filter(([, keys]) => keys.length > 0)
    .map(([kindId, keys]) => `${kindId}: ${keys.join(', ')}`)
    .join('\n');

  const messages = [
    { role: 'system' as const, content: buildDraftExtractEntitiesSystemPrompt(fieldKeysHint) },
    {
      role: 'user' as const,
      content: [
        'Директория проекта (не дублируй уже существующее):',
        formatDirectoryForPrompt(ctx.snapshot.entityDirectory),
        '',
        'Черновик истории:',
        truncateText(draftMarkdown, COPILOT_DRAFT_EXTRACT_DRAFT_CHAR_LIMIT_ENTITIES),
        '',
        '[Инструкция]',
        ctx.instruction,
      ].join('\n'),
    },
  ];

  ctx.emitProgress?.('Стадия 1/2: сущности');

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
// отбрасываем) и между собой (повторное имя в ответе модели — оставляем первое вхождение). Кап 12
// применяется здесь ЕЩЁ РАЗ на выходе (санитайзер уже режет входной массив, но дедуп мог быть не
// нужен — на всякий случай не полагаемся на порядок операций).
function dedupeEntityDrafts(
  drafts: readonly CopilotDraftExtractEntityDraft[],
  directory: readonly CopilotDirectoryEntry[],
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

    seenNames.add(normalizedName);
    result.push({
      kindId: normalizeKindId(draft.kindId),
      name: draft.name,
      ...(draft.summary === undefined ? {} : { summary: draft.summary }),
      attributes: draft.attributes ?? {},
    });

    if (result.length >= COPILOT_DRAFT_EXTRACT_MAX_ENTITIES) {
      break;
    }
  }

  return result;
}

async function runDraftExtractRelationsStage(
  ctx: CopilotOperationContext,
  draftMarkdown: string,
  entityDrafts: readonly CopilotDraftExtractResolvedEntityDraft[],
): Promise<ReadonlyMap<string, { readonly targetEntityId: string; readonly relationType: string }[]>> {
  const messages = [
    { role: 'system' as const, content: buildDraftExtractRelationsSystemPrompt() },
    {
      role: 'user' as const,
      content: [
        'Новые сущности (ещё не в директории):',
        formatNewEntitiesForPrompt(entityDrafts),
        '',
        'Директория проекта (targetEntityId — ТОЛЬКО отсюда):',
        formatDirectoryForPrompt(ctx.snapshot.entityDirectory),
        '',
        'Черновик истории (выжимка):',
        truncateText(draftMarkdown, COPILOT_DRAFT_EXTRACT_DRAFT_CHAR_LIMIT_RELATIONS),
      ].join('\n'),
    },
  ];

  ctx.emitProgress?.('Стадия 2/2: связи');

  const draft = await completeCopilotStageJson({
    call: ctx.call,
    messages,
    schema: copilotDraftExtractRelationsDraftSchema,
    sanitize: sanitizeCopilotDraftExtractRelationsDraft,
    preprocessRaw: fixCopilotJsonSemicolons,
    ...(ctx.captureTrace === undefined ? {} : { captureTrace: ctx.captureTrace }),
    ...(ctx.signal === undefined ? {} : { signal: ctx.signal }),
    retryHint: COPILOT_DRAFT_EXTRACT_RELATIONS_RETRY_HINT,
  });

  const bySourceName = new Map<string, { readonly targetEntityId: string; readonly relationType: string }[]>();

  for (const relation of draft.relations) {
    // Нерезолвнутая цель ИЛИ цель среди только что извлечённых новых сущностей — отбрасываем: связи
    // новых-с-новыми в v1 не поддерживаются (targetEntityId должен существовать на момент apply,
    // а новая сущность ещё не создана и своего id не имеет).
    const target = resolveCopilotEntityRef(ctx.snapshot.entityDirectory, relation.targetEntityId);

    if (target === null) {
      continue;
    }

    const normalizedSource = normalizeEntityName(relation.sourceName);
    const existing = bySourceName.get(normalizedSource) ?? [];

    if (existing.length >= COPILOT_DRAFT_EXTRACT_MAX_RELATIONS_PER_ENTITY) {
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

function buildDraftExtractEntitiesSystemPrompt(fieldKeysHint: string): string {
  return [
    'Ты исполнитель операции «извлечь сущности из черновика» интерактивной истории.',
    'Извлеки из черновика ключевые СУЩНОСТИ, которых ещё нет в директории проекта.',
    'Верни строго JSON без markdown:',
    '{"entities":[{"kindId":"character|location|faction|item","name":"...","summary":"1-2 предложения","attributes":{"description":"...", ...}}]}',
    '0-12 сущностей. Не включай то, что уже есть в директории проекта ниже (по имени или по смыслу).',
    'kindId — вид сущности: character (персонаж), location (локация), faction (группа/гильдия), item (предмет).',
    'attributes — плоский объект ключ→строка, служебный ключ "description" — текстовое описание.',
    'Поля пиши compact tag-list через "; ", кроме description, где допустима короткая проза.',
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
    '{"relations":[{"sourceName":"имя новой сущности","targetEntityId":"<id ИЗ ДИРЕКТОРИИ>","relationType":"..."}]}',
    '0-20 связей суммарно. targetEntityId — ТОЛЬКО id из директории проекта, не выдумывай новые и не ссылайся на другие новые сущности.',
  ].join('\n');
}

function formatDirectoryForPrompt(directory: readonly CopilotDirectoryEntry[]): string {
  if (directory.length === 0) {
    return 'Сущностей пока нет.';
  }

  return directory
    .map((entry) => `${entry.id} | ${entry.label} | ${entry.kindId} | ${entry.summary}`)
    .join('\n');
}

function formatNewEntitiesForPrompt(entities: readonly CopilotDraftExtractResolvedEntityDraft[]): string {
  return entities.map((entity) => `${entity.name} | ${entity.kindId} | ${entity.summary ?? ''}`).join('\n');
}

function normalizeKindId(value: string | undefined): CopilotEntityCreatePayload['kindId'] {
  const parsed = storyEntityKindIdSchema.safeParse(value);

  return parsed.success ? parsed.data : 'character';
}

function normalizeEntityName(value: string): string {
  return value.trim().toLocaleLowerCase('ru');
}

function truncateText(value: string, maxLength: number): string {
  return value.length > maxLength ? `${value.slice(0, maxLength)}\n\n[черновик обрезан]` : value;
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
    .filter((relation) => typeof relation.sourceName === 'string' && typeof relation.targetEntityId === 'string')
    .map((relation) => ({
      sourceName: relation.sourceName,
      targetEntityId: relation.targetEntityId,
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
