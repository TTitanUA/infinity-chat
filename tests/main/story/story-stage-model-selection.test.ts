// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProviderModelRow, ProviderRow, ProjectAiChatSettingsRow } from '@main/db/schema';
import type { ProviderAdapter } from '@main/providers/types';
import { resolveStoryStageCall, type StoryStageCall } from '@main/story/story-stage-model-selection';

const TIMESTAMP = '2026-01-01T00:00:00.000Z';

function fallback(overrides: Partial<StoryStageCall> = {}): StoryStageCall {
  return {
    adapter: fallbackAdapter,
    providerId: 'project-provider',
    model: 'project-model-id',
    settings: { apiKey: 'project-key', temperature: 0.9 },
    ...overrides,
  };
}

const fallbackAdapter = { kind: 'mock' } as unknown as ProviderAdapter;
const roleAdapter = { kind: 'openai-compatible' } as unknown as ProviderAdapter;

function stageRow(overrides: Partial<ProjectAiChatSettingsRow> = {}): ProjectAiChatSettingsRow {
  return {
    id: 'row-1',
    project_id: 'project-1',
    chat_key: 'story-planner',
    provider_id: null,
    chat_model_id: null,
    temperature: 0.4,
    top_p: 0.85,
    settings_json: {},
    created_at: TIMESTAMP,
    updated_at: TIMESTAMP,
    ...overrides,
  };
}

function providerRow(overrides: Partial<ProviderRow> = {}): ProviderRow {
  return {
    id: 'role-provider',
    name: 'Role Provider',
    kind: 'openai-compatible',
    base_url: null,
    enabled: true,
    settings_json: { apiKey: 'role-key', baseUrl: 'https://role.test' },
    created_at: TIMESTAMP,
    updated_at: TIMESTAMP,
    ...overrides,
  };
}

function modelRow(overrides: Partial<ProviderModelRow> = {}): ProviderModelRow {
  return {
    id: 'role-model',
    provider_id: 'role-provider',
    name: 'role-chat',
    provider_model_id: 'role-chat-id',
    display_name: 'Role Chat',
    model_type: 'chat',
    context_window: 8192,
    tokenizer_profile_json: { kind: 'estimated' },
    settings_json: {},
    supports_streaming: true,
    supports_vision: false,
    supports_embeddings: false,
    created_at: TIMESTAMP,
    updated_at: TIMESTAMP,
    ...overrides,
  };
}

function adapterRegistryStub() {
  return { get: vi.fn(() => roleAdapter) };
}

function repositoriesStub(input: {
  readonly provider?: ProviderRow | null;
  readonly model?: ProviderModelRow | null;
}) {
  return {
    providers: {
      getProvider: vi.fn(async () => input.provider ?? null),
      getModel: vi.fn(async () => input.model ?? null),
    },
  };
}

