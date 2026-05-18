// @vitest-environment node

import { mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createMainBackend } from '@main/backend';

async function createBackendFixture() {
  const userDataPath = join(tmpdir(), `infinity-chat-setup-${crypto.randomUUID()}`);
  await mkdir(userDataPath, { recursive: true });
  const backend = await createMainBackend({ userDataPath });

  return {
    backend,
    cleanup: async () => {
      await backend.dispose();
      await rm(userDataPath, { force: true, recursive: true });
    },
  };
}

describe('setup service', () => {
  it('reports an unconfigured app with default local paths', async () => {
    const fixture = await createBackendFixture();

    try {
      await expect(fixture.backend.services.setup.getStatus()).resolves.toMatchObject({
        configured: false,
        locale: 'ru',
        dataDirectory: expect.stringContaining('data'),
        databasePath: expect.stringContaining('infinity.sqlite'),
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
    } finally {
      await fixture.cleanup();
    }
  });

  it('creates an idempotent mock provider with chat, embedding and vision models', async () => {
    const fixture = await createBackendFixture();

    try {
      await fixture.backend.services.setup.complete({
        dataDirectoryConfirmed: true,
        locale: 'ru',
        providerMode: 'mock',
      });
      const second = await fixture.backend.services.setup.complete({
        dataDirectoryConfirmed: true,
        locale: 'ru',
        providerMode: 'mock',
      });
      const providers = await fixture.backend.services.providers.list();
      const models = await fixture.backend.services.providers.listModels({
        providerId: providers[0]?.id ?? '',
      });
      const health = await fixture.backend.services.health.get();

      expect(second.configured).toBe(true);
      expect(providers).toHaveLength(1);
      expect(health.providers.configured).toBe(true);
      expect(health.providers.count).toBe(1);
      expect(health.providers.enabledCount).toBe(1);
      expect(health.models.chatConfigured).toBe(true);
      expect(health.models.chatCount).toBe(1);
      expect(health.embeddings.configured).toBe(true);
      expect(health.embeddings.count).toBe(1);
      expect(health.vision.available).toBe(true);
      expect(health.vision.count).toBe(1);
      expect(health.overall).toBe('ok');
      expect(models).toHaveLength(3);
    } finally {
      await fixture.cleanup();
    }
  });

  it('serializes concurrent mock setup completion without duplicate providers', async () => {
    const fixture = await createBackendFixture();

    try {
      const input = {
        dataDirectoryConfirmed: true,
        locale: 'ru',
        providerMode: 'mock',
      } as const;

      await Promise.all([
        fixture.backend.services.setup.complete(input),
        fixture.backend.services.setup.complete(input),
      ]);

      const providers = await fixture.backend.services.providers.list();
      const models = await fixture.backend.services.providers.listModels({
        providerId: providers[0]?.id ?? '',
      });

      expect(providers).toHaveLength(1);
      expect(models).toHaveLength(3);
    } finally {
      await fixture.cleanup();
    }
  });

  it('reconciles partial mock models during setup completion', async () => {
    const fixture = await createBackendFixture();

    try {
      const provider = await fixture.backend.repositories.providers.createProvider({
        enabled: 1,
        kind: 'mock',
        name: 'Mock Provider',
        settings: { source: 'test' },
      });
      await fixture.backend.repositories.providers.createModel({
        providerId: provider.id,
        name: 'mock-chat',
        modelType: 'embedding',
        contextWindow: null,
        supportsStreaming: false,
        supportsVision: true,
        supportsEmbeddings: true,
      });

      await fixture.backend.services.setup.complete({
        dataDirectoryConfirmed: true,
        locale: 'ru',
        providerMode: 'mock',
      });

      const models = await fixture.backend.services.providers.listModels({ providerId: provider.id });
      const mockChat = models.find((model) => model.name === 'mock-chat');
      const health = await fixture.backend.services.health.get();

      expect(models).toHaveLength(3);
      expect(mockChat).toMatchObject({
        modelType: 'chat',
        contextWindow: 8192,
        supportsStreaming: true,
        supportsVision: false,
        supportsEmbeddings: false,
      });
      expect(health.models.chatCount).toBe(1);
      expect(health.embeddings.count).toBe(1);
      expect(health.vision.count).toBe(1);
    } finally {
      await fixture.cleanup();
    }
  });
});
