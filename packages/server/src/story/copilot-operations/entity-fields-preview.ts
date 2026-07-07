import { decodeJson } from '@main/db/json';
import type { StoryEntityRow } from '@main/db/schema';
import { resolveCopilotTargetEntity } from '../copilot-project-snapshot';
import { CopilotOperationError, type CopilotOperationContext, type CopilotOperationResult } from './types';

/**
 * Операция «показать поля, которые можно заполнить» (матрица заполнения карточки, #1). Детерминированный
 * dry-run БЕЗ вызова модели: перечисляет активные поля профиля ОТКРЫТОЙ сущности (label + описание) с
 * пометкой заполнено/пусто. Возвращает reply-результат (без предложений — см. CopilotOperationReplyResult).
 * Раньше «покажи атрибуты, которые можешь заполнить» уходило в вольный reply диспетчера.
 */
export async function runEntityFieldsPreviewOperation(
  ctx: CopilotOperationContext,
): Promise<CopilotOperationResult> {
  const entity = await resolveTargetEntity(ctx);

  const fields = await ctx.repositories.storyProfileFields.listFields({
    projectId: ctx.project.id,
    kindId: entity.kind_id,
  });

  // Только НАПОЛНЯЕМЫЕ поля: системные label/name — часть шапки, не «атрибуты для заполнения».
  const fillable = fields.filter(
    (field) => field.is_enabled && field.storage_path.startsWith('attributes.') && field.key !== 'name',
  );

  if (fillable.length === 0) {
    return { reply: `У «${entity.label}» нет активных полей профиля для заполнения.` };
  }

  const attributes = decodeJson<Record<string, unknown>>(entity.attributes_json) ?? {};
  const lines = fillable.map((field) => {
    const value = attributes[field.key];
    const filled = typeof value === 'string' && value.trim().length > 0;
    const status = filled ? '✓ заполнено' : '· пусто';
    const description = field.description.trim();

    return `- ${field.label} (${field.key}) — ${status}${description.length > 0 ? `: ${description}` : ''}`;
  });
  const emptyCount = fillable.filter((field) => {
    const value = attributes[field.key];

    return typeof value !== 'string' || value.trim().length === 0;
  }).length;

  return {
    reply: [
      `Поля «${entity.label}», которые я могу заполнить (${fillable.length}, пустых ${emptyCount}):`,
      ...lines,
      '',
      'Скажи «Заполни поля из черновика, чего не хватает — придумай», чтобы я собрал недостающее из черновика (и домыслил, где данных нет), или «Заполни поля» — чтобы вывести из мира истории.',
    ].join('\n'),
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
