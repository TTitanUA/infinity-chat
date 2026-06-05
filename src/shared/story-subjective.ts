import { z } from 'zod';

export const storySubjectiveKindValues = [
  'sentiment',
  'belief',
  'phantom',
  'desiredImage',
  'currentThought',
] as const;

export const storySubjectiveProposalStatusValues = [
  'pending',
  'approved',
  'rejected',
  'applied',
] as const;

export const storySubjectiveSourceValues = ['manual', 'agent', 'extractor', 'system'] as const;

const idSchema = z.string().trim().min(1);
const timestampSchema = z.string().datetime();

export const storySubjectiveKindSchema = z.enum(storySubjectiveKindValues);
export const storySubjectiveProposalStatusSchema = z.enum(storySubjectiveProposalStatusValues);
export const storySubjectiveSourceSchema = z.enum(storySubjectiveSourceValues);

export const storySubjectiveValueSchema = z
  .object({
    summary: z.string().trim().min(1),
    evidence: z.array(z.string().trim().min(1)),
    confidence: z.number().min(0).max(1),
    polarity: z.number().min(-1).max(1),
    band: z.number().int().min(-3).max(3).nullable(),
    details: z.record(z.string(), z.unknown()),
  })
  .strict();

export const storySubjectiveStateSchema = z
  .object({
    id: idSchema,
    projectId: idSchema,
    sessionId: idSchema,
    holderEntityId: idSchema,
    targetEntityId: idSchema.nullable(),
    kind: storySubjectiveKindSchema,
    stateKey: z.string().trim().min(1).max(160),
    value: storySubjectiveValueSchema,
    sourceMessageId: idSchema.nullable(),
    source: storySubjectiveSourceSchema.default('manual'),
    createdAt: timestampSchema,
    updatedAt: timestampSchema,
  })
  .strict();

export const storySubjectiveProposalSchema = z
  .object({
    id: idSchema,
    projectId: idSchema,
    sessionId: idSchema,
    holderEntityId: idSchema,
    targetEntityId: idSchema.nullable(),
    kind: storySubjectiveKindSchema,
    stateKey: z.string().trim().min(1).max(160),
    proposedValue: storySubjectiveValueSchema,
    sourceMessageId: idSchema.nullable(),
    turnRunId: idSchema.nullable().default(null),
    userMessageId: idSchema.nullable().default(null),
    assistantMessageId: idSchema.nullable().default(null),
    source: storySubjectiveSourceSchema.default('extractor'),
    rationale: z.string().trim().max(2_000),
    status: storySubjectiveProposalStatusSchema.default('pending'),
    createdAt: timestampSchema,
    resolvedAt: timestampSchema.nullable(),
  })
  .strict();

export type StorySubjectiveKind = z.output<typeof storySubjectiveKindSchema>;
export type StorySubjectiveProposalStatus = z.output<typeof storySubjectiveProposalStatusSchema>;
export type StorySubjectiveSource = z.output<typeof storySubjectiveSourceSchema>;
export type StorySubjectiveValue = z.output<typeof storySubjectiveValueSchema>;
export type StorySubjectiveState = z.output<typeof storySubjectiveStateSchema>;
export type StorySubjectiveProposal = z.output<typeof storySubjectiveProposalSchema>;
