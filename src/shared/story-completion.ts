import { z } from 'zod';

const trimmedStringSchema = z.string().trim();
const storyIdSchema = trimmedStringSchema.min(1).max(160);
export const storyCompletionTextMaxLength = 5000;
const nonEmptyTextSchema = trimmedStringSchema.min(1).max(storyCompletionTextMaxLength);

export const storyCompletionDecisionSchema = z.enum(['approved', 'rejected']);
export const storyCompletionStatusSchema = z.enum(['pending', 'applied']);
export const storyCompletionMemoryTypeSchema = z.enum([
  'fact',
  'preference',
  'rule',
  'note',
  'project-state',
  'session-state',
]);

export const storyCompletionEventLinkSchema = z
  .object({
    entityId: storyIdSchema,
    role: trimmedStringSchema.min(1).max(120),
  })
  .strict();

export const storyCompletionSourceSchema = z
  .object({
    lastMessageId: storyIdSchema.nullable(),
    stateSnapshotId: storyIdSchema.nullable(),
    summaryId: storyIdSchema.nullable(),
  })
  .strict();

export const storyCompletionSceneSummarySchema = z
  .object({
    text: nonEmptyTextSchema,
    decision: storyCompletionDecisionSchema.default('approved'),
    appliedStoryEventId: storyIdSchema.optional(),
  })
  .strict();

export const storyCompletionMemoryPromotionSchema = z
  .object({
    id: storyIdSchema,
    source: z.enum(['candidate', 'session-memory', 'manual']).default('manual'),
    sourceCandidateId: storyIdSchema.optional(),
    sourceMemoryItemId: storyIdSchema.optional(),
    content: nonEmptyTextSchema,
    type: storyCompletionMemoryTypeSchema.default('note'),
    priority: z.number().int().default(0),
    pinned: z.boolean().default(false),
    confidence: z.number().min(0).max(1).nullable().optional(),
    decision: storyCompletionDecisionSchema.default('approved'),
    appliedMemoryItemId: storyIdSchema.optional(),
  })
  .strict();

export const storyCompletionCanonEventSchema = z
  .object({
    id: storyIdSchema,
    sourceEventId: storyIdSchema.optional(),
    summary: nonEmptyTextSchema,
    storyTime: trimmedStringSchema.max(500).nullable().optional(),
    sceneKey: trimmedStringSchema.max(500).nullable().optional(),
    entityLinks: z.array(storyCompletionEventLinkSchema).max(200).default([]),
    decision: storyCompletionDecisionSchema.default('approved'),
    appliedStoryEventId: storyIdSchema.optional(),
  })
  .strict();

export const storyCompletionPatchNoteSchema = z
  .object({
    id: storyIdSchema,
    summary: nonEmptyTextSchema,
    decision: storyCompletionDecisionSchema.default('approved'),
    appliedStoryEventId: storyIdSchema.optional(),
  })
  .strict();

export const storyCompletionAppliedSchema = z
  .object({
    memoryItemIds: z.array(storyIdSchema).default([]),
    storyEventIds: z.array(storyIdSchema).default([]),
  })
  .strict()
  .default({
    memoryItemIds: [],
    storyEventIds: [],
  });

export const storyCompletionReviewPacketSchema = z
  .object({
    version: z.literal(1),
    id: storyIdSchema,
    status: storyCompletionStatusSchema.default('pending'),
    projectId: storyIdSchema,
    sessionId: storyIdSchema,
    createdAt: trimmedStringSchema.min(1),
    updatedAt: trimmedStringSchema.min(1),
    completedAt: trimmedStringSchema.min(1),
    appliedAt: trimmedStringSchema.min(1).optional(),
    source: storyCompletionSourceSchema,
    sceneSummary: storyCompletionSceneSummarySchema,
    memoryPromotions: z.array(storyCompletionMemoryPromotionSchema).max(100).default([]),
    canonEvents: z.array(storyCompletionCanonEventSchema).max(100).default([]),
    patchNotes: z.array(storyCompletionPatchNoteSchema).max(100).default([]),
    applied: storyCompletionAppliedSchema,
  })
  .strict()
  .superRefine((input, ctx) => {
    if (input.status === 'pending' && input.appliedAt !== undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'Pending completion reviews cannot have appliedAt.',
        path: ['appliedAt'],
      });
    }
  });

