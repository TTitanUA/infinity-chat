// @vitest-environment node

import { mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createMainBackend } from '@main/backend';

async function createBackendFixture() {
  const userDataPath = join(tmpdir(), `infinity-chat-providers-${crypto.randomUUID()}`);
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
      expect(stored?.settings_json).toContain('secret-key');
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
      expect(stored?.settings_json).toContain('"timeoutMs":30000');
      expect(stored?.settings_json).not.toContain('externalDataNoticeAcceptedAt');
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
      ]);
      await expect(
        fixture.backend.services.providers.listModels({ providerId: provider.id }),
      ).resolves.toHaveLength(3);
    } finally {
      await fixture.cleanup();
    }
  });
});
