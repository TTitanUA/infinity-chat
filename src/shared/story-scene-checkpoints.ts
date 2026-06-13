import { z } from 'zod';

const trimmedStringSchema = z.string().trim();
const storyIdSchema = trimmedStringSchema.min(1).max(160);
const nonEmptyTextSchema = trimmedStringSchema.min(1).max(5000);
const timestampSchema = trimmedStringSchema.min(1);

export const storySceneCheckpointReviewStatusSchema = z.enum([
  'pending',
  'edited',
  'approved',
  'excluded',
  'error',
]);

export const storySceneCheckpointComparisonWarningSchema = z
  .object({
    code: trimmedStringSchema.min(1).max(120),
    message: trimmedStringSchema.min(1).max(1000),
    severity: z.enum(['info', 'warning']).default('warning'),
  })
  .strict();

export const storySceneCheckpointMetadataSchema = z
  .object({
    domain: z.literal('story-scene-checkpoint'),
    formatVersion: z.number().int().positive().default(1),
    reviewStatus: storySceneCheckpointReviewStatusSchema.default('pending'),
    editedByUser: z.boolean().default(false),
    excludedFromCompletion: z.boolean().default(false),
    sceneId: storyIdSchema.optional(),
    turnStart: z.number().int().positive().optional(),
    turnEnd: z.number().int().positive().optional(),
    messageStartId: storyIdSchema.optional(),
    messageEndId: storyIdSchema.optional(),
    sealed: z.boolean().default(true),
    source: z.enum(['background', 'completion']).default('background'),
    regenerationInstructions: trimmedStringSchema.max(2000).optional(),
    memoryExtractComparison: z.array(storySceneCheckpointComparisonWarningSchema).default([]),
  })
  .strict();

export const storySceneCheckpointDtoSchema = z
  .object({
    id: storyIdSchema,
    projectId: storyIdSchema,
    sessionId: storyIdSchema,
    content: nonEmptyTextSchema,
    rangeStartMessageId: storyIdSchema.nullable(),
    rangeEndMessageId: storyIdSchema.nullable(),
    createdAt: timestampSchema,
    updatedAt: timestampSchema,
    metadata: storySceneCheckpointMetadataSchema,
  })
  .strict();

export const storySceneCheckpointScopeInputSchema = z
  .object({
    projectId: storyIdSchema,
    sessionId: storyIdSchema,
  })
  .strict();

export const storySceneCheckpointItemScopeInputSchema = storySceneCheckpointScopeInputSchema
  .extend({
    checkpointId: storyIdSchema,
  })
  .strict();

export const updateStorySceneCheckpointInputSchema = storySceneCheckpointItemScopeInputSchema
  .extend({
    content: nonEmptyTextSchema.optional(),
    reviewStatus: storySceneCheckpointReviewStatusSchema.optional(),
    excludedFromCompletion: z.boolean().optional(),
  })
  .strict();

export const regenerateStorySceneCheckpointInputSchema = storySceneCheckpointItemScopeInputSchema
  .extend({
    instructions: trimmedStringSchema.max(2000).default(''),
  })
  .strict();

export type StorySceneCheckpointReviewStatus = z.output<
  typeof storySceneCheckpointReviewStatusSchema
>;
export type StorySceneCheckpointMetadata = z.output<typeof storySceneCheckpointMetadataSchema>;
export type StorySceneCheckpointDto = z.output<typeof storySceneCheckpointDtoSchema>;
