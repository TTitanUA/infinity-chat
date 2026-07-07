import { z } from 'zod';

const trimmedStringSchema = z.string().trim();
const storyIdSchema = trimmedStringSchema.min(1).max(160);

const uniqueTrimmedListSchema = (maxItems: number, maxLength: number) =>
  z
    .array(trimmedStringSchema.max(maxLength))
    .max(maxItems)
    .default([])
    .transform((values) => [...new Set(values.filter(Boolean))])
    .pipe(z.array(trimmedStringSchema.min(1).max(maxLength)).max(maxItems));

export const storyCharacterAgentImageIntentSchema = z
  .object({
    audience: trimmedStringSchema.max(500).default(''),
    targetEntityId: storyIdSchema.nullable().default(null),
    about: trimmedStringSchema.max(500).default('self'),
    aboutEntityId: storyIdSchema.nullable().default(null),
    desiredShift: trimmedStringSchema.max(1200).default(''),
    method: trimmedStringSchema.max(1200).default(''),
  })
  .strict();

export const storyCharacterAgentPsycheSignalSchema = z
  .object({
    targetEntityId: storyIdSchema.nullable().default(null),
    kind: z.enum(['sentiment', 'belief', 'phantom', 'desiredImage', 'currentThought', 'drive']),
    stateKey: trimmedStringSchema.min(1).max(160).default('default'),
    summary: trimmedStringSchema.min(1).max(500),
    evidence: uniqueTrimmedListSchema(5, 300),
    confidence: z.number().min(0).max(1).default(0.65),
    polarity: z.number().min(-1).max(1).default(0),
    band: z.number().int().min(-3).max(3).nullable().default(null),
    rationale: trimmedStringSchema.max(1000).default(''),
  })
  .strict();

export const storyCharacterAgentIntentSchema = z
  .object({
    entityId: storyIdSchema,
    displayName: trimmedStringSchema.min(1).max(120),
    status: z.enum(['ok', 'error', 'skipped']).default('ok'),
    intent: trimmedStringSchema.max(2000).default(''),
    line: trimmedStringSchema.max(1200).nullable().default(null),
    feeling: trimmedStringSchema.max(500).nullable().default(null),
    noticed: trimmedStringSchema.max(1000).nullable().default(null),
    imageIntent: storyCharacterAgentImageIntentSchema.nullable().default(null),
    publicIntent: trimmedStringSchema.max(2000).default(''),
    speech: trimmedStringSchema.max(1200).nullable().default(null),
    action: trimmedStringSchema.max(1200).nullable().default(null),
    visibleEmotion: trimmedStringSchema.max(500).nullable().default(null),
    publicConstraints: uniqueTrimmedListSchema(20, 500),
    psycheSignals: z.array(storyCharacterAgentPsycheSignalSchema).max(8).default([]),
    error: trimmedStringSchema.max(1000).nullable().default(null),
  })
  .strict();

export const storyCharacterAgentDebugSchema = z
  .object({
    runs: z.array(
      storyCharacterAgentIntentSchema.extend({
        runId: storyIdSchema,
        refSlug: storyIdSchema,
      }),
    ),
  })
  .strict();

export type StoryCharacterAgentImageIntent = z.output<typeof storyCharacterAgentImageIntentSchema>;
export type StoryCharacterAgentPsycheSignal = z.output<
  typeof storyCharacterAgentPsycheSignalSchema
>;
export type StoryCharacterAgentIntent = z.output<typeof storyCharacterAgentIntentSchema>;
export type StoryCharacterAgentDebug = z.output<typeof storyCharacterAgentDebugSchema>;
