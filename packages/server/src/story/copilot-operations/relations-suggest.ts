import { z } from 'zod';
import { decodeJson } from '@main/db/json';
import { copilotRelationCreatePayloadSchema, type CopilotRelationCreatePayload } from '@shared/story-copilot';
import {
  COPILOT_DIRECTORY_LIMIT,
  copilotResolutionDirectory,
  resolveCopilotEntityRef,
  type CopilotDirectoryEntry,
} from '../copilot-project-snapshot';
import { isStoryThemeEntityKindId } from '../story-runtime-context';
import { indexExistingRelationTriples, resolveAndDedupeRelations } from './relations-extract';
import {
  completeCopilotStageJson,
  CopilotOperationError,
  fixCopilotJsonSemicolons,
  type CopilotOperationContext,
  type CopilotOperationResult,
} from './types';

/**
 * Операция «заполнить связи ОТКРЫТОЙ сущности ИЗ МИРА» (матрица заполнения карточки, #4). В отличие
 * от relations.extract (читает ЧЕРНОВИК) — выводит связи из уже существующих ДАННЫХ МИРА: карточки
 * самой сущности, директории прочих сущностей и найденного RAG-контекста. Обе стороны — существующие
 * сущности (резолв по имени); одна сторона — открытая карточка. Одна LLM-стадия (без пер-связной
 * стадии деталей — вывод из мира спекулятивнее, summary модель кладёт сразу, если уверена). Дедуп
 * против уже имеющихся связей БД. Двойник relations.extract «из мира» вместо «из черновика».
 */

const COPILOT_RELATIONS_SUGGEST_RETRY_HINT =
  'Прошлый ответ не распарсился. Верни строго валидный JSON по схеме без markdown и пояснений. Пары ключ-значение внутри объектов разделяй ЗАПЯТЫМИ, не точками с запятой.';
const COPILOT_RELATIONS_SUGGEST_MAX = 12;

const copilotRelationsSuggestRelationSchema = z
  .object({
    sourceName: z.string().trim().min(1).max(300),
    targetName: z.string().trim().min(1).max(300),
    relationType: z.string().trim().max(160).optional(),
    summary: z.string().trim().max(500).optional(),
  })
  .strict();

const copilotRelationsSuggestDraftSchema = z
  .object({
    relations: z.array(copilotRelationsSuggestRelationSchema).max(COPILOT_RELATIONS_SUGGEST_MAX),
  })
  .strict();

