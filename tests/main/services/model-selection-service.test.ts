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
    name: 'mock-chat',
    provider_id: 'provider-1',
    supports_embeddings: false,
    supports_streaming: false,
    supports_vision: false,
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
      }),
    ).resolves.toEqual({
      providerId: 'provider-1',
      chatModelId: 'chat-embeddings',
      embeddingModelId: 'chat-embeddings',
    });
    expect(appSettings.set).toHaveBeenCalledWith('defaultModels', {
      providerId: 'provider-1',
      chatModelId: 'chat-embeddings',
      embeddingModelId: 'chat-embeddings',
    });
  });
});
