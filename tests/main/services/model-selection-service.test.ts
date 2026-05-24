// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { Repositories } from '@main/db/repositories';
import type { ProviderModelRow, ProviderRow } from '@main/db/schema';
import { createModelSelectionService } from '@main/services/model-selection-service';

const timestamp = '2026-05-20T10:00:00.000Z';

function createProvider(overrides: Partial<ProviderRow> = {}): ProviderRow {
  return {
    base_url: null,
    created_at: timestamp,
    enabled: true,
    id: 'provider-1',
    kind: 'mock',
    name: 'Mock Provider',
    settings_json: {},
    updated_at: timestamp,
    ...overrides,
  };
}

function createModel(overrides: Partial<ProviderModelRow> = {}): ProviderModelRow {
  return {
    context_window: null,
    created_at: timestamp,
    id: 'model-1',
    model_type: 'chat',
    display_name: 'mock-chat',
    name: 'mock-chat',
    provider_id: 'provider-1',
    provider_model_id: 'mock-chat',
    settings_json: {},
    supports_embeddings: false,
    supports_streaming: false,
    supports_vision: false,
    tokenizer_profile_json: {
      kind: 'estimated',
    },
    updated_at: timestamp,
    ...overrides,
  };
}

describe('model selection service', () => {
  it('accepts embedding defaults for chat models that support embeddings', async () => {
    const appSettings = {
      get: vi.fn().mockResolvedValue(null),
      set: vi.fn().mockResolvedValue(undefined),
    };
    const repositories = {
      appSettings,
      providers: {
        getProvider: vi.fn().mockResolvedValue(createProvider()),
        listModels: vi.fn().mockResolvedValue([
          createModel({
            id: 'chat-embeddings',
            supports_embeddings: true,
          }),
        ]),
      },
    } as unknown as Repositories;
    const service = createModelSelectionService(repositories);

    await expect(
      service.setDefaultSelection({
        providerId: 'provider-1',
        chatModelId: 'chat-embeddings',
        embeddingModelId: 'chat-embeddings',
        rerankerModelId: null,
      }),
    ).resolves.toEqual({
      providerId: 'provider-1',
      chatModelId: 'chat-embeddings',
      embeddingModelId: 'chat-embeddings',
      rerankerModelId: null,
    });
    expect(appSettings.set).toHaveBeenCalledWith('defaultModels', {
      providerId: 'provider-1',
      chatModelId: 'chat-embeddings',
      embeddingModelId: 'chat-embeddings',
      rerankerModelId: null,
    });
  });

  it('sets the default provider and preserves only defaults from that provider', async () => {
    const otherChat = createModel({ id: 'other-chat', provider_id: 'provider-2' });
    const providerChat = createModel({ id: 'provider-chat' });
    const appSettings = createAppSettingsMock({
      defaultModels: {
        providerId: 'provider-2',
        chatModelId: otherChat.id,
        embeddingModelId: providerChat.id,
        rerankerModelId: providerChat.id,
      },
    });
    const repositories = createRepositoriesMock({
      appSettings,
      providers: [createProvider()],
      models: [providerChat, otherChat],
    });
    const service = createModelSelectionService(repositories);

    await expect(service.setDefaultProvider({ providerId: 'provider-1' })).resolves.toEqual({
      providerId: 'provider-1',
      chatModelId: null,
      embeddingModelId: providerChat.id,
      rerankerModelId: providerChat.id,
    });
    expect(appSettings.set).toHaveBeenCalledWith('defaultModels', {
      providerId: 'provider-1',
      chatModelId: null,
      embeddingModelId: providerChat.id,
      rerankerModelId: providerChat.id,
    });
  });

  it('clears provider and model defaults when the default provider is unset', async () => {
    const appSettings = createAppSettingsMock({
      defaultModels: {
        providerId: 'provider-1',
        chatModelId: 'chat-1',
        embeddingModelId: 'embedding-1',
        rerankerModelId: 'reranker-1',
      },
    });
    const service = createModelSelectionService(
      createRepositoriesMock({ appSettings, providers: [], models: [] }),
    );

    await expect(service.setDefaultProvider({ providerId: null })).resolves.toEqual({
      providerId: null,
      chatModelId: null,
      embeddingModelId: null,
      rerankerModelId: null,
    });
    expect(appSettings.set).toHaveBeenCalledWith('defaultModels', {
      providerId: null,
      chatModelId: null,
      embeddingModelId: null,
      rerankerModelId: null,
    });
  });

  it('rejects missing or disabled default providers', async () => {
    const disabled = createProvider({ enabled: false });

    await expect(
      createModelSelectionService(
        createRepositoriesMock({ providers: [], models: [] }),
      ).setDefaultProvider({ providerId: 'missing-provider' }),
    ).rejects.toThrow(new RangeError('Выбранный провайдер недоступен.'));
    await expect(
      createModelSelectionService(
        createRepositoriesMock({ providers: [disabled], models: [] }),
      ).setDefaultProvider({ providerId: disabled.id }),
    ).rejects.toThrow(new RangeError('Выбранный провайдер недоступен.'));
  });

  it('adds a free-form provider model, selects it, and makes it default for its type', async () => {
    const appSettings = createAppSettingsMock();
    const repositories = createRepositoriesMock({
      appSettings,
      providers: [createProvider()],
      models: [],
    });
    const service = createModelSelectionService(repositories);

    const added = await service.addProviderModel({
      providerId: 'provider-1',
      providerModelId: '  custom-chat  ',
      displayName: '  Custom Chat  ',
      modelType: 'chat',
      tokenLimit: 8096,
    });

    expect(added).toEqual(
      expect.objectContaining({
        providerId: 'provider-1',
        providerModelId: 'custom-chat',
        displayName: 'Custom Chat',
        name: 'Custom Chat',
        modelType: 'chat',
        contextWindow: 8096,
        supportsStreaming: true,
        supportsEmbeddings: false,
      }),
    );
    expect(repositories.providers.createModel).toHaveBeenCalledWith({
      providerId: 'provider-1',
      name: 'Custom Chat',
      providerModelId: 'custom-chat',
      displayName: 'Custom Chat',
      modelType: 'chat',
      contextWindow: 8096,
      tokenizerProfile: {
        kind: 'estimated',
      },
      supportsStreaming: true,
      supportsVision: false,
      supportsEmbeddings: false,
    });
    expect(appSettings.set).toHaveBeenCalledWith('providerModelSelections', {
      'provider-1': {
        selectedChatModelIds: [added.id],
        selectedEmbeddingModelIds: [],
        selectedRerankerModelIds: [],
      },
    });
    expect(appSettings.set).toHaveBeenCalledWith('defaultModels', {
      providerId: 'provider-1',
      chatModelId: added.id,
      embeddingModelId: null,
      rerankerModelId: null,
    });
  });

  it('forwards tokenizer profile when adding a free-form provider model', async () => {
    const repositories = createRepositoriesMock({
      providers: [createProvider()],
      models: [],
    });
    const service = createModelSelectionService(repositories);

    const added = await service.addProviderModel({
      providerId: 'provider-1',
      providerModelId: 'qwen/qwen3',
      displayName: 'Qwen 3',
      modelType: 'chat',
      tokenLimit: 32768,
      tokenizerProfile: {
        kind: 'hf',
        tokenizerId: 'Qwen/Qwen3-8B',
        localOnly: true,
        trustRemoteCode: false,
        chatTemplate: 'auto',
      },
    });

    expect(repositories.providers.createModel).toHaveBeenCalledWith(
      expect.objectContaining({
        providerId: 'provider-1',
        providerModelId: 'qwen/qwen3',
        tokenizerProfile: {
          kind: 'hf',
          tokenizerId: 'Qwen/Qwen3-8B',
          localOnly: true,
          trustRemoteCode: false,
          chatTemplate: 'auto',
        },
      }),
    );
    expect(added.tokenizerProfile).toEqual({
      kind: 'hf',
      tokenizerId: 'Qwen/Qwen3-8B',
      localOnly: true,
      trustRemoteCode: false,
      chatTemplate: 'auto',
    });
  });

  it('adds a free-form reranker model, selects it, and makes it the reranker default', async () => {
    const appSettings = createAppSettingsMock();
    const repositories = createRepositoriesMock({
      appSettings,
      providers: [createProvider()],
      models: [],
    });
    const service = createModelSelectionService(repositories);

    const added = await service.addProviderModel({
      providerId: 'provider-1',
      providerModelId: '  custom-reranker  ',
      displayName: '  Custom Reranker  ',
      modelType: 'reranker',
      tokenLimit: 4096,
      rerankerSettings: {
        endpoint: ' https://rerank.example.test/v1/rerank ',
        apiKey: ' secret-rerank-key ',
        model: ' bge-reranker-v2-m3 ',
      },
    } as Parameters<typeof service.addProviderModel>[0] & {
      rerankerSettings: { endpoint: string; apiKey: string; model: string };
    });

    expect(added).toEqual(
      expect.objectContaining({
        providerId: 'provider-1',
        providerModelId: 'custom-reranker',
        displayName: 'Custom Reranker',
        modelType: 'reranker',
        contextWindow: 4096,
        supportsStreaming: false,
        supportsEmbeddings: false,
        rerankerSettings: {
          endpoint: 'https://rerank.example.test/v1/rerank',
          model: 'bge-reranker-v2-m3',
          hasApiKey: true,
        },
      }),
    );
    expect(repositories.providers.createModel).toHaveBeenCalledWith({
      providerId: 'provider-1',
      name: 'Custom Reranker',
      providerModelId: 'custom-reranker',
      displayName: 'Custom Reranker',
      modelType: 'reranker',
      contextWindow: 4096,
      tokenizerProfile: {
        kind: 'estimated',
      },
      settings: {
        reranker: {
          endpoint: 'https://rerank.example.test/v1/rerank',
          apiKey: 'secret-rerank-key',
          model: 'bge-reranker-v2-m3',
        },
      },
      supportsStreaming: false,
      supportsVision: false,
      supportsEmbeddings: false,
    });
    expect(appSettings.set).toHaveBeenCalledWith('providerModelSelections', {
      'provider-1': {
        selectedChatModelIds: [],
        selectedEmbeddingModelIds: [],
        selectedRerankerModelIds: [added.id],
      },
    });
    expect(appSettings.set).toHaveBeenCalledWith('defaultModels', {
      providerId: 'provider-1',
      chatModelId: null,
      embeddingModelId: null,
      rerankerModelId: added.id,
    });
  });

  it('reuses an existing compatible synced model row without reclassifying it', async () => {
    const existing = createModel({
      id: 'synced-model',
      display_name: 'Synced Chat',
      name: 'Synced Chat',
      provider_model_id: 'synced-chat',
      supports_streaming: false,
      supports_vision: true,
      supports_embeddings: true,
    });
    const repositories = createRepositoriesMock({
      providers: [createProvider()],
      models: [existing],
    });
    const service = createModelSelectionService(repositories);

    const added = await service.addProviderModel({
      providerId: 'provider-1',
      providerModelId: 'synced-chat',
      displayName: 'Friendly Synced Chat',
      modelType: 'chat',
      tokenLimit: 12000,
    });

    expect(added.id).toBe(existing.id);
    expect(added.displayName).toBe('Friendly Synced Chat');
    expect(added).toEqual(
      expect.objectContaining({
        modelType: 'chat',
        contextWindow: 12000,
        supportsStreaming: false,
        supportsVision: true,
        supportsEmbeddings: true,
      }),
    );
    expect(repositories.providers.createModel).not.toHaveBeenCalled();
    expect(repositories.providers.updateModel).toHaveBeenCalledWith({
      id: existing.id,
      displayName: 'Friendly Synced Chat',
      contextWindow: 12000,
    });
  });

  it('preserves tokenizer profile when re-selecting an existing model without an explicit profile', async () => {
    const existing = createModel({
      id: 'synced-qwen',
      display_name: 'Synced Qwen',
      name: 'Synced Qwen',
      provider_model_id: 'qwen/qwen3',
      tokenizer_profile_json: {
        kind: 'hf',
        tokenizerId: 'Qwen/Qwen3-8B',
        localOnly: true,
        trustRemoteCode: false,
        chatTemplate: 'auto',
      },
    });
    const repositories = createRepositoriesMock({
      providers: [createProvider()],
      models: [existing],
    });
    const service = createModelSelectionService(repositories);

    await service.addProviderModel({
      providerId: 'provider-1',
      providerModelId: 'qwen/qwen3',
      displayName: 'Qwen 3',
      modelType: 'chat',
      tokenLimit: 32768,
    });

    expect(repositories.providers.updateModel).toHaveBeenCalledWith({
      id: existing.id,
      displayName: 'Qwen 3',
      contextWindow: 32768,
    });
  });

  it('forwards explicit Hugging Face tokenizer profile when selecting an existing model', async () => {
    const existing = createModel({
      id: 'synced-qwen',
      display_name: 'Synced Qwen',
      name: 'Synced Qwen',
      provider_model_id: 'qwen/qwen3',
    });
    const repositories = createRepositoriesMock({
      providers: [createProvider()],
      models: [existing],
    });
    const service = createModelSelectionService(repositories);

    await service.addProviderModel({
      providerId: 'provider-1',
      providerModelId: 'qwen/qwen3',
      displayName: 'Qwen 3',
      modelType: 'chat',
      tokenLimit: 32768,
      tokenizerProfile: {
        kind: 'hf',
        tokenizerId: 'Qwen/Qwen3-8B',
        localOnly: true,
        trustRemoteCode: false,
        chatTemplate: 'auto',
      },
    });

    expect(repositories.providers.updateModel).toHaveBeenCalledWith({
      id: existing.id,
      displayName: 'Qwen 3',
      contextWindow: 32768,
      tokenizerProfile: {
        kind: 'hf',
        tokenizerId: 'Qwen/Qwen3-8B',
        localOnly: true,
        trustRemoteCode: false,
        chatTemplate: 'auto',
      },
    });
  });

  it('resets tokenizer profile to estimated when selecting an existing model with explicit estimated profile', async () => {
    const existing = createModel({
      id: 'ipc-parsed-qwen',
      display_name: 'Synced Qwen',
      name: 'Synced Qwen',
      provider_model_id: 'qwen/qwen3',
      tokenizer_profile_json: {
        kind: 'hf',
        tokenizerId: 'Qwen/Qwen3-8B',
        localOnly: true,
        trustRemoteCode: false,
        chatTemplate: 'auto',
      },
    });
    const repositories = createRepositoriesMock({
      providers: [createProvider()],
      models: [existing],
    });
    const service = createModelSelectionService(repositories);

    await service.addProviderModel({
      providerId: 'provider-1',
      providerModelId: 'qwen/qwen3',
      displayName: 'Qwen 3',
      modelType: 'chat',
      tokenLimit: 32768,
      tokenizerProfile: {
        kind: 'estimated',
      },
    });

    expect(repositories.providers.updateModel).toHaveBeenCalledWith({
      id: existing.id,
      displayName: 'Qwen 3',
      contextWindow: 32768,
      tokenizerProfile: {
        kind: 'estimated',
      },
    });
    await expect(repositories.providers.getModel(existing.id)).resolves.toEqual(
      expect.objectContaining({
        tokenizer_profile_json: {
          kind: 'estimated',
        },
      }),
    );
  });

  it('reuses an existing embeddings-capable chat row for embeddings without changing chat defaults', async () => {
    const existing = createModel({
      id: 'chat-embeddings',
      context_window: 8192,
      display_name: 'Synced Chat Embeddings',
      name: 'Synced Chat Embeddings',
      provider_model_id: 'chat-embeddings',
      supports_streaming: true,
      supports_vision: true,
      supports_embeddings: true,
    });
    const appSettings = createAppSettingsMock({
      defaultModels: {
        providerId: 'provider-1',
        chatModelId: existing.id,
        embeddingModelId: null,
        rerankerModelId: null,
      },
    });
    const repositories = createRepositoriesMock({
      appSettings,
      providers: [createProvider()],
      models: [existing],
    });
    const service = createModelSelectionService(repositories);

    const added = await service.addProviderModel({
      providerId: 'provider-1',
      providerModelId: 'chat-embeddings',
      displayName: 'Friendly Embeddings',
      modelType: 'embedding',
      tokenLimit: 16384,
    });

    expect(added).toEqual(
      expect.objectContaining({
        id: existing.id,
        modelType: 'chat',
        displayName: 'Friendly Embeddings',
        contextWindow: 16384,
        supportsStreaming: true,
        supportsVision: true,
        supportsEmbeddings: true,
      }),
    );
    expect(repositories.providers.updateModel).toHaveBeenCalledWith({
      id: existing.id,
      displayName: 'Friendly Embeddings',
      contextWindow: 16384,
    });
    expect(appSettings.set).toHaveBeenCalledWith('providerModelSelections', {
      'provider-1': {
        selectedChatModelIds: [],
        selectedEmbeddingModelIds: [existing.id],
        selectedRerankerModelIds: [],
      },
    });
    expect(appSettings.set).toHaveBeenCalledWith('defaultModels', {
      providerId: 'provider-1',
      chatModelId: existing.id,
      embeddingModelId: existing.id,
      rerankerModelId: null,
    });
  });

  it('reuses an embedding-typed reranker row for reranker selections', async () => {
    const existing = createModel({
      id: 'embedding-reranker',
      context_window: 8192,
      display_name: 'Synced BGE Reranker',
      name: 'text-embedding-bge-reranker-v2-m3',
      provider_model_id: 'text-embedding-bge-reranker-v2-m3',
      model_type: 'embedding',
      supports_embeddings: true,
    });
    const appSettings = createAppSettingsMock({
      defaultModels: {
        providerId: 'provider-1',
        chatModelId: null,
        embeddingModelId: null,
        rerankerModelId: null,
      },
    });
    const repositories = createRepositoriesMock({
      appSettings,
      providers: [createProvider()],
      models: [existing],
    });
    const service = createModelSelectionService(repositories);

    const added = await service.addProviderModel({
      providerId: 'provider-1',
      providerModelId: 'text-embedding-bge-reranker-v2-m3',
      displayName: 'Friendly BGE Reranker',
      modelType: 'reranker',
      tokenLimit: 4096,
      rerankerSettings: {
        endpoint: 'https://rerank.example.test/v1/rerank',
        apiKey: '',
        model: 'bge-reranker-v2-m3',
      },
    });

    expect(added).toEqual(
      expect.objectContaining({
        id: existing.id,
        modelType: 'embedding',
        displayName: 'Friendly BGE Reranker',
        contextWindow: 4096,
        supportsEmbeddings: true,
      }),
    );
    expect(repositories.providers.updateModel).toHaveBeenCalledWith({
      id: existing.id,
      displayName: 'Friendly BGE Reranker',
      contextWindow: 4096,
      settings: {
        reranker: {
          endpoint: 'https://rerank.example.test/v1/rerank',
          apiKey: '',
          model: 'bge-reranker-v2-m3',
        },
      },
    });
    expect(appSettings.set).toHaveBeenCalledWith('providerModelSelections', {
      'provider-1': {
        selectedChatModelIds: [],
        selectedEmbeddingModelIds: [],
        selectedRerankerModelIds: [existing.id],
      },
    });
    expect(appSettings.set).toHaveBeenCalledWith('defaultModels', {
      providerId: 'provider-1',
      chatModelId: null,
      embeddingModelId: null,
      rerankerModelId: existing.id,
    });
    await expect(
      service.setDefaultSelection({
        providerId: 'provider-1',
        chatModelId: null,
        embeddingModelId: null,
        rerankerModelId: existing.id,
      }),
    ).resolves.toEqual({
      providerId: 'provider-1',
      chatModelId: null,
      embeddingModelId: null,
      rerankerModelId: existing.id,
    });
  });

  it('rejects adding an incompatible model type for an existing synced row', async () => {
    const existing = createModel({
      id: 'synced-chat',
      provider_model_id: 'synced-chat',
      supports_embeddings: false,
    });
    const appSettings = createAppSettingsMock({
      defaultModels: {
        providerId: 'provider-1',
        chatModelId: existing.id,
        embeddingModelId: null,
        rerankerModelId: null,
      },
    });
    const repositories = createRepositoriesMock({
      appSettings,
      providers: [createProvider()],
      models: [existing],
    });
    const service = createModelSelectionService(repositories);

    await expect(
      service.addProviderModel({
        providerId: 'provider-1',
        providerModelId: 'synced-chat',
        displayName: 'Wrong Embedding',
        modelType: 'embedding',
        tokenLimit: 4096,
      }),
    ).rejects.toThrow(new RangeError('Эта модель уже существует с несовместимым типом.'));
    expect(repositories.providers.updateModel).not.toHaveBeenCalled();
    expect(appSettings.set).not.toHaveBeenCalledWith('defaultModels', {
      providerId: 'provider-1',
      chatModelId: null,
      embeddingModelId: existing.id,
      rerankerModelId: null,
    });
  });

  it('updates display name and token limit without changing provider model id', async () => {
    const model = createModel({
      id: 'model-1',
      provider_model_id: 'real-provider-id',
    });
    const repositories = createRepositoriesMock({
      providers: [createProvider()],
      models: [model],
    });
    const service = createModelSelectionService(repositories);

    const updated = await service.updateProviderModel({
      modelId: model.id,
      displayName: 'Updated Name',
      tokenLimit: 32768,
    });

    expect(updated).toEqual(
      expect.objectContaining({
        id: model.id,
        providerModelId: 'real-provider-id',
        displayName: 'Updated Name',
        contextWindow: 32768,
      }),
    );
    expect(repositories.providers.updateModel).toHaveBeenCalledWith({
      id: model.id,
      displayName: 'Updated Name',
      contextWindow: 32768,
    });
  });

  it('updates reranker connection settings and preserves an existing API key sentinel', async () => {
    const model = createModel({
      id: 'reranker-model-1',
      model_type: 'reranker',
      provider_model_id: 'real-reranker-id',
      settings_json: {
        reranker: {
          endpoint: 'https://old-rerank.example.test/v1/rerank',
          apiKey: 'existing-rerank-key',
          model: 'old-reranker',
        },
      },
    });
    const repositories = createRepositoriesMock({
      providers: [createProvider()],
      models: [model],
    });
    const service = createModelSelectionService(repositories);

    const updated = await service.updateProviderModel({
      modelId: model.id,
      displayName: 'Updated Reranker',
      tokenLimit: 8192,
      rerankerSettings: {
        endpoint: 'https://new-rerank.example.test/v1/rerank',
        apiKey: '__keep_existing__',
        model: 'new-reranker',
      },
    } as Parameters<typeof service.updateProviderModel>[0] & {
      rerankerSettings: { endpoint: string; apiKey: string; model: string };
    });

    expect(updated).toEqual(
      expect.objectContaining({
        displayName: 'Updated Reranker',
        contextWindow: 8192,
        rerankerSettings: {
          endpoint: 'https://new-rerank.example.test/v1/rerank',
          model: 'new-reranker',
          hasApiKey: true,
        },
      }),
    );
    expect(repositories.providers.updateModel).toHaveBeenCalledWith({
      id: model.id,
      displayName: 'Updated Reranker',
      contextWindow: 8192,
      settings: {
        reranker: {
          endpoint: 'https://new-rerank.example.test/v1/rerank',
          apiKey: 'existing-rerank-key',
          model: 'new-reranker',
        },
      },
    });
  });

  it('forwards tokenizer profile when updating a provider model', async () => {
    const model = createModel({
      id: 'model-1',
      provider_model_id: 'qwen/qwen3',
    });
    const repositories = createRepositoriesMock({
      providers: [createProvider()],
      models: [model],
    });
    const service = createModelSelectionService(repositories);

    await service.updateProviderModel({
      modelId: model.id,
      displayName: 'Qwen 3',
      tokenLimit: 32768,
      tokenizerProfile: {
        kind: 'hf',
        tokenizerId: 'Qwen/Qwen3-8B',
        localOnly: true,
        trustRemoteCode: false,
        chatTemplate: 'auto',
      },
    });

    expect(repositories.providers.updateModel).toHaveBeenCalledWith({
      id: model.id,
      displayName: 'Qwen 3',
      contextWindow: 32768,
      tokenizerProfile: {
        kind: 'hf',
        tokenizerId: 'Qwen/Qwen3-8B',
        localOnly: true,
        trustRemoteCode: false,
        chatTemplate: 'auto',
      },
    });
  });

  it('returns only selected model rows and current defaults for a provider', async () => {
    const selected = createModel({ id: 'selected-chat' });
    const selectedReranker = createModel({ id: 'selected-reranker', model_type: 'reranker' });
    const unselected = createModel({ id: 'unselected-chat' });
    const appSettings = createAppSettingsMock({
      defaultModels: {
        providerId: 'provider-1',
        chatModelId: selected.id,
        embeddingModelId: null,
        rerankerModelId: selectedReranker.id,
      },
      providerModelSelections: {
        'provider-1': {
          selectedChatModelIds: [selected.id, selected.id],
          selectedEmbeddingModelIds: [],
          selectedRerankerModelIds: [selectedReranker.id],
        },
      },
    });
    const service = createModelSelectionService(
      createRepositoriesMock({
        appSettings,
        providers: [createProvider()],
        models: [selected, selectedReranker, unselected],
      }),
    );

    await expect(
      service.getProviderSelections({ providerId: 'provider-1' }),
    ).resolves.toMatchObject({
      providerId: 'provider-1',
      selectedModels: [
        expect.objectContaining({ id: selected.id }),
        expect.objectContaining({ id: selectedReranker.id }),
      ],
      defaultChatModelId: selected.id,
      defaultEmbeddingModelId: null,
      defaultRerankerModelId: selectedReranker.id,
    });
  });

  it('removes a provider model selection and clears matching defaults', async () => {
    const chat = createModel({ id: 'chat-1' });
    const embedding = createModel({ id: 'embedding-1', model_type: 'embedding' });
    const appSettings = createAppSettingsMock({
      defaultModels: {
        providerId: 'provider-1',
        chatModelId: chat.id,
        embeddingModelId: embedding.id,
        rerankerModelId: null,
      },
      providerModelSelections: {
        'provider-1': {
          selectedChatModelIds: [chat.id],
          selectedEmbeddingModelIds: [embedding.id],
          selectedRerankerModelIds: [],
        },
      },
    });
    const service = createModelSelectionService(
      createRepositoriesMock({
        appSettings,
        providers: [createProvider()],
        models: [chat, embedding],
      }),
    );

    await expect(
      service.removeProviderModelSelection({ providerId: 'provider-1', modelId: chat.id }),
    ).resolves.toEqual({ providerId: 'provider-1' });
    expect(appSettings.set).toHaveBeenCalledWith('providerModelSelections', {
      'provider-1': {
        selectedChatModelIds: [],
        selectedEmbeddingModelIds: [embedding.id],
        selectedRerankerModelIds: [],
      },
    });
    expect(appSettings.set).toHaveBeenCalledWith('defaultModels', {
      providerId: 'provider-1',
      chatModelId: null,
      embeddingModelId: embedding.id,
      rerankerModelId: null,
    });
  });

  it('rejects default provider models that are not selected for the provider type', async () => {
    const chat = createModel({ id: 'chat-1' });
    const appSettings = createAppSettingsMock({
      defaultModels: {
        providerId: 'provider-1',
        chatModelId: null,
        embeddingModelId: null,
        rerankerModelId: null,
      },
      providerModelSelections: {
        'provider-1': {
          selectedChatModelIds: [],
          selectedEmbeddingModelIds: [],
          selectedRerankerModelIds: [],
        },
      },
    });
    const service = createModelSelectionService(
      createRepositoriesMock({
        appSettings,
        providers: [createProvider()],
        models: [chat],
      }),
    );

    await expect(
      service.setDefaultProviderModel({
        providerId: 'provider-1',
        modelType: 'chat',
        modelId: chat.id,
      }),
    ).rejects.toThrow(new RangeError('Выбранная модель не добавлена для этого провайдера.'));
  });
});

