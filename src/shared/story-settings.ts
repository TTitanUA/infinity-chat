import { z } from 'zod';

import { storyParametersInputSchema } from './story-parameters-settings';

export * from './story-scene-settings';
export * from './story-parameters-settings';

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

const storyCanvasPositionSchema = z
  .object({
    x: z.number().finite(),
    y: z.number().finite(),
  })
  .strict();

const storyCanvasSizeSchema = z
  .object({
    height: z.number().finite().positive(),
    width: z.number().finite().positive(),
  })
  .strict();

const storyCanvasGroupLayoutSchema = z
  .object({
    id: z.string().trim().min(1).max(160),
    position: storyCanvasPositionSchema,
    size: storyCanvasSizeSchema.optional(),
  })
  .strict();

const storyCanvasNodeLayoutSchema = z
  .object({
    id: z.string().trim().min(1).max(240),
    position: storyCanvasPositionSchema,
  })
  .strict();

export const storyCanvasLayoutSchema = z
  .object({
    version: z.literal(1).default(1),
    groups: z.array(storyCanvasGroupLayoutSchema).max(64).default([]),
    nodes: z.array(storyCanvasNodeLayoutSchema).max(2000).default([]),
  })
  .strict();

export const storyCanvasLayoutInputSchema = storyCanvasLayoutSchema;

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
    parameters: storyParametersInputSchema.optional(),
    canvasLayout: storyCanvasLayoutSchema.optional(),
    memoryEnabled: z.boolean().default(true),
    filesEnabled: z.boolean().default(false),
  })
  .strict();

export const storyProjectSetupDtoSchema = storyProjectDraftSettingsSchema
  .pick({
    setupPhase: true,
    templateId: true,
    draftMarkdown: true,
    parameters: true,
    canvasLayout: true,
  })
  .strict();

export type StoryProjectDraftSettings = z.output<typeof storyProjectDraftSettingsSchema>;
export type StoryProjectSetupDto = z.output<typeof storyProjectSetupDtoSchema>;
export type StoryCanvasLayout = z.output<typeof storyCanvasLayoutSchema>;
