import { z } from 'zod';
import { jsonValueSchema } from './ipc/json';
import { storyEntityKindIdSchema } from './story-codex';
import { storyInitiativeScaleSchema, storyVoiceScaleSchema } from './story-character-agents';

const trimmedStringSchema = z.string().trim();
const storyIdSchema = trimmedStringSchema.min(1).max(160);
const isoTimestampSchema = trimmedStringSchema.min(1);

// Соавтор Ф4 (хранение, без LLM) + Ф5 (диспетчер/операции): треды — существующие sessions с
// settings_json.kind = 'copilot-thread'; предложения — типизированные payload'ы, применяемые
// серверными кодекс-сервисами. Ф5 добавляет 'scene.propose' (черновик сцены) и секцию `agent`
// в патч сущности, плюс схему решения диспетчера (reply | operation).

export const copilotProposalKindSchema = z.enum(['entity.patch', 'entity.create', 'scene.propose']);

// Ф5: секция агента персонажа в патче — те же оркестрационные ручки, что и
// storyCharacterAgentConfigSchema (@shared/story-character-agents.ts), но целиком опциональные:
// диспетчер/операция предлагают только то, что реально меняют, остальное сервер не трогает.
export const copilotEntityPatchAgentPayloadSchema = z
  .object({
    enabled: z.boolean().optional(),
    displayName: trimmedStringSchema.max(120).optional(),
    initiative: storyInitiativeScaleSchema.optional(),
    voice: storyVoiceScaleSchema.optional(),
    goals: z.array(trimmedStringSchema.max(500)).max(20).optional(),
    boundaries: z.array(trimmedStringSchema.max(500)).max(20).optional(),
  })
  .strict();

export type CopilotEntityPatchAgentPayload = z.output<typeof copilotEntityPatchAgentPayloadSchema>;

// entityId обязателен, остальное — опциональный патч (сервер мержит attributes/attributeVisibility
// с текущим состоянием сущности — см. copilot-service.ts; storyCodex:updateEntity САМ не мержит).
export const copilotEntityPatchPayloadSchema = z
  .object({
    entityId: storyIdSchema,
    attributes: z.record(z.string(), z.string()).optional(),
    summary: trimmedStringSchema.max(5000).optional(),
    visibility: z.enum(['private', 'assistant-visible', 'user-visible']).optional(),
    attributeVisibility: z.record(z.string(), z.enum(['public', 'private'])).optional(),
    agent: copilotEntityPatchAgentPayloadSchema.optional(),
  })
  .strict();

const copilotEntityCreateRelationSchema = z
  .object({
    targetEntityId: storyIdSchema,
    relationType: trimmedStringSchema.min(1).max(160),
  })
  .strict();

export const copilotEntityCreatePayloadSchema = z
  .object({
    kindId: storyEntityKindIdSchema,
    name: trimmedStringSchema.min(1).max(300),
    label: trimmedStringSchema.min(1).max(300).optional(),
    summary: trimmedStringSchema.max(5000).optional(),
    attributes: z.record(z.string(), z.string()),
    relations: z.array(copilotEntityCreateRelationSchema).max(10).optional(),
  })
  .strict();

// Ф5: черновик новой сцены — участники/место/опенинг, которые автор может принять и сразу сыграть.
// locationEntityId — необязательная привязка к сущности-локации (текстовое location остаётся, если
// диспетчер не смог/не захотел резолвить конкретную сущность).
export const copilotSceneProposePayloadSchema = z
  .object({
    title: trimmedStringSchema.min(1).max(200),
    location: trimmedStringSchema.max(500).optional(),
    locationEntityId: storyIdSchema.optional(),
    participantEntityIds: z.array(storyIdSchema).min(1).max(12),
    openingSituation: trimmedStringSchema.min(1).max(5000),
  })
  .strict();

export type CopilotSceneProposePayload = z.output<typeof copilotSceneProposePayloadSchema>;

export const copilotProposalPayloadSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('entity.patch'), payload: copilotEntityPatchPayloadSchema }).strict(),
  z
    .object({ kind: z.literal('entity.create'), payload: copilotEntityCreatePayloadSchema })
    .strict(),
  z
    .object({ kind: z.literal('scene.propose'), payload: copilotSceneProposePayloadSchema })
    .strict(),
]);

export type CopilotProposalKind = z.output<typeof copilotProposalKindSchema>;
export type CopilotEntityPatchPayload = z.output<typeof copilotEntityPatchPayloadSchema>;
export type CopilotEntityCreatePayload = z.output<typeof copilotEntityCreatePayloadSchema>;
export type CopilotProposalPayload = z.output<typeof copilotProposalPayloadSchema>;

