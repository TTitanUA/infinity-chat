import { z } from 'zod';

const trimmedStringSchema = z.string().trim();
const storyIdSchema = trimmedStringSchema.min(1).max(160);
const isoTimestampSchema = trimmedStringSchema.min(1);

const uniqueTrimmedListSchema = (maxItems: number, maxLength: number) =>
  z
    .array(trimmedStringSchema.max(maxLength))
    .max(maxItems)
    .default([])
    .transform((values) => [...new Set(values.filter(Boolean))])
    .pipe(z.array(trimmedStringSchema.min(1).max(maxLength)).max(maxItems));

export const storyInitiativeScaleValues = ['low', 'med', 'high'] as const;
export const storyInitiativeScaleSchema = z.enum(storyInitiativeScaleValues);
export type StoryInitiativeScale = z.output<typeof storyInitiativeScaleSchema>;

export const storyVoiceScaleValues = ['terse', 'natural', 'verbose'] as const;
export const storyVoiceScaleSchema = z.enum(storyVoiceScaleValues);
export type StoryVoiceScale = z.output<typeof storyVoiceScaleSchema>;

export const storyCharacterAgentConfigSchema = z
  .object({
    enabled: z.boolean().default(false),
    displayName: trimmedStringSchema.max(120).default(''),
    // Orchestration knob (Ф6.2): how readily this NPC takes the floor when not directly addressed.
    // Soft prior on focus/planner order, never a hard override. Stored in settings_json.
    initiative: storyInitiativeScaleSchema.default('med'),
    // Orchestration knob (Ф6.1 follow-up): line verbosity/length. A generation-form dial, NOT a
    // character-content channel — speech mannerisms/accent live in the `manners` L1 attribute and
    // reach the agent via profileContextBlock. Stored in settings_json alongside `initiative`.
    voice: storyVoiceScaleSchema.default('natural'),
    goals: uniqueTrimmedListSchema(20, 500),
    boundaries: uniqueTrimmedListSchema(20, 500),
  })
  .strict();

// Legacy `publicPersona`/`privateNotes` were dropped (migration 0030): the agent's character is
// driven entirely by entity attributes (public L1 + private L1 via the firewall), so the config
// holds only orchestration knobs. Public vs full config are now identical (nothing to redact).
export const storyCharacterAgentPublicConfigSchema = storyCharacterAgentConfigSchema;

export const storyCharacterAgentListItemSchema = storyCharacterAgentPublicConfigSchema
  .extend({
    id: storyIdSchema.nullable(),
    projectId: storyIdSchema,
    entityId: storyIdSchema,
    refSlug: storyIdSchema,
    characterName: trimmedStringSchema.min(1).max(300),
    characterSummary: trimmedStringSchema.max(5000),
    createdAt: isoTimestampSchema.nullable(),
    updatedAt: isoTimestampSchema.nullable(),
  })
  .strict();

export const storyCharacterAgentDtoSchema = storyCharacterAgentConfigSchema
  .extend({
    id: storyIdSchema.nullable(),
    projectId: storyIdSchema,
    entityId: storyIdSchema,
    refSlug: storyIdSchema,
    characterName: trimmedStringSchema.min(1).max(300),
    characterSummary: trimmedStringSchema.max(5000),
    createdAt: isoTimestampSchema.nullable(),
    updatedAt: isoTimestampSchema.nullable(),
  })
  .strict();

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

export type StoryCharacterAgentConfig = z.output<typeof storyCharacterAgentConfigSchema>;
export type StoryCharacterAgentPublicConfig = z.output<
  typeof storyCharacterAgentPublicConfigSchema
>;
export type StoryCharacterAgentListItem = z.output<typeof storyCharacterAgentListItemSchema>;
export type StoryCharacterAgentDto = z.output<typeof storyCharacterAgentDtoSchema>;
export type StoryCharacterAgentImageIntent = z.output<typeof storyCharacterAgentImageIntentSchema>;
export type StoryCharacterAgentPsycheSignal = z.output<
  typeof storyCharacterAgentPsycheSignalSchema
>;
export type StoryCharacterAgentIntent = z.output<typeof storyCharacterAgentIntentSchema>;
export type StoryCharacterAgentDebug = z.output<typeof storyCharacterAgentDebugSchema>;