function createAppSettingsMock(initial: Record<string, unknown> = {}) {
  const values = new Map<string, unknown>(Object.entries(initial));

  return {
    get: vi.fn(async (key: string) => values.get(key) ?? null),
    set: vi.fn(async (key: string, value: unknown) => {
      values.set(key, value);
    }),
  };
}

function createRepositoriesMock(input: {
  readonly appSettings?: ReturnType<typeof createAppSettingsMock>;
  readonly providers?: ProviderRow[];
  readonly models?: ProviderModelRow[];
} = {}): Repositories {
  const providers = input.providers ?? [createProvider()];
  const models = [...(input.models ?? [])];
  const appSettings = input.appSettings ?? createAppSettingsMock();

  return {
    appSettings,
    providers: {
      createModel: vi.fn(async (modelInput) => {
        const row = createModel({
          id: `model-${models.length + 1}`,
          provider_id: modelInput.providerId,
          provider_model_id: modelInput.providerModelId ?? modelInput.name,
          display_name: modelInput.displayName ?? modelInput.name,
          name: modelInput.displayName ?? modelInput.name,
          model_type: modelInput.modelType,
          context_window: modelInput.contextWindow ?? null,
        supports_streaming: modelInput.supportsStreaming ?? false,
        supports_vision: modelInput.supportsVision ?? false,
        supports_embeddings: modelInput.supportsEmbeddings ?? false,
        settings_json: modelInput.settings ?? {},
        tokenizer_profile_json: modelInput.tokenizerProfile ?? { kind: 'estimated' },
      });
        models.push(row);

        return row;
      }),
      findModelByProviderModelId: vi.fn(async ({ providerId, providerModelId }) => {
        return (
          models.find(
            (model) =>
              model.provider_id === providerId && model.provider_model_id === providerModelId,
          ) ?? null
        );
      }),
      getProvider: vi.fn(
        async (id: string) => providers.find((provider) => provider.id === id) ?? null,
      ),
      getModel: vi.fn(async (id: string) => models.find((model) => model.id === id) ?? null),
      listModels: vi.fn(async (providerId: string) =>
        models.filter((model) => model.provider_id === providerId),
      ),
      updateModel: vi.fn(
        async ({
          id,
          displayName,
          contextWindow,
          modelType,
          supportsStreaming,
          supportsVision,
          supportsEmbeddings,
          settings,
          tokenizerProfile,
        }) => {
          const index = models.findIndex((model) => model.id === id);

          if (index < 0) {
            throw new Error('Model not found.');
          }

          const existing = models[index]!;
          const updated = {
            ...existing,
            ...(displayName === undefined
              ? {}
              : { name: displayName, display_name: displayName }),
            ...(contextWindow === undefined ? {} : { context_window: contextWindow }),
            ...(modelType === undefined ? {} : { model_type: modelType }),
            ...(supportsStreaming === undefined
              ? {}
              : { supports_streaming: supportsStreaming }),
            ...(supportsVision === undefined ? {} : { supports_vision: supportsVision }),
            ...(supportsEmbeddings === undefined
              ? {}
              : { supports_embeddings: supportsEmbeddings }),
            ...(settings === undefined ? {} : { settings_json: settings }),
            ...(tokenizerProfile === undefined
              ? {}
              : { tokenizer_profile_json: tokenizerProfile }),
          };
          models[index] = updated;

          return updated;
        },
      ),
    },
  } as unknown as Repositories;
}
