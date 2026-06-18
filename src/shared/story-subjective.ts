import { z } from 'zod';

export const storySubjectiveKindValues = [
  'sentiment',
  'belief',
  'phantom',
  'desiredImage',
  'currentThought',
  'drive',
] as const;

export const storySubjectiveProposalStatusValues = [
  'pending',
  'approved',
  'rejected',
  'applied',
] as const;

export const storySubjectiveScopeValues = ['scene', 'session', 'project'] as const;

/**
 * Volatile psyche (in-the-moment): ephemeral, scoped to the session/scene. Durable perspective
 * (how the holder lastingly sees a target): accumulates at PROJECT scope across sessions.
 */
const storySubjectiveDurableKinds = new Set<string>([
  'sentiment',
  'belief',
  'phantom',
  'desiredImage',
]);

export const storySubjectiveSourceValues = ['manual', 'agent', 'extractor', 'system'] as const;

/**
 * Stable state key for an author-seeded baseline sentiment (`holder→target`). Shared so the main
 * write path and the renderer's relation editor agree on the single row to upsert/prefill.
 */
export const STORY_AUTHORED_SENTIMENT_STATE_KEY = 'baseline';

const idSchema = z.string().trim().min(1);
const timestampSchema = z.string().datetime();
const storySubjectiveValueDetailsSchema = z
  .record(z.string(), z.unknown())
  .superRefine((value, context) => {
    if (!containsForbiddenSubjectiveDetailFields(value)) {
      return;
    }

    context.addIssue({
      code: 'custom',
      message: 'Subjective value details cannot contain private or raw provider fields.',
    });
  });

export const storySubjectiveKindSchema = z.enum(storySubjectiveKindValues);
export const storySubjectiveProposalStatusSchema = z.enum(storySubjectiveProposalStatusValues);
export const storySubjectiveScopeSchema = z.enum(storySubjectiveScopeValues);
export const storySubjectiveSourceSchema = z.enum(storySubjectiveSourceValues);

/**
 * The storage scope a subjective kind belongs to: durable kinds persist at project level,
 * volatile kinds (currentThought/drive) stay session-scoped. Single source of truth for both
 * the upsert path and the durable/ephemeral read split.
 */
export function resolveStorySubjectiveScope(
  kind: StorySubjectiveKind,
): StorySubjectiveScope {
  return storySubjectiveDurableKinds.has(kind) ? 'project' : 'session';
}

export const storySubjectiveValueSchema = z
  .object({
    summary: z.string().trim().min(1),
    evidence: z.array(z.string().trim().min(1)),
    confidence: z.number().min(0).max(1),
    polarity: z.number().min(-1).max(1),
    band: z.number().int().min(-3).max(3).nullable(),
    details: storySubjectiveValueDetailsSchema,
    // Optional L2→L1 link: the target attribute fieldKey this belief/phantom is about. Lets the
    // perspective view classify the belief against the truth (correct/wrong/partial). null = a
    // free-text belief not pinned to any attribute.
    aboutAttribute: z.string().trim().min(1).max(120).nullable().default(null),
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
export type StorySubjectiveScope = z.output<typeof storySubjectiveScopeSchema>;
export type StorySubjectiveSource = z.output<typeof storySubjectiveSourceSchema>;
export type StorySubjectiveValue = z.output<typeof storySubjectiveValueSchema>;
export type StorySubjectiveState = z.output<typeof storySubjectiveStateSchema>;
export type StorySubjectiveProposal = z.output<typeof storySubjectiveProposalSchema>;

function containsForbiddenSubjectiveDetailFields(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.some(containsForbiddenSubjectiveDetailFields);
  }

  if (!isRecord(value)) {
    return false;
  }

  for (const [key, entry] of Object.entries(value)) {
    if (isForbiddenSubjectiveDetailField(key)) {
      return true;
    }

    if (containsForbiddenSubjectiveDetailFields(entry)) {
      return true;
    }
  }

  return false;
}

function isForbiddenSubjectiveDetailField(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[^a-z0-9]/gu, '');

  return (
    normalized === 'private' ||
    normalized === 'privatenotes' ||
    normalized === 'privateprompt' ||
    normalized === 'privatereasoning' ||
    normalized === 'messages' ||
    normalized === 'trace' ||
    normalized.startsWith('raw') ||
    normalized.endsWith('raw') ||
    /^raw.*prompt$/u.test(normalized)
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
