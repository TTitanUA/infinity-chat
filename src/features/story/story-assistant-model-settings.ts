import {
  ASSISTANT_MODEL_SAMPLING_PRESETS,
  assistantModelExtraSettingsSchema,
  parseAssistantModelExtraSettings,
  type AssistantModelExtraSettings,
  type AssistantModelSamplingPreset,
  type AssistantSamplingPresetId,
} from '@shared/assistant-model-settings';
import type { IpcRequest, IpcResponse, JsonValue } from '@shared/ipc';

type ProjectAiChatSettings = IpcResponse<'projectAiChats:getSettings'>;
type RuntimeSettings = IpcRequest<'chatRuntime:sendMessage'>['runtimeSettings'];

export function buildStoryAssistantRuntimeSettings(
  settings: ProjectAiChatSettings | null,
): RuntimeSettings | undefined {
  if (settings === null || settings.providerId === null || settings.chatModelId === null) {
    return undefined;
  }

  const extraSettings = parseAssistantModelExtraSettings(settings.settings);

  return {
    providerId: settings.providerId,
    chatModelId: settings.chatModelId,
    ...(extraSettings.frequencyPenalty === null
      ? {}
      : { frequencyPenalty: extraSettings.frequencyPenalty }),
    ...(extraSettings.maxTokens === null ? {} : { maxTokens: extraSettings.maxTokens }),
    ...(extraSettings.presencePenalty === null
      ? {}
      : { presencePenalty: extraSettings.presencePenalty }),
    ...(extraSettings.reasoningEffort === 'auto'
      ? {}
      : { reasoningEffort: extraSettings.reasoningEffort }),
    ...(extraSettings.repeatPenalty === null ? {} : { repeatPenalty: extraSettings.repeatPenalty }),
    temperature: settings.temperature,
    ...(extraSettings.topK === null ? {} : { topK: extraSettings.topK }),
    topP: settings.topP,
  };
}

export function createStoryAssistantPresetPatch(
  currentSettings: JsonValue,
  presetId: Exclude<AssistantSamplingPresetId, 'custom'>,
): Pick<ProjectAiChatSettings, 'temperature' | 'topP'> & { readonly settings: JsonValue } {
  const preset = ASSISTANT_MODEL_SAMPLING_PRESETS.find((entry) => entry.id === presetId);

  if (preset === undefined) {
    throw new RangeError(`Unknown assistant sampling preset: ${presetId}`);
  }

  return {
    temperature: preset.values.temperature,
    topP: preset.values.topP,
    settings: mergeStoryAssistantExtraSettings(currentSettings, {
      frequencyPenalty: preset.values.frequencyPenalty,
      maxTokens: preset.values.maxTokens,
      presencePenalty: preset.values.presencePenalty,
      reasoningEffort: preset.values.reasoningEffort,
      repeatPenalty: preset.values.repeatPenalty,
      samplingPreset: preset.id,
      topK: preset.values.topK,
    }),
  };
}

export function mergeStoryAssistantExtraSettings(
  currentSettings: JsonValue,
  patch: Partial<AssistantModelExtraSettings>,
): JsonValue {
  const base = isJsonObject(currentSettings) ? { ...currentSettings } : {};
  const currentExtra = parseAssistantModelExtraSettings(currentSettings);
  const nextExtra = assistantModelExtraSettingsSchema.parse({
    ...currentExtra,
    ...patch,
  });

  return {
    ...base,
    frequencyPenalty: nextExtra.frequencyPenalty,
    maxTokens: nextExtra.maxTokens,
    presencePenalty: nextExtra.presencePenalty,
    reasoningEffort: nextExtra.reasoningEffort,
    repeatPenalty: nextExtra.repeatPenalty,
    samplingPreset: nextExtra.samplingPreset,
    topK: nextExtra.topK,
  };
}

export function resolveActiveStoryAssistantPreset(
  settings: ProjectAiChatSettings | null,
): AssistantModelSamplingPreset | null {
  if (settings === null) {
    return null;
  }

  const extraSettings = parseAssistantModelExtraSettings(settings.settings);

  return (
    ASSISTANT_MODEL_SAMPLING_PRESETS.find((preset) =>
      presetMatchesSettings(preset, settings, extraSettings),
    ) ?? null
  );
}

function presetMatchesSettings(
  preset: AssistantModelSamplingPreset,
  settings: ProjectAiChatSettings,
  extraSettings: AssistantModelExtraSettings,
): boolean {
  return (
    extraSettings.samplingPreset === preset.id &&
    numbersEqual(settings.temperature, preset.values.temperature) &&
    numbersEqual(settings.topP, preset.values.topP) &&
    nullableNumbersEqual(extraSettings.frequencyPenalty, preset.values.frequencyPenalty) &&
    nullableNumbersEqual(extraSettings.maxTokens, preset.values.maxTokens) &&
    nullableNumbersEqual(extraSettings.presencePenalty, preset.values.presencePenalty) &&
    extraSettings.reasoningEffort === preset.values.reasoningEffort &&
    nullableNumbersEqual(extraSettings.repeatPenalty, preset.values.repeatPenalty) &&
    nullableNumbersEqual(extraSettings.topK, preset.values.topK)
  );
}

function numbersEqual(left: number, right: number): boolean {
  return Math.abs(left - right) < 0.0001;
}

function nullableNumbersEqual(left: number | null, right: number | null): boolean {
  return left === null || right === null ? left === right : numbersEqual(left, right);
}

function isJsonObject(value: JsonValue): value is Record<string, JsonValue> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
