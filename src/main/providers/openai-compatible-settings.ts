import { z } from 'zod';
import { OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL, type JsonValue } from '@shared/ipc';
import { assistantRuntimeReasoningEffortSchema } from '@shared/assistant-model-settings';
import { looksLikeRerankerModel } from '@shared/lib/model-classification';
import type { ProviderModelDescriptor } from './types';

const capabilityOverrideSchema = z
  .object({
    modelType: z.enum(['chat', 'embedding', 'vision', 'reranker']).optional(),
    supportsStreaming: z.boolean().optional(),
    supportsVision: z.boolean().optional(),
    supportsEmbeddings: z.boolean().optional(),
    contextWindow: z.number().int().positive().nullable().optional(),
  })
  .strict();

export const openAiCompatibleSettingsSchema = z
  .object({
    apiKey: z.string().trim().default(''),
    baseUrl: z
      .string()
      .trim()
      .url()
      .transform((value) => value.replace(/\/+$/, '')),
    providerLocation: z.enum(['local', 'external']).default('local'),
    timeoutMs: z.number().int().min(1000).max(120000).default(30000),
    frequencyPenalty: z.number().min(-2).max(2).optional(),
    maxTokens: z.number().int().min(1).max(32768).optional(),
    presencePenalty: z.number().min(-2).max(2).optional(),
    reasoningEffort: assistantRuntimeReasoningEffortSchema.optional(),
    repeatPenalty: z.number().min(0.8).max(2).optional(),
    temperature: z.number().min(0).max(2).optional(),
    topK: z.number().int().min(1).max(500).optional(),
    topP: z.number().min(0.01).max(1).optional(),
    externalDataNoticeAcceptedAt: z.string().trim().min(1).optional(),
    capabilityOverrides: z.record(z.string(), capabilityOverrideSchema).default({}),
  })
  .strict();

export type OpenAiCompatibleSettings = z.output<typeof openAiCompatibleSettingsSchema>;

export function isOpenAiCompatibleApiKeySentinel(value: string): boolean {
  return value === OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL;
}

export function parseOpenAiCompatibleSettings(value: JsonValue): OpenAiCompatibleSettings {
  return openAiCompatibleSettingsSchema.parse(value);
}

export function capabilityOverridesToJson(
  overrides: OpenAiCompatibleSettings['capabilityOverrides'],
): JsonValue {
  const entries = Object.entries(overrides).map(([modelId, override]) => {
    const value: Record<string, JsonValue> = {};

    if (override.modelType !== undefined) {
      value.modelType = override.modelType;
    }

    if (override.supportsStreaming !== undefined) {
      value.supportsStreaming = override.supportsStreaming;
    }

    if (override.supportsVision !== undefined) {
      value.supportsVision = override.supportsVision;
    }

    if (override.supportsEmbeddings !== undefined) {
      value.supportsEmbeddings = override.supportsEmbeddings;
    }

    if (override.contextWindow !== undefined) {
      value.contextWindow = override.contextWindow;
    }

    return [modelId, value] as const;
  });

  return Object.fromEntries(entries) as Record<string, JsonValue>;
}

export function redactOpenAiCompatibleSettings(value: JsonValue): JsonValue {
  const parsed = openAiCompatibleSettingsSchema.safeParse(value);

  if (!parsed.success) {
    return { hasApiKey: false, settingsInvalid: true };
  }

  const redacted: Record<string, JsonValue> = {
    hasApiKey: parsed.data.apiKey.length > 0,
    baseUrl: parsed.data.baseUrl,
    providerLocation: parsed.data.providerLocation,
    timeoutMs: parsed.data.timeoutMs,
    externalDataNoticeAcceptedAt: parsed.data.externalDataNoticeAcceptedAt ?? null,
    capabilityOverrides: capabilityOverridesToJson(parsed.data.capabilityOverrides),
  };

  return redacted;
}

export function inferOpenAiCompatibleModelDescriptor(
  modelId: string,
  settings: OpenAiCompatibleSettings,
): ProviderModelDescriptor {
  const lower = modelId.toLowerCase();
  const override = settings.capabilityOverrides[modelId];
  const isReranker = looksLikeRerankerModel(modelId);
  const isEmbedding = lower.includes('embedding');
  const supportsVision = lower.includes('vision');

  return {
    name: modelId,
    modelType:
      override?.modelType ?? (isReranker ? 'reranker' : isEmbedding ? 'embedding' : 'chat'),
    contextWindow: override?.contextWindow ?? null,
    supportsStreaming: override?.supportsStreaming ?? (!isEmbedding && !isReranker),
    supportsVision: override?.supportsVision ?? supportsVision,
    supportsEmbeddings: override?.supportsEmbeddings ?? (isEmbedding && !isReranker),
  };
}
