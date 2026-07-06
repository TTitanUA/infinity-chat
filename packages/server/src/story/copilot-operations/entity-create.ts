import { z } from 'zod';
import type { StoryEntityKindId } from '@shared/story-codex';
import { copilotEntityCreatePayloadSchema } from '@shared/story-copilot';
import {
  formatStoryProfileFieldPromptBlock,
  type StoryProfilePromptJsonValue,
} from '@shared/story-profile-field-prompts';
import { decodeJson } from '@main/db/json';
import { resolveCopilotEntityRef, type CopilotDirectoryEntry } from '../copilot-project-snapshot';
import {
  buildStoryExtractedAttributeVisibility,
  remapStoryExtractedAttributeKeys,
} from './extracted-attributes';
import {
  completeCopilotStageJson,
  type CopilotOperationContext,
  type CopilotOperationResult,
} from './types';

/**
 * Операция «создать сущность» (Ф5). Две LLM-стадии, каждая — своя мини-задача (локальная модель
 * тянет короткие фокусированные промпты надёжнее одного большого): сначала карточка (имя + поля
 * вида), затем связи с существующими сущностями (пропускается, если директория проекта пуста).
 */

const COPILOT_ENTITY_CREATE_CARD_RETRY_HINT =
  'Прошлый ответ не распарсился. Верни строго валидный JSON по схеме без markdown и пояснений.';
const COPILOT_ENTITY_CREATE_RELATIONS_RETRY_HINT =
  'Прошлый ответ не распарсился. Верни строго валидный JSON по схеме без markdown и пояснений.';
const COPILOT_ENTITY_CREATE_MAX_RELATIONS = 10;

const copilotEntityCreateCardDraftSchema = z
  .object({
    name: z.string().trim().min(1).max(300),
    label: z.string().trim().min(1).max(300).optional(),
    summary: z.string().trim().max(500).optional(),
    attributes: z.record(z.string(), z.string()),
  })
  .strict();

type CopilotEntityCreateCardDraft = z.output<typeof copilotEntityCreateCardDraftSchema>;

const copilotEntityCreateRelationDraftSchema = z
  .object({
    // Локальная модель ссылается на цель ПО ИМЕНИ, не по UUID (id она копировать не умеет — плодит
    // один и тот же id на все связи). Резолвим имя в реальный id через resolveCopilotEntityRef.
    targetName: z.string().trim().min(1).max(300),
    relationType: z.string().trim().max(160).optional(),
  })
  .strict();

const copilotEntityCreateRelationsDraftSchema = z
  .object({
    relations: z.array(copilotEntityCreateRelationDraftSchema).max(COPILOT_ENTITY_CREATE_MAX_RELATIONS),
  })
  .strict();

export async function runEntityCreateOperation(
  ctx: CopilotOperationContext,
): Promise<CopilotOperationResult> {
  const kindId = ctx.kindId ?? 'character';

  const cardDraft = await runEntityCreateCardStage(ctx, kindId);
  const relations =
    ctx.snapshot.entityDirectory.length === 0
      ? []
      : await runEntityCreateRelationsStage(ctx, cardDraft);

  // Всё извлечённое моделью — private (см. extracted-attributes.ts, решение автора 2026-07-05):
  // атрибут видит своя сущность, остальные узнают через фантомов.
  const attributeVisibility = buildStoryExtractedAttributeVisibility(cardDraft.attributes);
  const payload = copilotEntityCreatePayloadSchema.parse({
    kindId,
    name: cardDraft.name,
    ...(cardDraft.label === undefined ? {} : { label: cardDraft.label }),
    ...(cardDraft.summary === undefined ? {} : { summary: cardDraft.summary }),
    attributes: cardDraft.attributes,
    ...(Object.keys(attributeVisibility).length === 0 ? {} : { attributeVisibility }),
    ...(relations.length === 0 ? {} : { relations }),
  });

  return {
    kind: 'entity.create',
    payload,
    summaryText: `Предлагаю создать ${kindId} «${cardDraft.name}»${relations.length > 0 ? `, связи: ${relations.length}` : ''}`,
  };
}

