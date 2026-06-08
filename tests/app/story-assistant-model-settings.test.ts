import { describe, expect, it } from 'vitest';
import { parseAssistantModelExtraSettings } from '@shared/assistant-model-settings';
import type { IpcResponse } from '@shared/ipc';
import {
  createStoryAssistantExtraSettingsPatch,
  createStoryAssistantModelSelectionPatch,
  createStoryAssistantProviderSelectionPatch,
  createStoryAssistantTemperaturePatch,
  createStoryAssistantTopPPatch,
  resolveStoryAssistantModelPill,
} from '@features/story/story-assistant-model-settings';

type ProjectAiChatSettings = IpcResponse<'projectAiChats:getSettings'>;
type Provider = IpcResponse<'providers:list'>[number];
type ProviderModel = IpcResponse<'models:getProviderSelections'>['selectedModels'][number];

const timestamp = '2026-06-08T15:30:00.000Z';

describe('story assistant model settings', () => {
  it('creates provider selection patches that clear or preserve the current chat model', () => {
    const currentSettings = projectAiChatSettings({ chatModelId: 'model-keep' });
    const providerModels = [
      providerModel({ id: 'model-first' }),
      providerModel({ id: 'model-keep' }),
    ];

    expect(
      createStoryAssistantProviderSelectionPatch(null, providerModels, currentSettings),
    ).toEqual({
      models: [],
      patch: {
        chatModelId: null,
        providerId: null,
      },
    });
    expect(
      createStoryAssistantProviderSelectionPatch('provider-next', providerModels, currentSettings),
    ).toEqual({
      models: providerModels,
      patch: {
        chatModelId: 'model-keep',
        providerId: 'provider-next',
      },
    });
    expect(
      createStoryAssistantProviderSelectionPatch(
        'provider-next',
        [providerModel({ id: 'model-first' })],
        currentSettings,
      ),
    ).toEqual({
      models: [providerModel({ id: 'model-first' })],
      patch: {
        chatModelId: 'model-first',
        providerId: 'provider-next',
      },
    });
    expect(
      createStoryAssistantProviderSelectionPatch('provider-next', [], currentSettings),
    ).toEqual({
      models: [],
      patch: {
        chatModelId: null,
        providerId: 'provider-next',
      },
    });
  });

  it('creates model selection patches from select values', () => {
    expect(createStoryAssistantModelSelectionPatch('')).toEqual({ chatModelId: null });
    expect(createStoryAssistantModelSelectionPatch('model-fast')).toEqual({
      chatModelId: 'model-fast',
    });
  });

  it('resolves model pill labels for selected provider and model', () => {
    expect(
      resolveStoryAssistantModelPill({
        models: [providerModel({ displayName: '', id: 'model-chat', name: 'Local Chat Name' })],
        providers: [provider()],
        settings: projectAiChatSettings(),
      }),
    ).toEqual({
      ariaLabel: 'Текущая модель: Local Provider / Local Chat Name',
      modelLabel: 'Local Chat Name',
    });
    expect(
      resolveStoryAssistantModelPill({
        models: [],
        providers: [],
        settings: projectAiChatSettings({ chatModelId: 'missing-model', providerId: null }),
      }),
    ).toEqual({
      ariaLabel: 'Текущая модель: Модель',
      modelLabel: 'Модель',
    });
  });

  it('creates clamped custom sampling patches for manual numeric edits', () => {
    const currentSettings = projectAiChatSettings({
      settings: {
        samplingPreset: 'balanced',
        topK: 80,
      },
      temperature: 0.7,
      topP: 0.9,
    });

    const temperaturePatch = createStoryAssistantTemperaturePatch(currentSettings, 2.5);
    const topPPatch = createStoryAssistantTopPPatch(currentSettings, 0);

    expect(temperaturePatch).toEqual({
      settings: expect.objectContaining({
        samplingPreset: 'custom',
        topK: 80,
      }),
      temperature: 2,
    });
    expect(topPPatch).toEqual({
      settings: expect.objectContaining({
        samplingPreset: 'custom',
        topK: 80,
      }),
      topP: 0.01,
    });
    expect(createStoryAssistantTemperaturePatch(currentSettings, Number.NaN)).toBeNull();
    expect(createStoryAssistantTopPPatch(null, 0.5)).toBeNull();
  });

  it('marks extra settings patches as custom unless a preset is explicit', () => {
    const currentSettings = projectAiChatSettings({
      settings: {
        samplingPreset: 'balanced',
      },
    });

    const customPatch = createStoryAssistantExtraSettingsPatch(currentSettings, {
      reasoningEffort: 'medium',
    });
    const presetPatch = createStoryAssistantExtraSettingsPatch(currentSettings, {
      samplingPreset: 'creative',
      topK: 120,
    });

    expect(parseAssistantModelExtraSettings(customPatch?.settings ?? {}).samplingPreset).toBe(
      'custom',
    );
    expect(parseAssistantModelExtraSettings(customPatch?.settings ?? {}).reasoningEffort).toBe(
      'medium',
    );
    expect(parseAssistantModelExtraSettings(presetPatch?.settings ?? {}).samplingPreset).toBe(
      'creative',
    );
    expect(parseAssistantModelExtraSettings(presetPatch?.settings ?? {}).topK).toBe(120);
    expect(createStoryAssistantExtraSettingsPatch(null, { topK: 120 })).toBeNull();
  });
});

function projectAiChatSettings(
  overrides: Partial<ProjectAiChatSettings> = {},
): ProjectAiChatSettings {
  return {
    chatKey: 'story-draft',
    chatModelId: 'model-chat',
    createdAt: timestamp,
    id: 'settings-1',
    projectId: 'project-1',
    providerId: 'provider-local',
    settings: {},
    temperature: 0.7,
    topP: 1,
    updatedAt: timestamp,
    ...overrides,
  };
}

function providerModel(overrides: Partial<ProviderModel> = {}): ProviderModel {
  return {
    contextWindow: 8192,
    createdAt: timestamp,
    displayName: 'Local Chat',
    id: 'model-chat',
    modelType: 'chat',
    name: 'Local Chat',
    providerId: 'provider-local',
    providerModelId: 'local-chat',
    supportsEmbeddings: false,
    supportsStreaming: true,
    supportsVision: false,
    tokenizerProfile: {
      kind: 'estimated',
    },
    updatedAt: timestamp,
    ...overrides,
  };
}

function provider(overrides: Partial<Provider> = {}): Provider {
  return {
    baseUrl: 'http://127.0.0.1:1234/v1',
    createdAt: timestamp,
    enabled: true,
    id: 'provider-local',
    kind: 'openai-compatible',
    name: 'Local Provider',
    settings: {},
    updatedAt: timestamp,
    ...overrides,
  };
}
