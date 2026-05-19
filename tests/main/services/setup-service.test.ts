// @vitest-environment node

import { mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMainBackend } from '@main/backend';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import type { ProviderAdapter } from '@main/providers/types';
import { createPostgresTestDb } from '../db/postgres-test-db';

const originalFetch = globalThis.fetch;

function mockHealthyLocalServicesFetch() {
  globalThis.fetch = vi.fn(async (url: string | URL | Request) => {
    const value = String(url);

    if (value === 'http://127.0.0.1:17002/healthz') {
      return new Response('healthz check passed', { status: 200 });
    }

    if (value === 'http://127.0.0.1:17003/health') {
      return Response.json({ ok: true });
    }

    return new Response('not found', { status: 404 });
  }) as typeof fetch;
}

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
  const userDataPath = join(tmpdir(), `infinity-chat-setup-${crypto.randomUUID()}`);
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

describe('setup service', () => {
  beforeEach(() => {
    mockHealthyLocalServicesFetch();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    globalThis.fetch = originalFetch;
  });

  it('reports an unconfigured app with default local paths', async () => {
    const fixture = await createBackendFixture();

    try {
      await expect(fixture.backend.services.setup.getStatus()).resolves.toMatchObject({
        configured: false,
        locale: 'ru',
        dataDirectory: expect.stringContaining('data'),
        databasePath: 'postgres://127.0.0.1:17001/infinity_chat',
        providers: {
          configured: false,
          count: 0,
          enabledCount: 0,
        },
      });
    } finally {
      await fixture.cleanup();
    }
  });

  it('completes setup without a provider and leaves health in warning state', async () => {
    const fixture = await createBackendFixture();

    try {
      const status = await fixture.backend.services.setup.complete({
        dataDirectoryConfirmed: true,
        locale: 'ru',
        providerMode: 'skip',
      });
      const health = await fixture.backend.services.health.get();

      expect(status.configured).toBe(true);
      expect(status.providers.configured).toBe(false);
      expect(health.overall).toBe('warning');
      expect(health.providers.configured).toBe(false);
      await expect(
        fixture.backend.repositories.appSettings.get<string>('localServices.fileVaultToken'),
      ).resolves.toBe(fixture.backend.localServicesConfig.fileVault.token);
    } finally {
      await fixture.cleanup();
    }
  });

  it('preserves an existing local file-vault token when setup is completed again', async () => {
    const fixture = await createBackendFixture();

    try {
      await fixture.backend.repositories.appSettings.set(
        'localServices.fileVaultToken',
        'existing-token',
      );

      await fixture.backend.services.setup.complete({
        dataDirectoryConfirmed: true,
        locale: 'ru',
        providerMode: 'skip',
      });

      await expect(
        fixture.backend.repositories.appSettings.get<string>('localServices.fileVaultToken'),
      ).resolves.toBe('existing-token');
    } finally {
      await fixture.cleanup();
    }
  });

  it('completes setup with an OpenAI-compatible provider and synced chat models', async () => {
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
      {
        name: 'local-vision',
        modelType: 'vision',
        contextWindow: 8192,
        supportsStreaming: false,
        supportsVision: true,
        supportsEmbeddings: false,
      },
    ]);
    const fixture = await createBackendFixture(providerAdapters);

    try {
      const status = await fixture.backend.services.setup.complete({
        dataDirectoryConfirmed: true,
        locale: 'ru',
        providerMode: 'openai-compatible',
        openAiCompatibleProvider: {
          apiKey: '',
          baseUrl: '  http://127.0.0.1:1234/v1///  ',
          externalDataNoticeAccepted: false,
          name: 'Local LM Studio',
          providerLocation: 'local',
        },
      });
      const providers = await fixture.backend.services.providers.list();
      const models = await fixture.backend.services.providers.listModels({
        providerId: providers[0]?.id ?? '',
      });
      const health = await fixture.backend.services.health.get();

      expect(status.configured).toBe(true);
      expect(providers).toHaveLength(1);
      expect(providers[0]).toMatchObject({
        name: 'Local LM Studio',
        kind: 'openai-compatible',
        baseUrl: 'http://127.0.0.1:1234/v1',
        settings: expect.objectContaining({
          hasApiKey: false,
          providerLocation: 'local',
          timeoutMs: 30000,
        }),
      });
      expect(JSON.stringify(providers[0])).not.toContain('apiKey');
      expect(adapter.listModels).toHaveBeenCalledWith(
        expect.objectContaining({
          settings: expect.objectContaining({
            apiKey: '',
            baseUrl: 'http://127.0.0.1:1234/v1',
            providerLocation: 'local',
            timeoutMs: 30000,
          }),
        }),
      );
      expect(health.providers.configured).toBe(true);
      expect(health.providers.count).toBe(1);
      expect(health.providers.enabledCount).toBe(1);
      expect(health.models.chatConfigured).toBe(true);
      expect(health.models.chatCount).toBe(1);
      expect(health.embeddings.configured).toBe(false);
      expect(health.embeddings.count).toBe(0);
      expect(health.vision.available).toBe(true);
      expect(health.vision.count).toBe(1);
      expect(health.overall).toBe('ok');
      expect(models.map((model) => model.name)).toEqual([
        'local-chat',
        'local-embedding',
        'local-vision',
      ]);
    } finally {
      await fixture.cleanup();
    }
  });

  it('does not mark setup configured when OpenAI-compatible sync returns no chat models', async () => {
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
        fixture.backend.services.setup.complete({
          dataDirectoryConfirmed: true,
          locale: 'ru',
          providerMode: 'openai-compatible',
          openAiCompatibleProvider: {
            apiKey: 'secret-key',
            baseUrl: 'http://127.0.0.1:1234/v1',
            externalDataNoticeAccepted: true,
            name: 'Local LM Studio',
          },
        }),
      ).rejects.toThrow(new RangeError('Провайдер не вернул chat-модели.'));
      const health = await fixture.backend.services.health.get();

      expect(health.providers.configured).toBe(false);
      expect(health.models.chatConfigured).toBe(false);
    } finally {
      await fixture.cleanup();
    }
  });
});
