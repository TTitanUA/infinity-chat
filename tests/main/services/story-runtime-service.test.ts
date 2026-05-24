// @vitest-environment node

import { mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createMainBackend } from '@main/backend';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import { ProviderError } from '@main/providers/provider-errors';
import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import type { StorySceneSessionSettings } from '@shared/story-settings';
import { createPostgresTestDb } from '../db/postgres-test-db';

async function createBackendFixture(providerAdapters?: ProviderAdapterRegistry) {
  const userDataPath = join(tmpdir(), `infinity-story-runtime-${crypto.randomUUID()}`);
  await mkdir(userDataPath, { recursive: true });
  const postgres = await createPostgresTestDb();
  const backend = await createMainBackend({
    postgresPool: postgres.pool,
    userDataPath,
    ...(providerAdapters === undefined ? {} : { providerAdapters }),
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

async function createMockStoryProject(backend: Awaited<ReturnType<typeof createMainBackend>>) {
  const provider = await backend.repositories.providers.createProvider({
    kind: 'mock',
    name: 'Story Mock Provider',
  });
  const chatModel = await backend.repositories.providers.createModel({
    modelType: 'chat',
    name: 'story-mock-chat',
    providerId: provider.id,
    supportsStreaming: true,
  });

  return backend.services.projects.createStory({
    title: 'История с двориком',
    providerId: provider.id,
    chatModelId: chatModel.id,
    settings: {
      genre: 'slice-of-life',
      premise: 'DISTINCTIVE_PREMISE двор хранит тайну старого фонтана.',
      tone: 'DISTINCTIVE_TONE теплый реализм с легкой тревогой.',
      playerRole: 'DISTINCTIVE_PLAYER_ROLE новый сосед и наблюдатель.',
      narration: 'second-person',
      responseMode: 'hybrid',
      choicesPerTurn: 3,
      showChoicesByDefault: true,
      mechanics: {
        profile: 'custom',
        templateId: 'slice-of-life',
        stats: [
          { id: 'curiosity', label: 'DISTINCTIVE_STAT Curious', min: -3, max: 3, value: 1 },
          { id: 'trust', label: 'DISTINCTIVE_STAT Trust', min: -3, max: 3, value: 0 },
        ],
      },
      characterAgentsEnabled: true,
      memoryEnabled: true,
      filesEnabled: true,
    },
  });
}

function readySceneSettings(
  overrides: Partial<StorySceneSessionSettings> = {},
): StorySceneSessionSettings {
  return {
    sessionKind: 'scene',
    phase: 'ready',
    preparationRequired: false,
    sceneSetup: {
      confirmed: true,
      confirmedAt: '2026-05-25T10:00:00.000Z',
      location: 'DISTINCTIVE_LOCATION коммунальный двор у фонтана',
      participants: ['player-neighbor', 'npc-anna'],
      npcAgents: [
        { entityId: 'npc-anna', enabled: true, agentMode: 'manual' },
        { entityId: 'npc-guard', enabled: false, agentMode: 'manual' },
      ],
      openingSituation: 'DISTINCTIVE_OPENING игрок замечает свет в пустой квартире.',
      possibleDevelopments: [
        'DISTINCTIVE_DEVELOPMENT соседка признается, что слышала шаги.',
        'Можно проверить фонтан до дождя.',
      ],
      softLengthTarget: { unit: 'words', value: 180, note: 'DISTINCTIVE_LENGTH около 180 слов' },
      references: {
        fileIds: ['file-ref-1'],
        memoryItemIds: ['memory-ref-1'],
        storyEntityIds: ['entity-ref-1'],
        storyEventIds: ['event-ref-1'],
      },
    },
    readyAt: '2026-05-25T10:00:00.000Z',
    ...overrides,
  };
}

async function setStorySettings(
  backend: Awaited<ReturnType<typeof createMainBackend>>,
  sessionId: string,
  story: unknown,
) {
  return backend.repositories.sessions.updateSession({
    id: sessionId,
    settings: {
      createdBy: 'test',
      settingsVersion: 2,
      story,
    },
  });
}

describe('story runtime service', () => {
  it('streams a narrator response and persists story turn metadata', async () => {
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: 'Нарратор ' };
        yield { type: 'delta', delta: 'отвечает.' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture({ get: () => fakeAdapter });

    try {
      const project = await createMockStoryProject(fixture.backend);
      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      const emit = vi.fn();

      const result = await fixture.backend.services.storyRuntime.sendTurn(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Я заглядываю за фонтан.',
        },
        emit,
      );
      const messages = await fixture.backend.services.messages.listRecent({
        sessionId: project.defaultSession.id,
        limit: 10,
      });

      expect(messages).toHaveLength(2);
      expect(messages.map((message) => message.content)).toEqual([
        'Я заглядываю за фонтан.',
        'Нарратор отвечает.',
      ]);
      expect(messages[0]?.metadata).toMatchObject({
        runId: result.runId,
        story: { mode: 'interactive-story', turnKind: 'player-action' },
      });
      expect(messages[1]?.metadata).toMatchObject({
        providerKind: 'mock',
        story: { mode: 'interactive-story', turnKind: 'narrator' },
      });
      expect(result.userMessage.metadata).toMatchObject({
        story: { turnKind: 'player-action' },
      });
      expect(result.assistantMessage.metadata).toMatchObject({
        story: { turnKind: 'narrator' },
      });
      expect(emit.mock.calls.map(([event]) => event.type)).toEqual([
        'started',
        'delta',
        'delta',
        'completed',
      ]);
    } finally {
      await fixture.cleanup();
    }
  });

  it('sends project and confirmed scene setup fields to the provider context', async () => {
    const capturedMessages: ProviderChatMessage[][] = [];
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        capturedMessages.push([...input.messages]);
        yield { type: 'delta', delta: 'Сцена продолжается.' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture({ get: () => fakeAdapter });

    try {
      const project = await createMockStoryProject(fixture.backend);
      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());

      await fixture.backend.services.storyRuntime.sendTurn(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Я говорю с Анной.',
        },
        vi.fn(),
      );

      const systemMessage = capturedMessages[0]?.find((message) => message.role === 'system');
      const systemText = systemMessage?.content ?? '';

      expect(systemText).toContain('DISTINCTIVE_PREMISE');
      expect(systemText).toContain('DISTINCTIVE_TONE');
      expect(systemText).toContain('DISTINCTIVE_PLAYER_ROLE');
      expect(systemText).toContain('second-person');
      expect(systemText).toContain('hybrid');
      expect(systemText).toContain('choicesPerTurn: 3');
      expect(systemText).toContain('showChoicesByDefault: true');
      expect(systemText).toContain('DISTINCTIVE_STAT Curious');
      expect(systemText).toContain('DISTINCTIVE_LOCATION');
      expect(systemText).toContain('player-neighbor, npc-anna');
      expect(systemText).toContain('npc-anna: enabled=true');
      expect(systemText).toContain('DISTINCTIVE_OPENING');
      expect(systemText).toContain('DISTINCTIVE_DEVELOPMENT');
      expect(systemText).toContain('DISTINCTIVE_LENGTH');
      expect(systemText).toContain('file-ref-1');
      expect(systemText).toContain('memory-ref-1');
      expect(systemText).toContain('entity-ref-1');
      expect(systemText).toContain('event-ref-1');
      expect(systemText).toContain('не печатай mechanics/debug metadata');
      expect(systemText).toContain('choices не генерируются inline в Stage 4');
      expect(capturedMessages[0]).toContainEqual({ role: 'user', content: 'Я говорю с Анной.' });
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects draft, unconfirmed, and preparation-required scenes before writing or calling provider', async () => {
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      streamChat: vi.fn(async function* () {
        yield { type: 'delta', delta: 'Не вызывается' };
      }),
    };
    const fixture = await createBackendFixture({ get: () => fakeAdapter });

    try {
      const project = await createMockStoryProject(fixture.backend);
      const invalidScenes = [
        readySceneSettings({ phase: 'draft' }),
        readySceneSettings({
          sceneSetup: {
            ...readySceneSettings().sceneSetup!,
            confirmed: false,
          },
        }),
        readySceneSettings({ preparationRequired: true }),
      ];

      for (const story of invalidScenes) {
        await setStorySettings(fixture.backend, project.defaultSession.id, story);
        await expect(
          fixture.backend.services.storyRuntime.sendTurn(
            {
              projectId: project.project.id,
              sessionId: project.defaultSession.id,
              content: 'Пробую начать.',
            },
            vi.fn(),
          ),
        ).rejects.toThrow();
      }

      const messages = await fixture.backend.services.messages.listRecent({
        sessionId: project.defaultSession.id,
        limit: 10,
      });

      expect(messages).toEqual([]);
      expect(fakeAdapter.streamChat).not.toHaveBeenCalled();
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects non-story projects before writing or calling provider', async () => {
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      streamChat: vi.fn(async function* () {
        yield { type: 'delta', delta: 'Не вызывается' };
      }),
    };
    const fixture = await createBackendFixture({ get: () => fakeAdapter });

    try {
      const provider = await fixture.backend.repositories.providers.createProvider({
        kind: 'mock',
        name: 'Chat Provider',
      });
      const chatModel = await fixture.backend.repositories.providers.createModel({
        modelType: 'chat',
        name: 'chat-model',
        providerId: provider.id,
      });
      const project = await fixture.backend.services.projects.createChat({
        title: 'Обычный чат',
        providerId: provider.id,
        chatModelId: chatModel.id,
      });

      await expect(
        fixture.backend.services.storyRuntime.sendTurn(
          {
            projectId: project.project.id,
            sessionId: project.defaultSession.id,
            content: 'Не история.',
          },
          vi.fn(),
        ),
      ).rejects.toThrow('Проект не является интерактивной историей.');
      await expect(
        fixture.backend.services.messages.listRecent({
          sessionId: project.defaultSession.id,
          limit: 10,
        }),
      ).resolves.toEqual([]);
      expect(fakeAdapter.streamChat).not.toHaveBeenCalled();
    } finally {
      await fixture.cleanup();
    }
  });

  it('rolls back and regenerates story turns while keeping transient instructions out of the DB', async () => {
    const capturedMessages: ProviderChatMessage[][] = [];
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        capturedMessages.push([...input.messages]);
        yield { type: 'delta', delta: `Ответ ${capturedMessages.length}` };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture({ get: () => fakeAdapter });

    try {
      const project = await createMockStoryProject(fixture.backend);
      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      const firstUser = await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'user',
        content: 'Первое действие',
      });
      const firstAssistant = await fixture.backend.repositories.messages.appendMessage({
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

      await fixture.backend.services.storyRuntime.rollbackToMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          targetUserMessageId: firstUser.id,
          content: 'Первое действие изменено',
        },
        vi.fn(),
      );
      const afterRollback = await fixture.backend.services.messages.listRecent({
        sessionId: project.defaultSession.id,
        limit: 10,
      });

      expect(afterRollback.map((message) => message.content)).toEqual([
        'Первое действие изменено',
        'Ответ 1',
      ]);

      await fixture.backend.services.storyRuntime.regenerateAssistantMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          assistantMessageId: afterRollback[1]!.id,
          instructions: 'DISTINCTIVE_REGENERATE сделать тише',
        },
        vi.fn(),
      );
      const afterRegenerate = await fixture.backend.services.messages.listRecent({
        sessionId: project.defaultSession.id,
        limit: 10,
      });

      expect(firstAssistant.id).not.toBe(afterRollback[1]?.id);
      expect(afterRegenerate.map((message) => message.content)).toEqual([
        'Первое действие изменено',
        'Ответ 2',
      ]);
      expect(capturedMessages[1]).toContainEqual({
        role: 'user',
        content: 'Инструкция для перегенерации ответа: DISTINCTIVE_REGENERATE сделать тише',
      });
      expect(JSON.stringify(afterRegenerate)).not.toContain('DISTINCTIVE_REGENERATE');
    } finally {
      await fixture.cleanup();
    }
  });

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
    } finally {
      await fixture.cleanup();
    }
  });
});
