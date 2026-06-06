// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { ProviderError } from '@main/providers/provider-errors';
import type { ProviderAdapter } from '@main/providers/types';
import {
  createBackendFixture,
  createMockStoryProject,
  readStoryMechanicsMetadata,
  readySceneSettings,
  setStorySettings,
} from './story-runtime-service.test-harness';

describe('story runtime service guards errors and context state', () => {
  it('marks a narrator assistant as failed when send setup fails before the runner starts', async () => {
    const setupError = new Error('Adapter registry unavailable');
    const fixture = await createBackendFixture({
      get: () => {
        throw setupError;
      },
    });

    try {
      const project = await createMockStoryProject(fixture.backend);
      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      const emit = vi.fn();

      await expect(
        fixture.backend.services.storyRuntime.sendTurn(
          {
            projectId: project.project.id,
            sessionId: project.defaultSession.id,
            content: 'Я пробую открыть дверь.',
          },
          emit,
        ),
      ).rejects.toBe(setupError);

      const messages = await fixture.backend.services.messages.listRecent({
        sessionId: project.defaultSession.id,
        limit: 10,
      });
      const assistant = messages.find((message) => message.role === 'assistant');

      expect(messages).toHaveLength(2);
      expect(messages[0]).toMatchObject({
        role: 'user',
        status: 'complete',
        content: 'Я пробую открыть дверь.',
      });
      expect(assistant).toMatchObject({
        role: 'assistant',
        status: 'error',
        content: '',
        metadata: expect.objectContaining({
          providerKind: 'mock',
          story: { mode: 'interactive-story', turnKind: 'narrator' },
          error: {
            code: 'unavailable',
            message: 'Не удалось получить ответ провайдера.',
          },
        }),
      });
      expect(messages.some((message) => message.status === 'streaming')).toBe(false);
      expect(emit.mock.calls.map(([event]) => event.type)).toEqual(['started', 'failed']);
      expect(emit).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'failed',
          assistantMessageId: assistant?.id,
          error: {
            code: 'unavailable',
            message: 'Не удалось получить ответ провайдера.',
          },
        }),
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('keeps a replacement narrator error when rollback setup fails after branch mutation', async () => {
    const setupError = new Error('Adapter registry unavailable');
    const fixture = await createBackendFixture({
      get: () => {
        throw setupError;
      },
    });

    try {
      const project = await createMockStoryProject(fixture.backend);
      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      const targetUser = await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'user',
        content: 'Первое действие',
      });
      await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'assistant',
        content: 'Старый ответ',
      });
      await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'user',
        content: 'Позже будет удалено',
      });
      const emit = vi.fn();

      await expect(
        fixture.backend.services.storyRuntime.rollbackToMessage(
          {
            projectId: project.project.id,
            sessionId: project.defaultSession.id,
            targetUserMessageId: targetUser.id,
            content: 'Первое действие изменено',
          },
          emit,
        ),
      ).rejects.toBe(setupError);

      const messages = await fixture.backend.services.messages.listRecent({
        sessionId: project.defaultSession.id,
        limit: 10,
      });

      expect(messages.map((message) => message.content)).toEqual(['Первое действие изменено', '']);
      expect(messages[1]).toMatchObject({
        role: 'assistant',
        status: 'error',
        metadata: expect.objectContaining({
          providerKind: 'mock',
          story: { mode: 'interactive-story', turnKind: 'narrator' },
          error: {
            code: 'unavailable',
            message: 'Не удалось получить ответ провайдера.',
          },
        }),
      });
      expect(messages.some((message) => message.status === 'streaming')).toBe(false);
      expect(emit.mock.calls.map(([event]) => event.type)).toEqual(['started', 'failed']);
      expect(emit).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'failed',
          assistantMessageId: messages[1]?.id,
        }),
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('keeps a replacement narrator error when regenerate setup fails after branch mutation', async () => {
    const setupError = new Error('Adapter registry unavailable');
    const fixture = await createBackendFixture({
      get: () => {
        throw setupError;
      },
    });

    try {
      const project = await createMockStoryProject(fixture.backend);
      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      const user = await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'user',
        content: 'Первое действие',
      });
      const oldAssistant = await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'assistant',
        content: 'Старый ответ',
      });
      await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'user',
        content: 'Позже будет удалено',
      });
      const emit = vi.fn();

      await expect(
        fixture.backend.services.storyRuntime.regenerateAssistantMessage(
          {
            projectId: project.project.id,
            sessionId: project.defaultSession.id,
            assistantMessageId: oldAssistant.id,
            instructions: 'попробуй иначе',
          },
          emit,
        ),
      ).rejects.toBe(setupError);

      const messages = await fixture.backend.services.messages.listRecent({
        sessionId: project.defaultSession.id,
        limit: 10,
      });

      expect(messages.map((message) => message.content)).toEqual(['Первое действие', '']);
      expect(messages[0]?.id).toBe(user.id);
      expect(messages[1]?.id).not.toBe(oldAssistant.id);
      expect(messages[1]).toMatchObject({
        role: 'assistant',
        status: 'error',
        metadata: expect.objectContaining({
          providerKind: 'mock',
          story: { mode: 'interactive-story', turnKind: 'narrator' },
          error: {
            code: 'unavailable',
            message: 'Не удалось получить ответ провайдера.',
          },
        }),
      });
      expect(messages.some((message) => message.status === 'streaming')).toBe(false);
      expect(emit.mock.calls.map(([event]) => event.type)).toEqual(['started', 'failed']);
      expect(emit).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'failed',
          assistantMessageId: messages[1]?.id,
        }),
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('returns context state for the default draft story scene', async () => {
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture({ get: () => fakeAdapter });

    try {
      const project = await createMockStoryProject(fixture.backend);

      await expect(
        fixture.backend.services.storyRuntime.getContextState({
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
        }),
      ).resolves.toMatchObject({
        model: {
          id: project.project.chatModelId,
          source: 'project',
        },
      });
    } finally {
      await fixture.cleanup();
    }
  });

  it('does not create a story state snapshot when previewing prepared scene context', async () => {
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture({ get: () => fakeAdapter });

    try {
      const project = await createMockStoryProject(fixture.backend);
      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());

      await expect(
        fixture.backend.repositories.storyState.getCurrentSnapshot({
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
        }),
      ).resolves.toBeNull();

      const contextState = await fixture.backend.services.storyRuntime.getContextState({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
      });

      expect(contextState.preview.segments).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: 'systemPrompt' })]),
      );
      await expect(
        fixture.backend.repositories.storyState.getCurrentSnapshot({
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
        }),
      ).resolves.toBeNull();
    } finally {
      await fixture.cleanup();
    }
  });

  it('keeps story provider metadata when a narrator stream fails after a partial response', async () => {
    const providerError = new ProviderError({
      code: 'provider_network',
      message: 'Story provider disconnected',
      retryable: true,
    });
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: 'Частичный рассказ' };
        throw providerError;
      },
    };
    const fixture = await createBackendFixture({ get: () => fakeAdapter });

    try {
      const project = await createMockStoryProject(fixture.backend);
      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      const emit = vi.fn();
      const initialSnapshot =
        await fixture.backend.repositories.storyState.getOrCreateInitialSnapshot({
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          projectSettings: project.storySettings,
          sceneSetup: readySceneSettings().sceneSetup!,
        });

      await expect(
        fixture.backend.services.storyRuntime.sendTurn(
          {
            projectId: project.project.id,
            sessionId: project.defaultSession.id,
            content: 'Я делаю шаг вперед.',
          },
          emit,
        ),
      ).rejects.toBe(providerError);

      const messages = await fixture.backend.services.messages.listRecent({
        sessionId: project.defaultSession.id,
        limit: 10,
      });
      const assistant = messages.find((message) => message.role === 'assistant');
      const deltas = await fixture.backend.repositories.storyState.listDeltasForSession(
        project.defaultSession.id,
      );
      const currentSnapshot = await fixture.backend.repositories.storyState.getCurrentSnapshot({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
      });

      expect(assistant).toMatchObject({
        status: 'error',
        content: 'Частичный рассказ',
        metadata: expect.objectContaining({
          providerKind: 'mock',
          story: { mode: 'interactive-story', turnKind: 'narrator' },
          error: {
            code: 'unavailable',
            message: 'Не удалось подключиться к провайдеру.',
          },
        }),
      });
      expect(assistant?.metadata).toEqual(
        expect.objectContaining({
          providerId: project.project.providerId,
          modelId: project.project.chatModelId,
          providerModelId: 'story-mock-chat',
          runId: expect.any(String),
        }),
      );
      expect(emit).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'failed',
          assistantMessageId: assistant?.id,
          error: {
            code: 'unavailable',
            message: 'Не удалось подключиться к провайдеру.',
          },
        }),
      );
      expect(emit.mock.calls.map(([event]) => event.type)).toEqual(['started', 'delta', 'failed']);
      expect(deltas).toEqual([]);
      expect(currentSnapshot).toEqual(initialSnapshot);
      expect(readStoryMechanicsMetadata(assistant!)).toBeUndefined();
    } finally {
      await fixture.cleanup();
    }
  });
});