describe('resolveStoryStageCall', () => {
  it('returns the fallback untouched when there is no stage row', async () => {
    const result = await resolveStoryStageCall({
      repositories: repositoriesStub({}),
      adapterRegistry: adapterRegistryStub(),
      stageRow: null,
      fallback: fallback(),
    });

    expect(result).toEqual(fallback());
  });

  it('layers the sampling override onto the fallback when the row has no model', async () => {
    const repositories = repositoriesStub({});
    const result = await resolveStoryStageCall({
      repositories,
      adapterRegistry: adapterRegistryStub(),
      stageRow: stageRow({ provider_id: null, chat_model_id: null }),
      fallback: fallback(),
    });

    // Adapter/providerId/model — из fallback (модель проекта); settings — сэмплинг строки поверх
    // fallback.settings (apiKey сохранён, temperature/topP перезаписаны строкой).
    expect(result.adapter).toBe(fallbackAdapter);
    expect(result.providerId).toBe('project-provider');
    expect(result.model).toBe('project-model-id');
    expect(result.settings).toEqual({ apiKey: 'project-key', temperature: 0.4, topP: 0.85 });
    expect(result.tokenizerProfile).toBeUndefined();
    // Не резолвит провайдера/модель, когда строка не задаёт модель — репозиторий не дёргается.
    expect(repositories.providers.getProvider).not.toHaveBeenCalled();
  });

  it('resolves its own provider+model and layers sampling onto THIS provider base settings', async () => {
    const provider = providerRow();
    const model = modelRow();
    const repositories = repositoriesStub({ provider, model });
    const adapterRegistry = adapterRegistryStub();

    const result = await resolveStoryStageCall({
      repositories,
      adapterRegistry,
      stageRow: stageRow({ provider_id: provider.id, chat_model_id: model.id }),
      fallback: fallback(),
    });

    expect(adapterRegistry.get).toHaveBeenCalledWith('openai-compatible');
    expect(result.adapter).toBe(roleAdapter);
    expect(result.providerId).toBe(provider.id);
    expect(result.model).toBe(model.provider_model_id);
    // База — settings ЭТОГО провайдера (role-key), не fallback.settings (project-key) — иначе строка
    // унаследовала бы чужой apiKey/baseUrl.
    expect(result.settings).toEqual({
      apiKey: 'role-key',
      baseUrl: 'https://role.test',
      temperature: 0.4,
      topP: 0.85,
    });
    expect(result.tokenizerProfile).toEqual({ kind: 'estimated' });
  });

  it('fails soft to the fallback + sampling override when the provider is disabled, and journals it', async () => {
    const disabledProvider = providerRow({ enabled: false });
    const model = modelRow();
    const repositories = repositoriesStub({ provider: disabledProvider, model });
    const journal = { record: vi.fn(async () => null) };

    const result = await resolveStoryStageCall({
      repositories,
      adapterRegistry: adapterRegistryStub(),
      journal,
      stageRow: stageRow({ provider_id: disabledProvider.id, chat_model_id: model.id }),
      fallback: fallback(),
    });

    expect(result.adapter).toBe(fallbackAdapter);
    expect(result.providerId).toBe('project-provider');
    expect(result.model).toBe('project-model-id');
    expect(result.settings).toEqual({ apiKey: 'project-key', temperature: 0.4, topP: 0.85 });
    expect(journal.record).toHaveBeenCalledWith(
      expect.objectContaining({
        level: 'warn',
        area: 'story',
        event: 'story.stage_model_selection.unavailable',
      }),
    );
  });

  it('fails soft when the model belongs to a different provider than the row claims', async () => {
    const provider = providerRow();
    const mismatchedModel = modelRow({ provider_id: 'some-other-provider' });
    const repositories = repositoriesStub({ provider, model: mismatchedModel });

    const result = await resolveStoryStageCall({
      repositories,
      adapterRegistry: adapterRegistryStub(),
      stageRow: stageRow({ provider_id: provider.id, chat_model_id: mismatchedModel.id }),
      fallback: fallback(),
    });

    expect(result.providerId).toBe('project-provider');
  });

  it('fails soft when the model is not a chat model', async () => {
    const provider = providerRow();
    const embeddingModel = modelRow({ model_type: 'embedding' });
    const repositories = repositoriesStub({ provider, model: embeddingModel });

    const result = await resolveStoryStageCall({
      repositories,
      adapterRegistry: adapterRegistryStub(),
      stageRow: stageRow({ provider_id: provider.id, chat_model_id: embeddingModel.id }),
      fallback: fallback(),
    });

    expect(result.providerId).toBe('project-provider');
  });

  it('does not throw when no journal is provided on fail-soft', async () => {
    const repositories = repositoriesStub({ provider: null, model: null });

    await expect(
      resolveStoryStageCall({
        repositories,
        adapterRegistry: adapterRegistryStub(),
        stageRow: stageRow({ provider_id: 'ghost-provider', chat_model_id: 'ghost-model' }),
        fallback: fallback(),
      }),
    ).resolves.toEqual(
      expect.objectContaining({ providerId: 'project-provider', model: 'project-model-id' }),
    );
  });
});
