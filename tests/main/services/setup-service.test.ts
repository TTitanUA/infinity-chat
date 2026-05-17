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
      const health = await fixture.backend.services.health.get();

      expect(second.configured).toBe(true);
      expect(providers).toHaveLength(1);
      expect(health.providers.configured).toBe(true);
      expect(health.models.chatConfigured).toBe(true);
      expect(health.embeddings.configured).toBe(true);
      expect(health.vision.available).toBe(true);
    } finally {
      await fixture.cleanup();
    }
  });
});
