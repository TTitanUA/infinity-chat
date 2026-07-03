import type { StoryReadinessChecklistItem } from '@main/story/story-readiness-checklist';
import { resolveCopilotEntityRef } from '../copilot-project-snapshot';
import {
  describeCopilotEntityPatchKeys,
  generateCopilotEntityPatchDraft,
  mapEntityPatchDraftToPayload,
} from './entity-patch';
import { CopilotOperationError, type CopilotOperationContext, type CopilotOperationResult } from './types';

/**
 * Операция «заполнить пропуски» (Ф5): берёт ПЕРВЫЙ подходящий пункт чек-листа готовности
 * (buildStoryReadinessChecklist уже сортирует пункты по приоритету правил — см.
 * story-readiness-checklist.ts) и запускает ту же стадию генерации патча, что и entity.patch —
 * только с целевой инструкцией, вычисленной из вида пропуска, а не с исходной ctx.instruction.
 * Переиспользует generateCopilotEntityPatchDraft/mapEntityPatchDraftToPayload из entity-patch.ts,
 * чтобы не копировать системный промпт/санитайзер/маппинг для второй операции.
 */

// Пропуски, которые эта операция умеет заполнять именно ПРАВКОЙ карточки (остальные kind'ы чек-
// листа — сцена/ревью/черновик — не сущностные патчи и сюда не относятся).
const COPILOT_AUDIT_FILLABLE_KINDS = new Set<StoryReadinessChecklistItem['kind']>([
  'entity-missing-fields',
  'agent-without-goals',
]);

export async function runAuditFillOperation(
  ctx: CopilotOperationContext,
): Promise<CopilotOperationResult> {
  const candidates = ctx.snapshot.checklist.filter((item) => COPILOT_AUDIT_FILLABLE_KINDS.has(item.kind));
  const targeted = filterByTargetEntity(candidates, ctx);

  const item = targeted[0];

  if (item === undefined || item.target.type !== 'entity') {
    throw new CopilotOperationError('В чек-листе нет пропусков, которые я умею заполнять.');
  }

  const targetEntityId = item.target.id;
  const entities = await ctx.repositories.storyCodex.listEntities({ projectId: ctx.project.id });
  const entity = entities.find((row) => row.id === targetEntityId);

  if (entity === undefined) {
    throw new CopilotOperationError('В чек-листе нет пропусков, которые я умею заполнять.');
  }

  const targetInstruction = buildTargetInstruction(item, ctx.instruction);
  const draft = await generateCopilotEntityPatchDraft(ctx, entity, targetInstruction);
  const payload = mapEntityPatchDraftToPayload(entity, draft);

  return {
    kind: 'entity.patch',
    payload,
    summaryText: `Предлагаю заполнить пропуски «${entity.label}»: ${describeCopilotEntityPatchKeys(draft)}`,
  };
}

// Если диспетчер указал targetEntityId — фильтруем кандидатов чек-листа по резолвнутой сущности
// (ref может быть id/refSlug/именем — резолвим тем же хелпером, что и остальные операции).
function filterByTargetEntity(
  candidates: readonly StoryReadinessChecklistItem[],
  ctx: CopilotOperationContext,
): readonly StoryReadinessChecklistItem[] {
  if (ctx.targetEntityId === undefined) {
    return candidates;
  }

  const resolved = resolveCopilotEntityRef(ctx.snapshot.entityDirectory, ctx.targetEntityId);

  if (resolved === null) {
    return [];
  }

  return candidates.filter((item) => item.target.type === 'entity' && item.target.id === resolved.id);
}

function buildTargetInstruction(item: StoryReadinessChecklistItem, authorInstruction: string): string {
  const goalHint =
    item.kind === 'agent-without-goals'
      ? 'Заполни ТОЛЬКО секцию agent: goals (2-4 короткие цели) и, если уместно, boundaries (0-3 ограничения). Не трогай остальные атрибуты карточки.'
      : `Заполни пустые поля: ${item.description}`;

  return [goalHint, `Пожелание автора: ${authorInstruction}`].join(' ');
}
