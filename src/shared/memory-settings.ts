import { z } from 'zod';

export const memoryRetrievalBudgetLevelSchema = z.enum(['compact', 'balanced', 'expanded']);
export const memoryCandidateReviewStrictnessSchema = z.enum(['relaxed', 'balanced', 'strict']);

export const memorySettingsSchema = z
  .object({
    automaticExtractionEnabled: z.boolean().default(true),
    summaryRefreshEnabled: z.boolean().default(false),
    retrievalBudgetLevel: memoryRetrievalBudgetLevelSchema.default('balanced'),
    candidateReviewStrictness: memoryCandidateReviewStrictnessSchema.default('balanced'),
  })
  .strict();

export type MemorySettings = z.output<typeof memorySettingsSchema>;
export type MemoryRetrievalBudgetLevel = z.output<typeof memoryRetrievalBudgetLevelSchema>;
export type MemoryCandidateReviewStrictness = z.output<
  typeof memoryCandidateReviewStrictnessSchema
>;

export const DEFAULT_MEMORY_SETTINGS = memorySettingsSchema.parse({});

export function parseMemorySettings(value: unknown): MemorySettings {
  return memorySettingsSchema.parse(value ?? {});
}

export function memoryBudgetLevelMultiplier(level: MemoryRetrievalBudgetLevel): number {
  return level === 'compact' ? 0.65 : level === 'expanded' ? 1.35 : 1;
}

export function memoryRelevantItemLimit(level: MemoryRetrievalBudgetLevel): number {
  return level === 'compact' ? 4 : level === 'expanded' ? 8 : 6;
}

export function candidateReviewConfidenceThreshold(
  strictness: MemoryCandidateReviewStrictness,
): number {
  return strictness === 'strict' ? 0.8 : 0;
}
