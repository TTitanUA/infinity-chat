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
type Provider = IpcResponse<'providers:list'>[number];
type ProviderModel = IpcResponse<'models:getProviderSelections'>['selectedModels'][number];
type RuntimeSettings = IpcRequest<'chatRuntime:sendMessage'>['runtimeSettings'];
export type StoryAssistantSettingsPatch = Partial<
  Pick<ProjectAiChatSettings, 'chatModelId' | 'providerId' | 'settings' | 'temperature' | 'topP'>
>;

// Ф7a: перенесена из снесённого черновик-ассистента (тот модуль удалён целиком) — использовалась
// НЕ только им, а всеми drawer-ассистентами с выбором модели/провайдера (character/scene/
// parameters/scene-setup drawer'ы + диалог настроек стадий), поэтому живёт в общем модуле.
export async function loadChatModels(providerId: string): Promise<readonly ProviderModel[]> {
  const providerSelections = await window.infinity.models.getProviderSelections({ providerId });

  return providerSelections.selectedModels.filter((model) => model.modelType === 'chat');
}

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

export function createStoryAssistantProviderSelectionPatch(
  providerId: string | null,
  providerModels: readonly ProviderModel[],
  currentSettings: ProjectAiChatSettings | null,
): {
  readonly models: readonly ProviderModel[];
  readonly patch: Pick<ProjectAiChatSettings, 'chatModelId' | 'providerId'>;
} {
  if (providerId === null) {
    return {
      models: [],
      patch: {
        chatModelId: null,
        providerId: null,
      },
    };
  }

  const currentModelId = currentSettings?.chatModelId ?? null;
  const chatModelId =
    providerModels.find((model) => model.id === currentModelId)?.id ??
    providerModels[0]?.id ??
    null;

  return {
    models: providerModels,
    patch: {
      chatModelId,
      providerId,
    },
  };
}

export function createStoryAssistantModelSelectionPatch(
  value: string,
): Pick<ProjectAiChatSettings, 'chatModelId'> {
  return {
    chatModelId: value.length === 0 ? null : value,
  };
}

export function resolveStoryAssistantModelPill({
  models,
  providers,
  settings,
}: {
  readonly models: readonly ProviderModel[];
  readonly providers: readonly Provider[];
  readonly settings: ProjectAiChatSettings | null;
}): { readonly ariaLabel: string; readonly modelLabel: string } {
  const selectedProvider = providers.find((provider) => provider.id === settings?.providerId);
  const selectedModel = models.find((model) => model.id === settings?.chatModelId);
  const modelLabel = selectedModel?.displayName || selectedModel?.name || 'Модель';

  return {
    ariaLabel: `Текущая модель: ${
      selectedProvider ? `${selectedProvider.name} / ${modelLabel}` : modelLabel
    }`,
    modelLabel,
  };
}

export function createStoryAssistantTemperaturePatch(
  currentSettings: ProjectAiChatSettings | null,
  value: number,
): StoryAssistantSettingsPatch | null {
  if (!Number.isFinite(value) || currentSettings === null) {
    return null;
  }

  return {
    settings: mergeStoryAssistantExtraSettings(currentSettings.settings, {
      samplingPreset: 'custom',
    }),
    temperature: clamp(value, 0, 2),
  };
}

export function createStoryAssistantTopPPatch(
  currentSettings: ProjectAiChatSettings | null,
  value: number,
): StoryAssistantSettingsPatch | null {
  if (!Number.isFinite(value) || currentSettings === null) {
    return null;
  }

  return {
    settings: mergeStoryAssistantExtraSettings(currentSettings.settings, {
      samplingPreset: 'custom',
    }),
    topP: clamp(value, 0.01, 1),
  };
}

export function createStoryAssistantExtraSettingsPatch(
  currentSettings: ProjectAiChatSettings | null,
  patch: Partial<AssistantModelExtraSettings>,
): StoryAssistantSettingsPatch | null {
  if (currentSettings === null) {
    return null;
  }

  return {
    settings: mergeStoryAssistantExtraSettings(currentSettings.settings, {
      ...patch,
      samplingPreset: patch.samplingPreset ?? 'custom',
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

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isJsonObject(value: JsonValue): value is Record<string, JsonValue> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