export async function runRelationsSuggestOperation(
  ctx: CopilotOperationContext,
): Promise<CopilotOperationResult> {
  // resolutionDirectory — ПОЛНЫЙ пул (для фокуса/«других»/дедупа); promptDirectory — capped срез
  // только для промпта, чтобы не раздувать его на большом проекте.
  const resolutionDirectory = copilotResolutionDirectory(ctx.snapshot).filter(
    (entry) => !isStoryThemeEntityKindId(entry.kindId),
  );
  const promptDirectory = resolutionDirectory.slice(0, COPILOT_DIRECTORY_LIMIT);

  const targetRef = ctx.targetEntityId;
  if (targetRef === undefined) {
    throw new CopilotOperationError('Не указана сущность — открой карточку и повтори.');
  }

  const focusEntity = resolveCopilotEntityRef(resolutionDirectory, targetRef);
  if (focusEntity === null) {
    throw new CopilotOperationError(`Не удалось найти сущность «${targetRef}» в проекте.`);
  }

  // Нужен хотя бы один КОНТРАГЕНТ помимо самой сущности — иначе связывать не с кем.
  if (resolutionDirectory.filter((entry) => entry.id !== focusEntity.id).length === 0) {
    throw new CopilotOperationError(
      'В кодексе нет других сущностей, с которыми можно связать эту — сначала добавь их.',
    );
  }

  const focusCard = await loadFocusCard(ctx, focusEntity.id);
  const recall = await ctx.recall(`${focusEntity.name || focusEntity.label} связи отношения`);

  ctx.emitProgress?.(`Вывожу связи «${focusEntity.label}» из данных мира`);

  const draft = await completeCopilotStageJson({
    call: ctx.call,
    messages: [
      { role: 'system' as const, content: buildRelationsSuggestSystemPrompt(focusEntity) },
      {
        role: 'user' as const,
        content: [
          'Сущности кодекса (по имени):',
          formatDirectoryForPrompt(promptDirectory),
          '',
          `Карточка «${focusEntity.label}»:`,
          focusCard,
          '',
          '[Найденный контекст мира]',
          formatRecall(recall),
        ].join('\n'),
      },
    ],
    schema: copilotRelationsSuggestDraftSchema,
    sanitize: sanitizeCopilotRelationsSuggestDraft,
    preprocessRaw: fixCopilotJsonSemicolons,
    ...(ctx.captureTrace === undefined ? {} : { captureTrace: ctx.captureTrace }),
    ...(ctx.signal === undefined ? {} : { signal: ctx.signal }),
    retryHint: COPILOT_RELATIONS_SUGGEST_RETRY_HINT,
  });

  const existingRelations = await ctx.repositories.storyCodex.listRelations({ projectId: ctx.project.id });
  const existingTriples = indexExistingRelationTriples(existingRelations);

  // Переиспускаем резолв/дедуп relations.extract (имена→id, самосвязи/темы/дубли отброшены), затем —
  // как в #3 — оставляем ТОЛЬКО связи с участием открытой сущности.
  const resolved = resolveAndDedupeRelations(draft.relations, resolutionDirectory, existingTriples).filter(
    (relation) => relation.source.id === focusEntity.id || relation.target.id === focusEntity.id,
  );

  if (resolved.length === 0) {
    throw new CopilotOperationError(
      `Из данных мира не удалось вывести новых связей «${focusEntity.label}».`,
    );
  }

  // Сводки сопоставляем по паре имён (модель дала summary сразу; резолв их не переносит).
  const summaryByPair = new Map<string, string>();
  for (const relation of draft.relations) {
    if (relation.summary !== undefined && relation.summary.length > 0) {
      summaryByPair.set(pairKey(relation.sourceName, relation.targetName), relation.summary);
    }
  }

  const payloads = resolved.map((relation) => {
    const summary = summaryByPair.get(pairKey(relation.source.name, relation.target.name));

    return copilotRelationCreatePayloadSchema.parse({
      sourceEntityId: relation.source.id,
      targetEntityId: relation.target.id,
      relationType: relation.relationType,
      ...(summary === undefined ? {} : { summary }),
    });
  });

  const [firstPayload, ...restPayloads] = payloads as [
    CopilotRelationCreatePayload,
    ...CopilotRelationCreatePayload[],
  ];
  const list = resolved
    .map((relation) => `${relation.source.label} → ${relation.relationType} → ${relation.target.label}`)
    .join('; ');

  return {
    kind: 'relation.create',
    payload: firstPayload,
    summaryText: `Вывел из мира ${resolved.length} связей «${focusEntity.label}»: ${list.length > 300 ? `${list.slice(0, 300)}…` : list}`,
    ...(restPayloads.length === 0
      ? {}
      : { extraProposals: restPayloads.map((payload) => ({ kind: 'relation.create' as const, payload })) }),
  };
}

function buildRelationsSuggestSystemPrompt(focusEntity: CopilotDirectoryEntry): string {
  return [
    `Ты предлагаешь СВЯЗИ сущности «${focusEntity.name || focusEntity.label}» с УЖЕ СУЩЕСТВУЮЩИМИ сущностями кодекса, ОПИРАЯСЬ НА ДАННЫЕ МИРА (её карточку, директорию прочих сущностей и найденный контекст) — НЕ на черновик.`,
    'Каждая связь ОБЯЗАНА касаться этой сущности (она — source ИЛИ target). Вторая сторона — ТОЧНОЕ имя из директории (первый столбец), не выдумывай новых и не пиши id/UUID.',
    'Бери только ОБОСНОВАННОЕ данными мира (карточки других сущностей упоминают её; роли/принадлежности подразумевают отношение). Не выдумывай на пустом месте.',
    'relationType — на русском, направленный (от source к target). summary — 1 короткая фраза-обоснование из данных (необязательно).',
    'Верни строго JSON без markdown:',
    '{"relations":[{"sourceName":"...","targetName":"...","relationType":"...","summary":"..."}]}',
    '0-12 связей. Если обоснованных связей нет — верни {"relations":[]}.',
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

function formatDirectoryForPrompt(directory: readonly CopilotDirectoryEntry[]): string {
  if (directory.length === 0) {
    return 'Сущностей пока нет.';
  }

  return directory.map((entry) => `${entry.name} | ${entry.kindId} | ${entry.summary}`).join('\n');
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

function pairKey(sourceName: string, targetName: string): string {
  return `${sourceName.trim().toLocaleLowerCase('ru')}|${targetName.trim().toLocaleLowerCase('ru')}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeCopilotRelationsSuggestDraft(raw: unknown): unknown {
  if (!isRecord(raw) || !Array.isArray(raw.relations)) {
    return raw;
  }

  const relations = raw.relations
    .filter(isRecord)
    .filter((relation) => typeof relation.sourceName === 'string' && typeof relation.targetName === 'string')
    .map((relation) => ({
      sourceName: relation.sourceName,
      targetName: relation.targetName,
      ...(typeof relation.relationType === 'string' ? { relationType: relation.relationType } : {}),
      ...(typeof relation.summary === 'string' ? { summary: relation.summary } : {}),
    }))
    .slice(0, COPILOT_RELATIONS_SUGGEST_MAX);

  return { relations };
}
