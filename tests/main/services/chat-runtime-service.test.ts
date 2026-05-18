// @vitest-environment node

import { mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createMainBackend } from '@main/backend';

async function createBackendFixture() {
  const userDataPath = join(tmpdir(), `infinity-chat-runtime-${crypto.randomUUID()}`);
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

async function createMockChatProject(
  backend: Awaited<ReturnType<typeof createMainBackend>>,
) {
  const provider = await backend.repositories.providers.createProvider({
    kind: 'mock',
    name: 'Mock Provider',
  });
  const chatModel = await backend.repositories.providers.createModel({
    modelType: 'chat',
    name: 'mock-chat',
    providerId: provider.id,
    supportsStreaming: true,
  });

  return backend.services.projects.createChat({
    title: 'Runtime Project',
    providerId: provider.id,
    chatModelId: chatModel.id,
  });
}

describe('chat runtime service', () => {
  it('streams through mock provider and persists user and assistant messages', async () => {
    const fixture = await createBackendFixture();

    try {
      const project = await createMockChatProject(fixture.backend);
      const emit = vi.fn();

      const result = await fixture.backend.services.chatRuntime.sendMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Привет',
        },
        emit,
      );
      const messages = await fixture.backend.services.messages.listRecent({
        sessionId: project.defaultSession.id,
        limit: 10,
      });

      expect(result.userMessage).toMatchObject({
        role: 'user',
        status: 'complete',
        content: 'Привет',
      });
      expect(result.assistantMessage).toMatchObject({
        role: 'assistant',
        status: 'complete',
        content: 'Mock ответ: Привет',
      });
      expect(messages.map((message) => message.content)).toEqual([
        'Привет',
        'Mock ответ: Привет',
      ]);
      expect(emit).toHaveBeenCalledWith(expect.objectContaining({ type: 'started' }));
      expect(emit).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'delta',
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
        }),
      );
      expect(emit).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'completed',
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
        }),
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('returns a clear error when project has no provider model', async () => {
    const fixture = await createBackendFixture();

    try {
      const project = await fixture.backend.services.projects.createChat({ title: 'No Provider' });

      await expect(
        fixture.backend.services.chatRuntime.sendMessage(
          {
            projectId: project.project.id,
            sessionId: project.defaultSession.id,
            content: 'Привет',
          },
          vi.fn(),
        ),
      ).rejects.toThrow(new RangeError('Для проекта не выбрана модель чата.'));
    } finally {
      await fixture.cleanup();
    }
  });
});
