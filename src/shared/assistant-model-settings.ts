import { z } from 'zod';

export const ASSISTANT_SAMPLING_PRESET_IDS = ['precise', 'balanced', 'creative', 'custom'] as const;

export const ASSISTANT_RUNTIME_REASONING_EFFORTS = ['minimal', 'low', 'medium', 'high'] as const;

export const ASSISTANT_REASONING_EFFORTS = [
  'auto',
  ...ASSISTANT_RUNTIME_REASONING_EFFORTS,
] as const;

export const assistantSamplingPresetIdSchema = z.enum(ASSISTANT_SAMPLING_PRESET_IDS);

export const assistantRuntimeReasoningEffortSchema = z.enum(ASSISTANT_RUNTIME_REASONING_EFFORTS);

export const assistantReasoningEffortSchema = z.enum(ASSISTANT_REASONING_EFFORTS);

export const assistantModelExtraSettingsSchema = z.object({
  frequencyPenalty: z.number().min(-2).max(2).nullable().default(null),
  maxTokens: z.number().int().min(1).max(32768).nullable().default(null),
  presencePenalty: z.number().min(-2).max(2).nullable().default(null),
  reasoningEffort: assistantReasoningEffortSchema.default('auto'),
  repeatPenalty: z.number().min(0.8).max(2).nullable().default(null),
  samplingPreset: assistantSamplingPresetIdSchema.default('custom'),
  topK: z.number().int().min(1).max(500).nullable().default(null),
});

export type AssistantSamplingPresetId = z.output<typeof assistantSamplingPresetIdSchema>;
export type AssistantReasoningEffort = z.output<typeof assistantReasoningEffortSchema>;
export type AssistantModelExtraSettings = z.output<typeof assistantModelExtraSettingsSchema>;

export type AssistantModelSamplingPreset = {
  readonly description: string;
  readonly id: Exclude<AssistantSamplingPresetId, 'custom'>;
  readonly label: string;
  readonly values: Omit<AssistantModelExtraSettings, 'samplingPreset'> & {
    readonly temperature: number;
    readonly topP: number;
  };
};

export const DEFAULT_ASSISTANT_MODEL_EXTRA_SETTINGS: AssistantModelExtraSettings =
  assistantModelExtraSettingsSchema.parse({});

export const ASSISTANT_MODEL_SAMPLING_PRESETS: readonly AssistantModelSamplingPreset[] = [
  {
    id: 'precise',
    label: 'Точно',
    description: 'Правки полей, JSON, диффы и аккуратные ответы.',
    values: {
      frequencyPenalty: 0.1,
      maxTokens: 2048,
      presencePenalty: 0,
      reasoningEffort: 'auto',
      repeatPenalty: 1.1,
      temperature: 0.2,
      topK: 40,
      topP: 0.9,
    },
  },
  {
    id: 'balanced',
    label: 'Баланс',
    description: 'Обычный чат ассистента и умеренные предложения.',
    values: {
      frequencyPenalty: 0.1,
      maxTokens: 4096,
      presencePenalty: 0.1,
      reasoningEffort: 'auto',
      repeatPenalty: 1.1,
      temperature: 0.65,
      topK: 60,
      topP: 0.92,
    },
  },
  {
    id: 'creative',
    label: 'Креатив',
    description: 'Варианты, лор, персонажи и более смелая генерация.',
    values: {
      frequencyPenalty: 0.3,
      maxTokens: 6144,
      presencePenalty: 0.4,
      reasoningEffort: 'auto',
      repeatPenalty: 1.08,
      temperature: 0.9,
      topK: 100,
      topP: 0.97,
    },
  },
];

export function parseAssistantModelExtraSettings(value: unknown): AssistantModelExtraSettings {
  const parsed = assistantModelExtraSettingsSchema.safeParse(value);

  return parsed.success ? parsed.data : DEFAULT_ASSISTANT_MODEL_EXTRA_SETTINGS;
}

export function getAssistantModelSamplingPreset(
  presetId: AssistantSamplingPresetId,
): AssistantModelSamplingPreset | null {
  return ASSISTANT_MODEL_SAMPLING_PRESETS.find((preset) => preset.id === presetId) ?? null;
}
