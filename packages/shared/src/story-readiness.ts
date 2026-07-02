import { z } from 'zod';

const trimmedStringSchema = z.string().trim();
const storyIdSchema = trimmedStringSchema.min(1).max(160);

// Детерминированный чек-лист «Что дальше» (Ф2): в отличие от LLM-аудита (readinessAudit), эта модель
// не зовёт модель и не рандомизирует формулировки — она чисто выводится из состояния проекта.
export const storyReadinessChecklistItemKindSchema = z.enum([
  'pending-review',
  'scene-unprepared',
  'agent-without-goals',
  'draft-not-extracted',
  'entity-missing-fields',
  'no-scenes',
]);

export const storyReadinessChecklistTargetSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('completion-review'), id: storyIdSchema }).strict(),
  z.object({ type: z.literal('scene'), id: storyIdSchema }).strict(),
  z.object({ type: z.literal('entity'), id: storyIdSchema }).strict(),
  z.object({ type: z.literal('draft') }).strict(),
]);

export const storyReadinessChecklistItemSchema = z
  .object({
    id: storyIdSchema,
    kind: storyReadinessChecklistItemKindSchema,
    title: trimmedStringSchema.min(1).max(300),
    description: trimmedStringSchema.max(1000),
    target: storyReadinessChecklistTargetSchema,
  })
  .strict();

export const getStoryReadinessChecklistInputSchema = z
  .object({
    projectId: storyIdSchema,
  })
  .strict();

export const getStoryReadinessChecklistOutputSchema = z
  .object({
    items: z.array(storyReadinessChecklistItemSchema),
  })
  .strict();

export type StoryReadinessChecklistItemKind = z.output<typeof storyReadinessChecklistItemKindSchema>;
export type StoryReadinessChecklistTarget = z.output<typeof storyReadinessChecklistTargetSchema>;
export type StoryReadinessChecklistItem = z.output<typeof storyReadinessChecklistItemSchema>;
export type GetStoryReadinessChecklistInput = z.output<typeof getStoryReadinessChecklistInputSchema>;
export type GetStoryReadinessChecklistOutput = z.output<typeof getStoryReadinessChecklistOutputSchema>;
