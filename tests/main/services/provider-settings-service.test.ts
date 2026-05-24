// @vitest-environment node

import { mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createMainBackend } from '@main/backend';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import type { ProviderAdapter } from '@main/providers/types';
import { OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL } from '@shared/ipc';
import { createPostgresTestDb } from '../db/postgres-test-db';

function createProviderAdapters(models: Awaited<ReturnType<ProviderAdapter['listModels']>>) {
  const adapter: ProviderAdapter = {
    kind: 'openai-compatible',
    listModels: vi.fn().mockResolvedValue(models),
    streamChat: vi.fn(),
  };
  const providerAdapters: ProviderAdapterRegistry = {
    get: vi.fn(() => adapter),
  };

  return { adapter, providerAdapters };
}

async function createBackendFixture(providerAdapters?: ProviderAdapterRegistry) {
  const userDataPath = join(tmpdir(), `infinity-chat-providers-${crypto.randomUUID()}`);
  await mkdir(userDataPath, { recursive: true });
  const postgres = await createPostgresTestDb();
  const backend = await createMainBackend({
    postgresPool: postgres.pool,
    providerAdapters,
    userDataPath,
  });

  return {
    backend,
    cleanup: async () => {
      await backend.dispose();
      await postgres.cleanup();
      await rm(userDataPath, { force: true, recursive: true });
    },
  };
}

