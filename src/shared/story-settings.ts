import { z } from 'zod';
import { storyCompletionReviewPacketSchema } from './story-completion';

export const sliceOfLifeStatDefaults = [
  { id: 'physicalCondition', label: 'Physical condition', min: -3, max: 3, value: 0 },
  { id: 'mentalCondition', label: 'Mental condition', min: -3, max: 3, value: 0 },
  { id: 'mood', label: 'Mood', min: -3, max: 3, value: 0 },
  { id: 'energy', label: 'Energy', min: -3, max: 3, value: 0 },
  { id: 'stress', label: 'Stress', min: -3, max: 3, value: 0 },
  { id: 'comfort', label: 'Comfort', min: -3, max: 3, value: 0 },
  { id: 'connection', label: 'Connection', min: -3, max: 3, value: 0 },
  { id: 'routineMomentum', label: 'Routine momentum', min: -3, max: 3, value: 0 },
] as const;

export const storyGenreSchema = z.literal('slice-of-life');
export const storyTemplateIdSchema = z.literal('slice-of-life');
export const storyProjectSetupPhaseSchema = z.enum(['template-pending', 'drafting', 'configured']);
export const storyNarrationSchema = z.enum(['first-person', 'second-person', 'third-person']);
export const storyResponseModeSchema = z.enum(['choices', 'freeform', 'hybrid']);
export const storyMechanicsProfileSchema = z.enum(['off', 'light', 'custom']);