export const storyCompletionReviewApplySceneSummarySchema = z
  .object({
    text: nonEmptyTextSchema,
    decision: storyCompletionDecisionSchema,
  })
  .strict();

export const storyCompletionReviewApplyMemoryPromotionSchema = z
  .object({
    id: storyIdSchema,
    decision: storyCompletionDecisionSchema,
    content: nonEmptyTextSchema.optional(),
    type: storyCompletionMemoryTypeSchema.optional(),
    priority: z.number().int().optional(),
    pinned: z.boolean().optional(),
  })
  .strict();

export const storyCompletionReviewApplyCanonEventSchema = z
  .object({
    id: storyIdSchema,
    decision: storyCompletionDecisionSchema,
    summary: nonEmptyTextSchema.optional(),
    storyTime: trimmedStringSchema.max(500).nullable().optional(),
    sceneKey: trimmedStringSchema.max(500).nullable().optional(),
    entityLinks: z.array(storyCompletionEventLinkSchema).max(200).optional(),
  })
  .strict();

export const storyCompletionReviewApplyPatchNoteSchema = z
  .object({
    id: storyIdSchema,
    decision: storyCompletionDecisionSchema,
    summary: nonEmptyTextSchema.optional(),
  })
  .strict();

export const storyCompletionReviewApplyInputSchema = z
  .object({
    projectId: storyIdSchema,
    sessionId: storyIdSchema,
    reviewId: storyIdSchema,
    sceneSummary: storyCompletionReviewApplySceneSummarySchema.optional(),
    memoryPromotions: z.array(storyCompletionReviewApplyMemoryPromotionSchema).max(100).default([]),
    canonEvents: z.array(storyCompletionReviewApplyCanonEventSchema).max(100).default([]),
    patchNotes: z.array(storyCompletionReviewApplyPatchNoteSchema).max(100).default([]),
  })
  .strict()
  .superRefine((input, ctx) => {
    addDuplicateIdIssues(
      input.memoryPromotions.map((item) => item.id),
      ctx,
      ['memoryPromotions'],
    );
    addDuplicateIdIssues(
      input.canonEvents.map((item) => item.id),
      ctx,
      ['canonEvents'],
    );
    addDuplicateIdIssues(
      input.patchNotes.map((item) => item.id),
      ctx,
      ['patchNotes'],
    );
  });

export const storyCompletionReviewStepSchema = z.enum([
  'scene-summary',
  'memory-promotions',
  'canon-events',
  'patch-notes',
]);

export const storyCompletionReviewApplyStepInputSchema =
  storyCompletionReviewApplyInputSchema.extend({
    step: storyCompletionReviewStepSchema,
  });

export const storyCompletionReviewFinalizeInputSchema = z
  .object({
    projectId: storyIdSchema,
    sessionId: storyIdSchema,
    reviewId: storyIdSchema,
  })
  .strict();

function addDuplicateIdIssues(
  ids: readonly string[],
  ctx: z.RefinementCtx,
  path: readonly (string | number)[],
): void {
  const seen = new Set<string>();

  for (const id of ids) {
    if (seen.has(id)) {
      ctx.addIssue({
        code: 'custom',
        message: `Duplicate completion review item id: ${id}.`,
        path: [...path],
      });
      return;
    }

    seen.add(id);
  }
}

export type StoryCompletionReviewPacket = z.output<typeof storyCompletionReviewPacketSchema>;
export type StoryCompletionReviewApplyInput = z.output<
  typeof storyCompletionReviewApplyInputSchema
>;
export type StoryCompletionReviewApplyStepInput = z.output<
  typeof storyCompletionReviewApplyStepInputSchema
>;
export type StoryCompletionReviewFinalizeInput = z.output<
  typeof storyCompletionReviewFinalizeInputSchema
>;
export type StoryCompletionReviewStep = z.output<typeof storyCompletionReviewStepSchema>;
export type StoryCompletionMemoryPromotion = z.output<typeof storyCompletionMemoryPromotionSchema>;
export type StoryCompletionCanonEvent = z.output<typeof storyCompletionCanonEventSchema>;
export type StoryCompletionPatchNote = z.output<typeof storyCompletionPatchNoteSchema>;