async function runEntityCreateCardStage(
  ctx: CopilotOperationContext,
  kindId: StoryEntityKindId,
): Promise<CopilotEntityCreateCardDraft> {
  const profileFields = await ctx.repositories.storyProfileFields.listFields({
    projectId: ctx.project.id,
    kindId,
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
  const recall = await ctx.recall(ctx.instruction);
  const allowedKeys = new Set([...profileFields.map((field) => field.key), 'description']);

  const messages = [
    { role: 'system' as const, content: buildEntityCreateCardSystemPrompt(kindId, fieldsBlock) },
    {
      role: 'user' as const,
      content: [
        '[Параметры и сущности проекта]',
        ctx.snapshot.storySettingsBlock,
        formatDirectoryForPrompt(ctx.snapshot.entityDirectory),
        '',
        '[Найденный контекст]',
        formatRecallText(recall),
        '',
        '[Инструкция]',
        ctx.instruction,
      ].join('\n'),
    },
  ];

  ctx.emitProgress?.('Стадия 1/2: карточка');

  return completeCopilotStageJson({
    call: ctx.call,
    messages,
    schema: copilotEntityCreateCardDraftSchema,
    sanitize: (raw) => sanitizeCopilotEntityCreateCardDraft(raw, allowedKeys),
    ...(ctx.captureTrace === undefined ? {} : { captureTrace: ctx.captureTrace }),
    ...(ctx.signal === undefined ? {} : { signal: ctx.signal }),
    retryHint: COPILOT_ENTITY_CREATE_CARD_RETRY_HINT,
  });
}

type CopilotEntityCreateRelation = { readonly targetEntityId: string; readonly relationType: string };

async function runEntityCreateRelationsStage(
  ctx: CopilotOperationContext,
  cardDraft: CopilotEntityCreateCardDraft,
): Promise<CopilotEntityCreateRelation[]> {
  const messages = [
    {
      role: 'system' as const,
      content: [
        'Ты исполнитель второй стадии операции «создать сущность» интерактивной истории.',
        'Выбери связи новой сущности с существующими. Верни строго JSON без markdown:',
        '{"relations":[{"targetName":"ТОЧНОЕ имя из директории","relationType":"..."}]}',
        '0-10 связей, пустой массив если связей нет.',
        'targetName — ТОЧНОЕ имя существующей сущности из директории ниже (первый столбец). Не выдумывай, не пиши id/UUID, не ссылайся на несуществующее.',
        'relationType пиши на русском языке проекта.',
      ].join('\n'),
    },
    {
      role: 'user' as const,
      content: [
        'Новая сущность (черновик):',
        JSON.stringify(cardDraft, null, 2),
        '',
        'Директория проекта:',
        formatDirectoryForPrompt(ctx.snapshot.entityDirectory),
        '',
        '[Инструкция]',
        ctx.instruction,
      ].join('\n'),
    },
  ];

  ctx.emitProgress?.('Стадия 2/2: связи');

  const draft = await completeCopilotStageJson({
    call: ctx.call,
    messages,
    schema: copilotEntityCreateRelationsDraftSchema,
    sanitize: sanitizeCopilotEntityCreateRelationsDraft,
    ...(ctx.captureTrace === undefined ? {} : { captureTrace: ctx.captureTrace }),
    ...(ctx.signal === undefined ? {} : { signal: ctx.signal }),
    retryHint: COPILOT_ENTITY_CREATE_RELATIONS_RETRY_HINT,
  });

  const resolved: { targetEntityId: string; relationType: string }[] = [];

  for (const relation of draft.relations) {
    const target = resolveCopilotEntityRef(ctx.snapshot.entityDirectory, relation.targetName);

    if (target === null) {
      // Нерезолвнутая связь выбрасывается молча — не retry: связи необязательны, важнее не сорвать
      // всю операцию из-за одной неверной ссылки на несуществующую сущность.
      continue;
    }

    resolved.push({
      targetEntityId: target.id,
      relationType: relation.relationType && relation.relationType.length > 0 ? relation.relationType : 'связан с',
    });
  }

  // Самоссылка невозможна структурно: новая сущность ещё не существует на момент этой стадии
  // (id появится только при applyEntityCreateProposal), поэтому среди резолвнутых директорийных
  // id её не может быть — отдельный фильтр не нужен.
  return resolved;
}

function buildEntityCreateCardSystemPrompt(kindId: string, fieldsBlock: string): string {
  return [
    `Ты исполнитель операции «создать сущность» интерактивной истории. Вид создаваемой сущности: ${kindId}.`,
    'Верни строго один JSON-объект без markdown и пояснений.',
    'Пример: {"name":"Марк","summary":"короткая выжимка","attributes":{"role":"торговец","description":"..."}}',
    'name — имя/название сущности (обязательно). label — отображаемая роль/титул, если отличается от имени (необязательно).',
    'summary — короткая (1-2 предложения) выжимка сущности для списков.',
    'attributes — плоский объект ключ→строка. Ключи — только из списка активных полей ниже, либо служебный ключ "description".',
    'Поля пиши compact tag-list через "; ", кроме description, где допустима короткая проза.',
    'ЯЗЫК ЗНАЧЕНИЙ — ТОЛЬКО РУССКИЙ: name, label, summary и все значения attributes пиши по-русски, ДАЖЕ если в запросе/черновике есть английские слова/термины — переводи их (НЕ "location; galaxy; space sector", а "локация; галактика; сектор космоса"). Латиницей оставляй ТОЛЬКО КЛЮЧИ attributes из списка активных полей — ключи не переводи и не подставляй в значения.',
    'appearance и clothing пиши как SD-friendly visual prompt: конкретные видимые признаки и предметы, не психологическая или литературная оценка.',
    'appearance: телосложение, рост, волосы, глаза, кожа, лицо, шрамы, татуировки, осанка — конкретика, не оценки. Возраст пиши только в поле age.',
    'clothing: конкретная одежда, обувь, аксессуары, цвет, материал, степень износа.',
    'Атрибуты (T1) — ОБЪЕКТИВНЫЕ факты о самой сущности. Мнения о других сюда не пиши.',
    'Активные поля профиля и правила заполнения:',
    fieldsBlock,
    '',
    'Повтор перед ответом: КЛЮЧИ attributes — латиницей как в списке; ВСЕ ЗНАЧЕНИЯ (name, label, summary, attributes) — на русском.',
  ].join('\n');
}

function formatDirectoryForPrompt(directory: readonly CopilotDirectoryEntry[]): string {
  if (directory.length === 0) {
    return 'Сущностей пока нет.';
  }

  // Имя-первым, БЕЗ UUID: локальная модель ссылается на цель по имени (id копировать не умеет).
  return directory
    .map((entry) => `${entry.label} | ${entry.kindId} | ${entry.summary}`)
    .join('\n');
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

// Санитайзер карточки: как в entity-patch — примитивы attributes → String(value), вложенные
// объекты отбрасываются, ключи ⊆ полей вида ∪ {description}. attributes.name удаляем отдельно —
// имя верхнеуровневое (CopilotEntityCreatePayload.name), дублирование в attributes запутывает
// applyEntityCreateProposal (см. copilot-service.ts — name всегда берётся из верхнего уровня).
// Перед allowlist-фильтром вольные ключи перекладываются алиасами в поля вида (goal→goals) —
// иначе значение с промахнувшимся ключом молча выбрасывалось бы вместе с данными.
function sanitizeCopilotEntityCreateCardDraft(raw: unknown, allowedKeys: ReadonlySet<string>): unknown {
  if (!isRecord(raw)) {
    return raw;
  }

  const attributesRaw = isRecord(raw.attributes) ? raw.attributes : {};
  const primitives: Record<string, string> = {};

  for (const [key, entry] of Object.entries(attributesRaw)) {
    if (key === 'name' || isRecord(entry) || Array.isArray(entry)) {
      continue;
    }

    primitives[key] = String(entry);
  }

  const remapped = remapStoryExtractedAttributeKeys({ attributes: primitives, fieldKeys: allowedKeys });
  const attributes: Record<string, string> = {};

  for (const [key, value] of Object.entries(remapped)) {
    if (!allowedKeys.has(key)) {
      continue;
    }

    attributes[key] = value;
  }

  // label поднимаем из attributes в верхнеуровневый лейбл (fieldsBlock показывает модели поле
  // «Метка», и она вправе положить его в attributes) — само поле хранится в entity.label, ключ
  // attributes.label остался бы невидимым мёртвым грузом. Верхнеуровневый raw.label приоритетнее.
  const { label: attributeLabel, ...bodyAttributes } = attributes;
  const liftedLabel =
    typeof raw.label === 'string' && raw.label.trim().length > 0
      ? raw.label
      : (attributeLabel?.trim().slice(0, 300) ?? '');

  return {
    ...(typeof raw.name === 'string' ? { name: raw.name } : {}),
    ...(liftedLabel.length === 0 ? {} : { label: liftedLabel }),
    ...(typeof raw.summary === 'string' ? { summary: raw.summary } : {}),
    attributes: bodyAttributes,
  };
}

function sanitizeCopilotEntityCreateRelationsDraft(raw: unknown): unknown {
  if (!isRecord(raw) || !Array.isArray(raw.relations)) {
    return { relations: [] };
  }

  const relations = raw.relations
    .filter(isRecord)
    .filter((relation) => typeof relation.targetName === 'string')
    .map((relation) => ({
      targetName: relation.targetName,
      ...(typeof relation.relationType === 'string' ? { relationType: relation.relationType } : {}),
    }))
    // Излишек связей срезаем до капа сами: иначе .max(10) схемы отбраковал бы ВЕСЬ ответ и сжёг
    // попытку retry из-за одной лишней связи.
    .slice(0, COPILOT_ENTITY_CREATE_MAX_RELATIONS);

  return { relations };
}