export const storyMechanicStatSchema = z
  .object({
    id: z.string().trim().min(1).max(80),
    label: z.string().trim().min(1).max(120),
    min: z.number().int().default(-3),
    max: z.number().int().default(3),
    value: z.number().int().default(0),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

export const storyMechanicsSettingsSchema = z
  .object({
    profile: storyMechanicsProfileSchema.default('light'),
    templateId: z.literal('slice-of-life').default('slice-of-life'),
    stats: z.array(storyMechanicStatSchema).default([...sliceOfLifeStatDefaults]),
  })
  .strict();

export const storyProjectSettingsSchema = z
  .object({
    genre: storyGenreSchema.default('slice-of-life'),
    premise: z.string().trim().min(1).max(5000),
    tone: z.string().trim().min(1).max(1000),
    playerRole: z.string().trim().min(1).max(1000),
    narration: storyNarrationSchema.default('second-person'),
    responseMode: storyResponseModeSchema.default('hybrid'),
    choicesPerTurn: z.number().int().min(0).max(6).default(3),
    showChoicesByDefault: z.boolean().default(true),
    mechanics: storyMechanicsSettingsSchema.default({
      profile: 'light',
      templateId: 'slice-of-life',
      stats: [...sliceOfLifeStatDefaults],
    }),
    characterAgentsEnabled: z.boolean().default(false),
    memoryEnabled: z.boolean().default(true),
    filesEnabled: z.boolean().default(true),
  })
  .strict();

export type StoryProjectSettings = z.output<typeof storyProjectSettingsSchema>;

export const storyProjectDraftSettingsSchema = z
  .object({
    setupPhase: storyProjectSetupPhaseSchema.default('template-pending'),
    templateId: storyTemplateIdSchema.nullable().default(null),
    draftMarkdown: z.string().max(200000).default(''),
    memoryEnabled: z.boolean().default(true),
    filesEnabled: z.boolean().default(false),
  })
  .strict();

export const storyProjectSetupDtoSchema = storyProjectDraftSettingsSchema
  .pick({
    setupPhase: true,
    templateId: true,
    draftMarkdown: true,
  })
  .strict();

export type StoryProjectDraftSettings = z.output<typeof storyProjectDraftSettingsSchema>;
export type StoryProjectSetupDto = z.output<typeof storyProjectSetupDtoSchema>;

const trimmedStringSchema = z.string().trim();
const storyIdSchema = trimmedStringSchema.min(1).max(160);
const storyIdListSchema = (maxItems: number) =>
  z
    .array(trimmedStringSchema)
    .max(maxItems)
    .default([])
    .transform((values) => uniqueNonEmpty(values))
    .pipe(z.array(storyIdSchema).max(maxItems));

export const storyScenePhaseSchema = z.enum(['draft', 'ready', 'playing', 'completed']);

export const storySceneSoftLengthTargetSchema = z
  .object({
    unit: z.enum(['turns', 'words']).default('turns'),
    value: z.number().int().nonnegative().nullable().default(null),
    note: trimmedStringSchema.max(1000).default(''),
  })
  .strict()
  .default({
    unit: 'turns',
    value: null,
    note: '',
  });

export const storySceneReferencesSchema = z
  .object({
    fileIds: storyIdListSchema(200),
    memoryItemIds: storyIdListSchema(200),
    storyEntityIds: storyIdListSchema(200),
    storyEventIds: storyIdListSchema(200),
  })
  .strict()
  .default({
    fileIds: [],
    memoryItemIds: [],
    storyEntityIds: [],
    storyEventIds: [],
  });

export const storySceneNpcAgentSchema = z
  .object({
    entityId: storyIdSchema,
    enabled: z.boolean().default(false),
    agentMode: z.literal('manual').default('manual'),
  })
  .strict();

const storyScenePreparationBaseSchema = z
  .object({
    confirmed: z.boolean().default(false),
    confirmedAt: trimmedStringSchema.nullable().default(null),
    location: trimmedStringSchema.max(500).default(''),
    participants: storyIdListSchema(50),
    npcAgents: z
      .array(storySceneNpcAgentSchema)
      .max(50)
      .default([])
      .transform((agents) => uniqueNpcAgents(agents)),
    openingSituation: trimmedStringSchema.max(5000).default(''),
    possibleDevelopments: z
      .array(trimmedStringSchema.max(1000))
      .max(20)
      .default([])
      .transform((values) => uniqueNonEmpty(values)),
    softLengthTarget: storySceneSoftLengthTargetSchema,
    references: storySceneReferencesSchema,
  })
  .strict();

export const confirmedStoryScenePreparationSchema = storyScenePreparationBaseSchema.superRefine(
  (input, ctx) => {
    addConfirmedPreparationIssues(input, ctx);
  },
);

export const storyScenePreparationSchema = storyScenePreparationBaseSchema.superRefine(
  (input, ctx) => {
    if (!input.confirmed) {
      return;
    }

    addConfirmedPreparationIssues(input, ctx);
  },
);

const storySceneDraftPreparationPayloadSchema = storyScenePreparationBaseSchema
  .omit({
    confirmed: true,
    confirmedAt: true,
  })
  .strict();
const normalizedStorySceneDraftPreparationPayloadSchema = storySceneDraftPreparationPayloadSchema
  .extend({
    confirmed: z.literal(false).default(false),
    confirmedAt: z.null().default(null),
  })
  .strict();

export const storySceneDraftPreparationInputSchema = z
  .union([
    storySceneDraftPreparationPayloadSchema,
    normalizedStorySceneDraftPreparationPayloadSchema,
  ])
  .transform((input) =>
    storyScenePreparationSchema.parse({
      ...input,
      confirmed: false,
      confirmedAt: null,
    }),
  );

export const storySceneSessionSettingsSchema = z
  .object({
    sessionKind: z.literal('scene'),
    phase: storyScenePhaseSchema.default('draft'),
    preparationRequired: z.boolean().default(true),
    sceneSetup: storyScenePreparationSchema.optional(),
    readyAt: trimmedStringSchema.optional(),
    completedAt: trimmedStringSchema.optional(),
    completionReview: storyCompletionReviewPacketSchema.optional(),
  })
  .strict();

export type StoryScenePreparation = z.output<typeof storyScenePreparationSchema>;
export type StorySceneSessionSettings = z.output<typeof storySceneSessionSettingsSchema>;

export function createDefaultStorySceneSettings(): StorySceneSessionSettings {
  return {
    sessionKind: 'scene',
    phase: 'draft',
    preparationRequired: true,
  };
}

function uniqueNonEmpty(values: readonly string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function uniqueNpcAgents(
  agents: readonly z.output<typeof storySceneNpcAgentSchema>[],
): z.output<typeof storySceneNpcAgentSchema>[] {
  const seen = new Set<string>();
  const uniqueAgents: z.output<typeof storySceneNpcAgentSchema>[] = [];

  for (const agent of agents) {
    if (seen.has(agent.entityId)) {
      continue;
    }

    seen.add(agent.entityId);
    uniqueAgents.push(agent);
  }

  return uniqueAgents;
}

function addConfirmedPreparationIssues(
  input: z.output<typeof storyScenePreparationBaseSchema>,
  ctx: z.RefinementCtx,
): void {
  if (input.location.length === 0) {
    ctx.addIssue({
      code: 'custom',
      message: 'Scene location is required before confirmation.',
      path: ['location'],
    });
  }

  if (input.participants.length === 0) {
    ctx.addIssue({
      code: 'custom',
      message: 'At least one participant is required before confirmation.',
      path: ['participants'],
    });
  }

  if (input.openingSituation.length === 0) {
    ctx.addIssue({
      code: 'custom',
      message: 'Opening situation is required before confirmation.',
      path: ['openingSituation'],
    });
  }
}