describe('provider settings service', () => {
  it('saves OpenAI-compatible provider settings but redacts API keys in DTOs', async () => {
    const fixture = await createBackendFixture();

    try {
      const provider = await fixture.backend.services.providers.saveOpenAiCompatible({
        apiKey: 'secret-key',
        baseUrl: 'https://api.openai.com/v1',
        externalDataNoticeAccepted: true,
        name: 'OpenAI',
        providerLocation: 'external',
      });
      const providers = await fixture.backend.services.providers.list();
      const stored = await fixture.backend.repositories.providers.getProvider(provider.id);

      expect(provider).toEqual(
        expect.objectContaining({
          kind: 'openai-compatible',
          baseUrl: 'https://api.openai.com/v1',
          settings: expect.objectContaining({
            hasApiKey: true,
            baseUrl: 'https://api.openai.com/v1',
            providerLocation: 'external',
          }),
        }),
      );
      expect(JSON.stringify(provider.settings)).not.toContain('secret-key');
      expect(JSON.stringify(providers)).not.toContain('secret-key');
      expect(stored?.settings_json).toEqual(
        expect.objectContaining({
          apiKey: 'secret-key',
          timeoutMs: 30000,
        }),
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('saves local OpenAI-compatible provider settings without API key', async () => {
    const fixture = await createBackendFixture();

    try {
      const provider = await fixture.backend.services.providers.saveOpenAiCompatible({
        apiKey: '',
        baseUrl: '  http://127.0.0.1:1234/v1///  ',
        externalDataNoticeAccepted: false,
        name: 'LM Studio',
        providerLocation: 'local',
      });
      const stored = await fixture.backend.repositories.providers.getProvider(provider.id);

      expect(provider).toEqual(
        expect.objectContaining({
          kind: 'openai-compatible',
          baseUrl: 'http://127.0.0.1:1234/v1',
          settings: expect.objectContaining({
            hasApiKey: false,
            baseUrl: 'http://127.0.0.1:1234/v1',
            providerLocation: 'local',
          }),
        }),
      );
      expect(stored?.settings_json).toEqual(
        expect.objectContaining({
          timeoutMs: 30000,
        }),
      );
      expect(JSON.stringify(stored?.settings_json)).not.toContain('externalDataNoticeAcceptedAt');
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects the API key preservation sentinel when creating providers', async () => {
    const fixture = await createBackendFixture();

    try {
      await expect(
        fixture.backend.services.providers.saveOpenAiCompatible({
          apiKey: OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL,
          baseUrl: 'https://api.openai.com/v1',
          externalDataNoticeAccepted: true,
          name: 'OpenAI',
          providerLocation: 'external',
        }),
      ).rejects.toThrow();

      const providers = await fixture.backend.services.providers.list();

      expect(providers).toHaveLength(0);
      expect(JSON.stringify(providers)).not.toContain(OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL);
    } finally {
      await fixture.cleanup();
    }
  });

  it('updates existing OpenAI-compatible provider settings and preserves API key sentinel', async () => {
    const fixture = await createBackendFixture();

    try {
      const provider = await fixture.backend.services.providers.saveOpenAiCompatible({
        apiKey: 'secret-key',
        baseUrl: 'https://api.openai.com/v1',
        externalDataNoticeAccepted: true,
        name: 'OpenAI',
        providerLocation: 'external',
      });

      const updated = await fixture.backend.services.providers.updateOpenAiCompatible({
        apiKey: OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL,
        baseUrl: 'https://api.openai.com/v1///',
        enabled: false,
        externalDataNoticeAccepted: true,
        name: 'OpenAI Updated',
        providerId: provider.id,
        providerLocation: 'external',
        timeoutMs: 45000,
      });
      const stored = await fixture.backend.repositories.providers.getProvider(provider.id);

      expect(updated).toEqual(
        expect.objectContaining({
          baseUrl: 'https://api.openai.com/v1',
          enabled: false,
          kind: 'openai-compatible',
          name: 'OpenAI Updated',
          settings: expect.objectContaining({
            hasApiKey: true,
            providerLocation: 'external',
            timeoutMs: 45000,
          }),
        }),
      );
      expect(JSON.stringify(updated.settings)).not.toContain('secret-key');
      expect(JSON.stringify(stored?.settings_json)).not.toContain(
        OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL,
      );
      expect(stored?.settings_json).toEqual(
        expect.objectContaining({
          apiKey: 'secret-key',
          baseUrl: 'https://api.openai.com/v1',
          timeoutMs: 45000,
        }),
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects OpenAI-compatible provider update sentinel when no existing API key can be preserved', async () => {
    const fixture = await createBackendFixture();

    try {
      const provider = await fixture.backend.services.providers.saveOpenAiCompatible({
        apiKey: '',
        baseUrl: 'http://127.0.0.1:1234/v1',
        externalDataNoticeAccepted: false,
        name: 'LM Studio',
        providerLocation: 'local',
      });

      await expect(
        fixture.backend.services.providers.updateOpenAiCompatible({
          apiKey: OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL,
          baseUrl: 'https://api.openai.com/v1',
          enabled: true,
          externalDataNoticeAccepted: true,
          name: 'OpenAI',
          providerId: provider.id,
          providerLocation: 'external',
        }),
      ).rejects.toThrow(new RangeError('External OpenAI-compatible providers require an API key.'));
    } finally {
      await fixture.cleanup();
    }
  });

  it('toggles provider enabled state', async () => {
    const fixture = await createBackendFixture();

    try {
      const provider = await fixture.backend.services.providers.saveOpenAiCompatible({
        apiKey: '',
        baseUrl: 'http://127.0.0.1:1234/v1',
        externalDataNoticeAccepted: false,
        name: 'LM Studio',
        providerLocation: 'local',
      });

      const disabled = await fixture.backend.services.providers.setEnabled({
        enabled: false,
        providerId: provider.id,
      });

      expect(disabled).toEqual(expect.objectContaining({ enabled: false, id: provider.id }));
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects updates for missing or non-OpenAI-compatible providers', async () => {
    const fixture = await createBackendFixture();

    try {
      const mockProvider = await fixture.backend.repositories.providers.createProvider({
        kind: 'mock',
        name: 'Mock Provider',
      });
      const updateInput = {
        apiKey: '',
        baseUrl: 'http://127.0.0.1:1234/v1',
        enabled: true,
        externalDataNoticeAccepted: false,
        name: 'Local',
        providerLocation: 'local' as const,
      };

      await expect(
        fixture.backend.services.providers.updateOpenAiCompatible({
          ...updateInput,
          providerId: 'missing-provider',
        }),
      ).rejects.toThrow(new RangeError('OpenAI-compatible provider was not found.'));
      await expect(
        fixture.backend.services.providers.updateOpenAiCompatible({
          ...updateInput,
          providerId: mockProvider.id,
        }),
      ).rejects.toThrow(new RangeError('Provider is not OpenAI-compatible.'));
    } finally {
      await fixture.cleanup();
    }
  });

  it('probes OpenAI-compatible provider settings without saving a provider', async () => {
    const { adapter, providerAdapters } = createProviderAdapters([
      {
        name: 'local-chat',
        modelType: 'chat',
        contextWindow: 8192,
        supportsStreaming: true,
        supportsVision: false,
        supportsEmbeddings: false,
      },
      {
        name: 'local-embedding',
        modelType: 'embedding',
        contextWindow: null,
        supportsStreaming: false,
        supportsVision: false,
        supportsEmbeddings: true,
      },
    ]);
    const fixture = await createBackendFixture(providerAdapters);

    try {
      const result = await fixture.backend.services.providers.probeOpenAiCompatible({
        apiKey: '',
        baseUrl: '  http://127.0.0.1:1234/v1///  ',
        externalDataNoticeAccepted: false,
        name: 'LM Studio',
        providerLocation: 'local',
      });
      const providers = await fixture.backend.services.providers.list();

      expect(result).toEqual({
        chatModelCount: 1,
        modelCount: 2,
      });
      expect(adapter.listModels).toHaveBeenCalledWith(
        expect.objectContaining({
          providerId: 'probe-openai-compatible',
          settings: expect.objectContaining({
            apiKey: '',
            baseUrl: 'http://127.0.0.1:1234/v1',
            providerLocation: 'local',
            timeoutMs: 30000,
          }),
        }),
      );
      expect(providers).toHaveLength(0);
    } finally {
      await fixture.cleanup();
    }
  });

  it('probes an existing external provider with the preserved stored API key', async () => {
    const { adapter, providerAdapters } = createProviderAdapters([
      {
        name: 'external-chat',
        modelType: 'chat',
        contextWindow: 8192,
        supportsStreaming: true,
        supportsVision: false,
        supportsEmbeddings: false,
      },
      {
        name: 'external-embedding',
        modelType: 'embedding',
        contextWindow: null,
        supportsStreaming: false,
        supportsVision: false,
        supportsEmbeddings: true,
      },
    ]);
    const fixture = await createBackendFixture(providerAdapters);

    try {
      const provider = await fixture.backend.services.providers.saveOpenAiCompatible({
        apiKey: 'secret-key',
        baseUrl: 'https://api.openai.com/v1',
        externalDataNoticeAccepted: true,
        name: 'OpenAI',
        providerLocation: 'external',
      });

      const result = await fixture.backend.services.providers.probeOpenAiCompatible({
        apiKey: OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL,
        baseUrl: 'https://api.openai.com/v1',
        externalDataNoticeAccepted: true,
        name: 'OpenAI',
        providerId: provider.id,
        providerLocation: 'external',
      });

      expect(result).toEqual({
        chatModelCount: 1,
        modelCount: 2,
      });
      expect(adapter.listModels).toHaveBeenCalledWith(
        expect.objectContaining({
          providerId: provider.id,
          settings: expect.objectContaining({
            apiKey: 'secret-key',
            baseUrl: 'https://api.openai.com/v1',
            providerLocation: 'external',
          }),
        }),
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects OpenAI-compatible provider probes without chat models', async () => {
    const { providerAdapters } = createProviderAdapters([
      {
        name: 'local-embedding',
        modelType: 'embedding',
        contextWindow: null,
        supportsStreaming: false,
        supportsVision: false,
        supportsEmbeddings: true,
      },
    ]);
    const fixture = await createBackendFixture(providerAdapters);

    try {
      await expect(
        fixture.backend.services.providers.probeOpenAiCompatible({
          apiKey: '',
          baseUrl: 'http://127.0.0.1:1234/v1',
          externalDataNoticeAccepted: false,
          name: 'LM Studio',
          providerLocation: 'local',
        }),
      ).rejects.toThrow(new RangeError('Провайдер доступен, но не вернул chat-модели.'));
    } finally {
      await fixture.cleanup();
    }
  });

  it('syncs provider models through the adapter registry', async () => {
    const fixture = await createBackendFixture();

    try {
      const provider = await fixture.backend.repositories.providers.createProvider({
        kind: 'mock',
        name: 'Mock Provider',
      });

      const models = await fixture.backend.services.providers.syncModels({
        providerId: provider.id,
      });

      expect(models.map((model) => model.name)).toEqual([
        'mock-chat',
        'mock-embeddings',
        'mock-vision',
        'mock-reranker',
      ]);
      await expect(
        fixture.backend.services.providers.listModels({ providerId: provider.id }),
      ).resolves.toHaveLength(4);
    } finally {
      await fixture.cleanup();
    }
  });

  it('preserves existing provider model rows and user edits when syncing again', async () => {
    const { providerAdapters } = createProviderAdapters([
      {
        name: 'synced-chat',
        modelType: 'chat',
        contextWindow: 8192,
        supportsStreaming: true,
        supportsVision: false,
        supportsEmbeddings: false,
      },
    ]);
    const fixture = await createBackendFixture(providerAdapters);

    try {
      const provider = await fixture.backend.repositories.providers.createProvider({
        kind: 'openai-compatible',
        name: 'LM Studio',
      });
      const firstSync = await fixture.backend.services.providers.syncModels({
        providerId: provider.id,
      });
      const originalRow = firstSync[0]!;

      await fixture.backend.services.models.addProviderModel({
        providerId: provider.id,
        providerModelId: 'synced-chat',
        displayName: 'Friendly Chat',
        modelType: 'chat',
        tokenLimit: 32768,
      });
      await fixture.backend.services.models.updateProviderModel({
        modelId: originalRow.id,
        displayName: 'Friendly Chat',
        tokenLimit: 32768,
        tokenizerProfile: {
          kind: 'hf',
          tokenizerId: 'Qwen/Qwen3-8B',
          localOnly: true,
          trustRemoteCode: false,
          chatTemplate: 'auto',
        },
      });

      const secondSync = await fixture.backend.services.providers.syncModels({
        providerId: provider.id,
      });
      const selections = await fixture.backend.services.models.getProviderSelections({
        providerId: provider.id,
      });

      expect(secondSync).toEqual([
        expect.objectContaining({
          id: originalRow.id,
          providerModelId: 'synced-chat',
          displayName: 'Friendly Chat',
          contextWindow: 32768,
          tokenizerProfile: {
            kind: 'hf',
            tokenizerId: 'Qwen/Qwen3-8B',
            localOnly: true,
            trustRemoteCode: false,
            chatTemplate: 'auto',
          },
        }),
      ]);
      expect(selections.selectedModels).toEqual([
        expect.objectContaining({
          id: originalRow.id,
          displayName: 'Friendly Chat',
          contextWindow: 32768,
          tokenizerProfile: {
            kind: 'hf',
            tokenizerId: 'Qwen/Qwen3-8B',
            localOnly: true,
            trustRemoteCode: false,
            chatTemplate: 'auto',
          },
        }),
      ]);
      await expect(
        fixture.backend.services.providers.listModels({ providerId: provider.id }),
      ).resolves.toHaveLength(1);
    } finally {
      await fixture.cleanup();
    }
  });
});
