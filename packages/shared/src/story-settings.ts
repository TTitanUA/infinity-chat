import { z } from 'zod';

import {
  normalizeStoryParameters,
  storyParametersInputSchema,
  type StoryParameters,
} from './story-parameters-settings';

export * from './story-scene-settings';
export * from './story-parameters-settings';
export * from './story-parameter-presets';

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
    // v1 — фиксированные зоны (характеры/группы/локации/линии/канон/сцены), давали наложения нод
    // и содержат снесённые зоны сцен/канона/линий; v2 — 3 зоны (characters/groups/locations) с
    // авто-размером от контента (см. story-project-hub-flow-layout-model.ts). Схема принимает обе
    // версии на вход (старые сохранённые лейауты не должны падать при чтении/валидации), но
    // применяет к раскладке только v2 — applyStoryCanvasLayoutToFlowNodes игнорирует v1.
    version: z.union([z.literal(1), z.literal(2)]).default(2),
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
    // Ф8: доверенный режим — предложения соавтора применяются сразу, без подтверждения;
    // включается только явным opt-in при симпл-старте или в настройках.
    copilotTrustMode: z.boolean().default(false),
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

const fallbackRuntimePremise =
  'Черновик истории пока не заполнен; опирайся на подготовку сцены и кодекс истории.';
const scenePlayerRoleRuntimeFallback = 'Текущая роль игрока задается подготовкой сцены.';

export function normalizeStoryProjectRuntimeSettings(value: unknown): StoryProjectSettings {
  const configured = storyProjectSettingsSchema.safeParse(value);

  if (configured.success) {
    return configured.data;
  }

  const draft = storyProjectDraftSettingsSchema.safeParse(isRecord(value) ? value : {});
  const draftSettings = draft.success ? draft.data : storyProjectDraftSettingsSchema.parse({});
  const parameters = normalizeStoryParameters(draftSettings.parameters);

  return storyProjectSettingsSchema.parse({
    genre: 'slice-of-life',
    premise: createRuntimePremise(draftSettings),
    tone: createRuntimeTone(parameters),
    playerRole: scenePlayerRoleRuntimeFallback,
    narration: mapStoryParameterNarration(parameters.perspective),
    responseMode: mapStoryParameterResponseMode(parameters.agencyMode),
    choicesPerTurn: parameters.agencyMode === 'open' ? 0 : 3,
    showChoicesByDefault: parameters.agencyMode !== 'open',
    mechanics: storyMechanicsSettingsSchema.parse({}),
    characterAgentsEnabled: false,
    memoryEnabled: draftSettings.memoryEnabled,
    filesEnabled: draftSettings.filesEnabled,
  });
}

function createRuntimePremise(settings: StoryProjectDraftSettings): string {
  const premise = limitProjectSettingText(settings.draftMarkdown, 5000);

  return premise.length > 0 ? premise : fallbackRuntimePremise;
}

function createRuntimeTone(parameters: StoryParameters): string {
  return limitProjectSettingText(
    [
      `Жанры: ${parameters.genres.join(', ')}.`,
      `Тон: ${parameters.toneTags.join(', ')}.`,
      `Темп: ${parameters.pace}.`,
      `Детальность: ${parameters.detailLevel}.`,
      `Рейтинг: ${parameters.rating}.`,
      `Правило жанра: ${parameters.genreDynamics.narratorRule}`,
      parameters.notes.length > 0 ? `Заметки: ${parameters.notes}` : '',
    ].join(' '),
    1000,
  );
}

function mapStoryParameterNarration(
  perspective: StoryParameters['perspective'],
): StoryProjectSettings['narration'] {
  if (perspective === 'first-person' || perspective === 'second-person') {
    return perspective;
  }

  return 'third-person';
}

function mapStoryParameterResponseMode(
  agencyMode: StoryParameters['agencyMode'],
): StoryProjectSettings['responseMode'] {
  if (agencyMode === 'guided') {
    return 'choices';
  }

  if (agencyMode === 'open') {
    return 'freeform';
  }

  return 'hybrid';
}

function limitProjectSettingText(value: string, maxLength: number): string {
  const trimmed = value.trim();

  return trimmed.length > maxLength ? trimmed.slice(0, maxLength).trimEnd() : trimmed;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
