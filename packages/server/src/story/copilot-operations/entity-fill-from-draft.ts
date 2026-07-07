import { decodeJson } from '@main/db/json';
import type { StoryEntityRow } from '@main/db/schema';
import { copilotEntityPatchPayloadSchema } from '@shared/story-copilot';
import { resolveCopilotTargetEntity } from '../copilot-project-snapshot';
import { chunkDraftMarkdown } from './draft-chunking';
import {
  COPILOT_DRAFT_EXTRACT_CHUNK_CHARS,
  loadDraftExtractProfileFields,
  readDraftMarkdown,
  resolveDraftExtractInventMode,
  runDraftExtractEntityFillStage,
} from './draft-extract';
import {
  buildStoryExtractedAttributeVisibility,
  remapStoryExtractedAttributeKeys,
} from './extracted-attributes';
import { CopilotOperationError, type CopilotOperationContext, type CopilotOperationResult } from './types';

/**
 * Операция «заполнить поля ОТКРЫТОЙ сущности из черновика» (матрица заполнения карточки, #2). В
 * отличие от draft.extract (создаёт НОВЫЕ сущности пачкой) — целится в ОДНУ уже существующую сущность
 * (открытая карточка → targetEntityId авто-таргетом на surface entity) и возвращает entity.patch, а не
 * entity.create. Заполняет ТОЛЬКО пустые поля («чего не хватает»); при явной просьбе автора («придумай
 * данные») недостающее ДОМЫСЛИВАЕТСЯ (тот же режим, что B2 в draft.extract — переиспользуем стадию
 * fill целиком). Раньше «заполни поля из черновика» на карточке улетало в audit.fill (пропуски
 * чек-листа из мира, НЕ из черновика) → «в чек-листе нет пропусков».
 */
export async function runEntityFillFromDraftOperation(
  ctx: CopilotOperationContext,
): Promise<CopilotOperationResult> {
  const entity = await resolveTargetEntity(ctx);

  const draftMarkdown = readDraftMarkdown(ctx.project.settings_json);

  if (draftMarkdown.trim().length === 0) {
    throw new CopilotOperationError('Черновик пуст — заполнять из него нечего.');
  }

  const fieldsByKind = await loadDraftExtractProfileFields(ctx, [entity.kind_id]);
  const fields = fieldsByKind.get(entity.kind_id) ?? [];

  // Заполняем только ПУСТЫЕ поля-АТРИБУТЫ («чего не хватает») — уже заполненное не перетираем; label
  // (entity.label) и name (идентичность) этой операцией не трогаем.
  const currentAttributes = decodeJson<Record<string, unknown>>(entity.attributes_json) ?? {};
  const emptyFieldKeys = new Set(
    fields
      .filter((field) => field.storage_path.startsWith('attributes.') && field.key !== 'name')
      .map((field) => field.key)
      .filter((key) => {
        const value = currentAttributes[key];

        return typeof value !== 'string' || value.trim().length === 0;
      }),
  );

  if (emptyFieldKeys.size === 0) {
    throw new CopilotOperationError('Все поля этой сущности уже заполнены — заполнять нечего.');
  }

  const inventMissing = resolveDraftExtractInventMode(ctx.userMessage, ctx.instruction);
  const chunking = chunkDraftMarkdown(draftMarkdown, { maxChars: COPILOT_DRAFT_EXTRACT_CHUNK_CHARS });

  ctx.emitProgress?.(`Заполняю поля «${entity.label}» из черновика`);

  const entityName =
    (typeof currentAttributes.name === 'string' && currentAttributes.name.trim().length > 0
      ? currentAttributes.name.trim()
      : entity.label) || entity.label;

  // Переиспользуем стадию fill draft.extract целиком (сфокусированный per-entity промпт + режим
  // домысла). Ей нужен «черновик сущности» {kindId, name} — собираем из реальной сущности.
  const filled = await runDraftExtractEntityFillStage(
    ctx,
    { kindId: entity.kind_id, name: entityName },
    fieldsByKind,
    chunking.chunks,
    inventMissing,
  );

  // Алиасы вольных ключей → активные поля своего вида; затем оставляем ТОЛЬКО пустые поля-атрибуты
  // (label/name уже исключены из emptyFieldKeys, поэтому фильтр их не пропустит).
  const remapped = remapStoryExtractedAttributeKeys({ attributes: filled, fieldKeys: emptyFieldKeys });
  const attributes: Record<string, string> = {};
  for (const [key, value] of Object.entries(remapped)) {
    if (emptyFieldKeys.has(key) && value.trim().length > 0) {
      attributes[key] = value;
    }
  }

  if (Object.keys(attributes).length === 0) {
    throw new CopilotOperationError('Из черновика не удалось собрать значения для пустых полей.');
  }

  // Извлечённое из черновика приватно (та же политика, что draft.extract — решение автора 2026-07-05):
  // автор откроет по полю то, что решит показать. Наблюдаемые поля всё равно public по default_visibility
  // самого поля — здесь пробрасываем private-оверрайд поверх, как и entity.create/draft.extract.
  const attributeVisibility = buildStoryExtractedAttributeVisibility(attributes);

  const payload = copilotEntityPatchPayloadSchema.parse({
    entityId: entity.id,
    attributes,
    ...(Object.keys(attributeVisibility).length === 0 ? {} : { attributeVisibility }),
  });

  return {
    kind: 'entity.patch',
    payload,
    summaryText: `Заполнил из черновика ${Object.keys(attributes).length} пол(-я/-ей) «${entity.label}»: ${Object.keys(attributes).join(', ')}`,
  };
}

async function resolveTargetEntity(ctx: CopilotOperationContext): Promise<StoryEntityRow> {
  const targetRef = ctx.targetEntityId;

  if (targetRef === undefined) {
    throw new CopilotOperationError('Не указана сущность — открой карточку и повтори.');
  }

  // Резолвим по ПОЛНОМУ пулу — иначе на большом проекте вытесненная из capped entityDirectory
  // сущность «не находится», хотя карточка открыта.
  const resolved = resolveCopilotTargetEntity(ctx.snapshot, targetRef);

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