// Ф5: выход диспетчера соавтора — ровно одно из двух: обычный текстовый ответ, либо запуск типовой
// операции (исполнитель — отдельная LLM-стадия/стадии в copilot-operations/*). instruction —
// подробная инструкция исполнителю на русском (см. copilot-dispatcher.ts, системный промпт).
export const copilotOperationKindSchema = z.enum([
  'entity.patch',
  'entity.create',
  'audit.fill',
  'scene.propose',
]);

export type CopilotOperationKind = z.output<typeof copilotOperationKindSchema>;

export const copilotDispatcherDecisionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('reply'), text: trimmedStringSchema.min(1).max(4000) }).strict(),
  z
    .object({
      action: z.literal('operation'),
      operation: copilotOperationKindSchema,
      instruction: trimmedStringSchema.min(1).max(2000),
      // Для entity.patch / audit.fill — id (или refSlug/label — резолвится на сервере) целевой сущности.
      targetEntityId: storyIdSchema.optional(),
      // Для entity.create — вид создаваемой сущности.
      kindId: storyEntityKindIdSchema.optional(),
    })
    .strict(),
]);

export type CopilotDispatcherDecision = z.output<typeof copilotDispatcherDecisionSchema>;

// Провенанс живёт на строке предложения (кто породил: тред/операция/источник) — замена снесённой
// статусной модели сущностей (00docs/story-author-copilot-design.md, П5).
export const copilotProposalProvenanceSchema = z
  .object({
    source: trimmedStringSchema.min(1).max(120).optional(),
    operation: trimmedStringSchema.min(1).max(120).optional(),
  })
  .catchall(jsonValueSchema);

export type CopilotProposalProvenance = z.output<typeof copilotProposalProvenanceSchema>;

export const copilotThreadScopeTypeSchema = z.enum(['project', 'entity', 'scene', 'draft']);

export const copilotThreadScopeSchema = z
  .object({
    type: copilotThreadScopeTypeSchema,
    id: storyIdSchema.optional(),
  })
  .strict();

export type CopilotThreadScope = z.output<typeof copilotThreadScopeSchema>;

// Форма session.settings_json для тредов соавтора; закрытие треда пишет ДЕТЕРМИНИРОВАННУЮ сводку
// (никакого LLM в Ф4 — см. copilot-service.ts closeThread).
export const copilotThreadSettingsSchema = z
  .object({
    kind: z.literal('copilot-thread'),
    scope: copilotThreadScopeSchema.optional(),
    closedSummary: trimmedStringSchema.max(5000).optional(),
  })
  .strict();

export type CopilotThreadSettings = z.output<typeof copilotThreadSettingsSchema>;

export function isCopilotThreadSession(settings: unknown): settings is CopilotThreadSettings {
  return copilotThreadSettingsSchema.safeParse(settings).success;
}

export function buildCopilotThreadSettings(input: {
  readonly scope?: CopilotThreadScope;
  readonly closedSummary?: string;
}): CopilotThreadSettings {
  return copilotThreadSettingsSchema.parse({
    kind: 'copilot-thread',
    ...(input.scope === undefined ? {} : { scope: input.scope }),
    ...(input.closedSummary === undefined ? {} : { closedSummary: input.closedSummary }),
  });
}

export const copilotProposalStatusSchema = z.enum(['pending', 'accepted', 'rejected']);

export const copilotProposalDtoSchema = z
  .object({
    id: storyIdSchema,
    projectId: storyIdSchema,
    threadSessionId: storyIdSchema,
    messageId: storyIdSchema.nullable(),
    kind: copilotProposalKindSchema,
    payload: jsonValueSchema,
    status: copilotProposalStatusSchema,
    provenance: jsonValueSchema,
    appliedAt: isoTimestampSchema.nullable(),
    error: trimmedStringSchema.nullable(),
    createdAt: isoTimestampSchema,
    updatedAt: isoTimestampSchema,
  })
  .strict();

export type CopilotProposalDto = z.output<typeof copilotProposalDtoSchema>;

export const copilotThreadStatusSchema = z.enum(['active', 'archived']);

export const copilotThreadDtoSchema = z
  .object({
    id: storyIdSchema,
    title: trimmedStringSchema.min(1),
    status: copilotThreadStatusSchema,
    scope: copilotThreadScopeSchema.nullable(),
    closedSummary: trimmedStringSchema.nullable(),
    createdAt: isoTimestampSchema,
    pendingProposalCount: z.number().int().nonnegative(),
  })
  .strict();

export type CopilotThreadDto = z.output<typeof copilotThreadDtoSchema>;
