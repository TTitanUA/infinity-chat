// @vitest-environment node

import { mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createMainBackend } from '@main/backend';

async function createBackendFixture() {
  const userDataPath = join(tmpdir(), `infinity-chat-services-${crypto.randomUUID()}`);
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

describe('backend services', () => {
  it('stores and returns allowed app settings', async () => {
    const fixture = await createBackendFixture();

    try {
      await fixture.backend.services.appSettings.set({
        key: 'configured',
        value: true,
      });

      await expect(
        fixture.backend.services.appSettings.get({ key: 'configured' }),
      ).resolves.toEqual({
        key: 'configured',
        value: true,
      });
    } finally {
      await fixture.cleanup();
    }
  });

  it('creates projects, sessions and messages through camelCase DTOs', async () => {
    const fixture = await createBackendFixture();

    try {
      const project = await fixture.backend.services.projects.create({
        title: 'Service Project',
        type: 'chat',
        tags: ['ipc'],
      });
      const session = await fixture.backend.services.sessions.create({
        projectId: project.id,
        title: 'General',
      });
      const message = await fixture.backend.services.messages.append({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Привет',
      });

      expect(project.tags).toEqual(['ipc']);
      expect(session.projectId).toBe(project.id);
      expect(message.orderIndex).toBe(0);
      await expect(
        fixture.backend.services.messages.listRecent({
          sessionId: session.id,
          limit: 10,
        }),
      ).resolves.toHaveLength(1);
    } finally {
      await fixture.cleanup();
    }
  });

  it('creates, updates and lists active background jobs', async () => {
    const fixture = await createBackendFixture();

    try {
      const job = await fixture.backend.services.jobs.create({
        type: 'health.check',
        userStatus: 'Проверка ожидает запуска',
      });
      const running = await fixture.backend.services.jobs.update({
        id: job.id,
        status: 'running',
        progress: 0.5,
        userStatus: 'Проверка выполняется',
      });

      expect(running.status).toBe('running');
      expect(running.progress).toBe(0.5);
      await expect(fixture.backend.services.jobs.listActive()).resolves.toHaveLength(1);

      await fixture.backend.services.jobs.update({
        id: job.id,
        status: 'succeeded',
        progress: 1,
        userStatus: 'Проверка завершена',
      });

      await expect(fixture.backend.services.jobs.listActive()).resolves.toEqual([]);
    } finally {
      await fixture.cleanup();
    }
  });

  it('returns health status based on database and active jobs', async () => {
    const fixture = await createBackendFixture();

    try {
      await fixture.backend.services.jobs.create({
        type: 'health.check',
        userStatus: 'Фоновая проверка',
      });

      const health = await fixture.backend.services.health.get();

      expect(health.database.status).toBe('ok');
      expect(health.backgroundJobs.active).toBe(1);
      expect(health.providers.enabledCount).toBe(0);
      expect(health.models.chatConfigured).toBe(false);
      expect(health.embeddings.configured).toBe(false);
      expect(health.vision.available).toBe(false);
      expect(health.overall).toBe('warning');
    } finally {
      await fixture.cleanup();
    }
  });

  it('keeps overall health in warning when embeddings or vision are not ready', async () => {
    const fixture = await createBackendFixture();

    try {
      const provider = await fixture.backend.repositories.providers.createProvider({
        kind: 'mock',
        name: 'Chat Only Provider',
      });
      await fixture.backend.repositories.providers.createModel({
        modelType: 'chat',
        name: 'chat-only',
        providerId: provider.id,
      });

      const health = await fixture.backend.services.health.get();

      expect(health.database.status).toBe('ok');
      expect(health.providers.configured).toBe(true);
      expect(health.models.chatConfigured).toBe(true);
      expect(health.embeddings.configured).toBe(false);
      expect(health.vision.available).toBe(false);
      expect(health.backgroundJobs.active).toBe(0);
      expect(health.overall).toBe('warning');
    } finally {
      await fixture.cleanup();
    }
  });
});
