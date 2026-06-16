// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import { storyMechanicsStateSchema } from '@shared/story-state';
import {
  createBackendFixture,
  createMockStoryProject,
  readStoryMechanicsMetadata,
  readySceneSettings,
  setStorySettings,
} from './story-runtime-service.test-harness';

describe('story runtime service scene state compatibility', () => {
  it('includes current reviewed scene state in the narrator context', async () => {
    const capturedMessages: ProviderChatMessage[][] = [];
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        capturedMessages.push([...input.messages]);
        if (capturedMessages.length === 1) {
          yield { type: 'delta', delta: 'Анна замечает твой интерес.' };
        } else {
          yield {
            type: 'delta',
            delta:
              '{"version":1,"stats":[],"flags":[],"debug":{"mechanicsUsed":["none"],"rationale":"No new change."}}',
          };
        }
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture({ get: () => fakeAdapter });

    try {
      const project = await createMockStoryProject(fixture.backend);
      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      const initialSnapshot =
        await fixture.backend.repositories.storyState.getOrCreateInitialSnapshot({
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          projectSettings: project.storySettings,
          sceneSetup: readySceneSettings().sceneSetup!,
        });
      const setupUser = await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'user',
        content: 'Подготовка состояния сцены',
      });
      const setupAssistant = await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'assistant',
        content: 'Состояние сцены подготовлено',
      });
      await fixture.backend.repositories.storyState.applyDelta({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        userMessageId: setupUser.id,
        assistantMessageId: setupAssistant.id,
        baseSnapshotId: initialSnapshot.id,
        delta: {
          version: 1,
          stats: [{ id: 'trust', value: 2, reason: 'Initial trust setup.' }],
          flags: [{ id: 'knowsFountainRumor', value: true }],
          scene: {
            location: 'DISTINCTIVE_STATE_LOCATION арка у фонтана',
            timeBlock: 'late evening',
            toneTags: ['watchful', 'warm'],
            objective: 'DISTINCTIVE_STATE_OBJECTIVE понять слух о фонтане',
          },
          debug: { mechanicsUsed: ['trust'], rationale: 'Setup current state.' },
        },
      });

      await fixture.backend.services.storyRuntime.sendTurn(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Я осторожно спрашиваю о слухе.',
        },
        vi.fn(),
      );

      const narratorSystemText = capturedMessages[0]?.find(
        (message) => message.role === 'system',
      )?.content;

      expect(narratorSystemText).toContain('Текущее проверенное состояние сцены');
      expect(narratorSystemText).toContain(
        'при конфликте со стартовой Scene setup (location, openingSituation) верь этому состоянию и недавним ходам',
      );
      expect(narratorSystemText).not.toContain('Current session mechanics state');
      expect(narratorSystemText).toContain('trust (DISTINCTIVE_STAT Trust)=2 range[-3,3]');
      expect(narratorSystemText).toContain('knowsFountainRumor=true');
      expect(narratorSystemText).toContain('DISTINCTIVE_STATE_LOCATION');
      expect(narratorSystemText).toContain('late evening');
      expect(narratorSystemText).toContain('watchful | warm');
      expect(narratorSystemText).toContain('DISTINCTIVE_STATE_OBJECTIVE');
    } finally {
      await fixture.cleanup();
    }
  });

  it('keeps completed narrator turns story-first without creating scene-state deltas', async () => {
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        const systemText =
          input.messages.find((message) => message.role === 'system')?.content ?? '';
        if (systemText.includes('следишь за непрерывностью сцены')) {
          yield { type: 'delta', delta: '{"location":null,"newFacts":[]}' };
          yield { type: 'completed', finishReason: 'stop' };
          return;
        }
        yield { type: 'delta', delta: 'Нарратор оставляет видимую прозу без JSON.' };
        yield { type: 'completed', finishReason: 'stop' };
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

      const result = await fixture.backend.services.storyRuntime.sendTurn(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Я изучаю узор на фонтане.',
        },
        emit,
      );
      const messages = await fixture.backend.services.messages.listRecent({
        sessionId: project.defaultSession.id,
        limit: 10,
      });
      const deltas = await fixture.backend.repositories.storyState.listDeltasForSession(
        project.defaultSession.id,
      );
      const currentSnapshot = await fixture.backend.repositories.storyState.getCurrentSnapshot({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
      });

      expect(result.assistantMessage.content).toBe('Нарратор оставляет видимую прозу без JSON.');
      expect(messages.at(-1)?.content).toBe('Нарратор оставляет видимую прозу без JSON.');
      expect(deltas).toEqual([]);
      expect(currentSnapshot).toEqual(initialSnapshot);
      expect(readStoryMechanicsMetadata(messages.at(-1)!)).toBeUndefined();
      expect(emit.mock.calls.map(([event]) => event.type)).toEqual([
        'started',
        'delta',
        'completed',
      ]);
    } finally {
      await fixture.cleanup();
    }
  });

  it('does not create sequential scene-state revisions for completed story turns', async () => {
    let narratorCallCount = 0;
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        const systemText =
          input.messages.find((message) => message.role === 'system')?.content ?? '';
        if (systemText.includes('следишь за непрерывностью сцены')) {
          yield { type: 'delta', delta: '{"location":null,"newFacts":[]}' };
          yield { type: 'completed', finishReason: 'stop' };
          return;
        }
        narratorCallCount += 1;
        yield { type: 'delta', delta: `Ответ ${narratorCallCount}` };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture({ get: () => fakeAdapter });

    try {
      const project = await createMockStoryProject(fixture.backend);
      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      const initialSnapshot =
        await fixture.backend.repositories.storyState.getOrCreateInitialSnapshot({
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          projectSettings: project.storySettings,
          sceneSetup: readySceneSettings().sceneSetup!,
        });

      const firstTurn = await fixture.backend.services.storyRuntime.sendTurn(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Я изучаю фонтан.',
        },
        vi.fn(),
      );
      const snapshotAfterFirst = await fixture.backend.repositories.storyState.getCurrentSnapshot({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
      });

      const secondTurn = await fixture.backend.services.storyRuntime.sendTurn(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Я доверяю Анне.',
        },
        vi.fn(),
      );
      const snapshotAfterSecond = await fixture.backend.repositories.storyState.getCurrentSnapshot({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
      });
      const deltas = await fixture.backend.repositories.storyState.listDeltasForSession(
        project.defaultSession.id,
      );

      expect(initialSnapshot).toMatchObject({ revision: 0, source_message_id: null });
      expect(snapshotAfterFirst).toEqual(initialSnapshot);
      expect(snapshotAfterSecond).toEqual(initialSnapshot);
      expect(deltas).toEqual([]);
      expect(readStoryMechanicsMetadata(firstTurn.assistantMessage)).toBeUndefined();
      expect(readStoryMechanicsMetadata(secondTurn.assistantMessage)).toBeUndefined();
    } finally {
      await fixture.cleanup();
    }
  });

  it('leaves scene state unchanged when continuity extraction reports no change', async () => {
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        const systemText =
          input.messages.find((message) => message.role === 'system')?.content ?? '';
        if (systemText.includes('следишь за непрерывностью сцены')) {
          yield { type: 'delta', delta: '{"location":null,"newFacts":[]}' };
          yield { type: 'completed', finishReason: 'stop' };
          return;
        }
        yield { type: 'delta', delta: 'Видимая проза завершена.' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture({ get: () => fakeAdapter });

    try {
      const project = await createMockStoryProject(fixture.backend);
      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      const initialSnapshot =
        await fixture.backend.repositories.storyState.getOrCreateInitialSnapshot({
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          projectSettings: project.storySettings,
          sceneSetup: readySceneSettings().sceneSetup!,
        });

      await fixture.backend.services.storyRuntime.sendTurn(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Я жду ответа.',
        },
        vi.fn(),
      );

      const messages = await fixture.backend.services.messages.listRecent({
        sessionId: project.defaultSession.id,
        limit: 10,
      });
      const deltas = await fixture.backend.repositories.storyState.listDeltasForSession(
        project.defaultSession.id,
      );
      const currentSnapshot = await fixture.backend.repositories.storyState.getCurrentSnapshot({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
      });

      expect(messages.at(-1)).toMatchObject({
        role: 'assistant',
        status: 'complete',
        content: 'Видимая проза завершена.',
        metadata: expect.objectContaining({
          story: expect.not.objectContaining({ mechanics: expect.anything() }),
        }),
      });
      expect(deltas).toEqual([]);
      expect(currentSnapshot).toEqual(initialSnapshot);
    } finally {
      await fixture.cleanup();
    }
  });

  it('persists a scene-state delta when continuity extraction reports a moved location', async () => {
    const capturedMessages: ProviderChatMessage[][] = [];
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        capturedMessages.push([...input.messages]);
        const systemText =
          input.messages.find((message) => message.role === 'system')?.content ?? '';
        if (systemText.includes('следишь за непрерывностью сцены')) {
          yield {
            type: 'delta',
            delta:
              '{"location":"DISTINCTIVE_NEW_LOCATION тропинка у реки","newFacts":["игрок перешёл из двора на тропинку у реки","игрок ответил, что приехал ради деда"]}',
          };
          yield { type: 'completed', finishReason: 'stop' };
          return;
        }
        yield { type: 'delta', delta: 'Нарратор продолжает сцену.' };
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
          content: 'Я выхожу из двора и иду к реке.',
        },
        vi.fn(),
      );

      const deltasAfterFirst = await fixture.backend.repositories.storyState.listDeltasForSession(
        project.defaultSession.id,
      );
      const snapshotAfterFirst = await fixture.backend.repositories.storyState.getCurrentSnapshot({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
      });

      expect(deltasAfterFirst).toHaveLength(1);
      expect(snapshotAfterFirst?.revision).toBe(1);
      const stateAfterFirst = storyMechanicsStateSchema.parse(snapshotAfterFirst!.state_json);
      expect(stateAfterFirst.scene.location).toBe('DISTINCTIVE_NEW_LOCATION тропинка у реки');
      expect(stateAfterFirst.scene.establishedFacts).toEqual([
        'игрок перешёл из двора на тропинку у реки',
        'игрок ответил, что приехал ради деда',
      ]);

      await fixture.backend.services.storyRuntime.sendTurn(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Я оглядываюсь по сторонам.',
        },
        vi.fn(),
      );

      const deltasAfterSecond = await fixture.backend.repositories.storyState.listDeltasForSession(
        project.defaultSession.id,
      );

      // The same location and facts repeat, so dedupe keeps a single delta.
      expect(deltasAfterSecond).toHaveLength(1);

      const lastNarratorSystemText = capturedMessages
        .map((messages) => messages.find((message) => message.role === 'system')?.content ?? '')
        .filter((text) => text.includes('Ты русский нарратор'))
        .at(-1);

      expect(lastNarratorSystemText).toContain(
        'scene.location: DISTINCTIVE_NEW_LOCATION тропинка у реки (текущая локация',
      );
      expect(lastNarratorSystemText).toContain('игрок ответил, что приехал ради деда');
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

  it('rolls back and regenerates story turns without creating branch-linked scene-state deltas', async () => {
    const capturedMessages: ProviderChatMessage[][] = [];
    let narratorCallCount = 0;
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        capturedMessages.push([...input.messages]);
        const systemText =
          input.messages.find((message) => message.role === 'system')?.content ?? '';
        if (systemText.includes('следишь за непрерывностью сцены')) {
          yield { type: 'delta', delta: '{"location":null,"newFacts":[]}' };
          yield { type: 'completed', finishReason: 'stop' };
          return;
        }
        narratorCallCount += 1;
        yield { type: 'delta', delta: `Ответ ${narratorCallCount}` };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture({ get: () => fakeAdapter });

    try {
      const project = await createMockStoryProject(fixture.backend);
      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      const initialSnapshot =
        await fixture.backend.repositories.storyState.getOrCreateInitialSnapshot({
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          projectSettings: project.storySettings,
          sceneSetup: readySceneSettings().sceneSetup!,
        });

      const firstTurn = await fixture.backend.services.storyRuntime.sendTurn(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Первое действие',
        },
        vi.fn(),
      );
      const secondTurn = await fixture.backend.services.storyRuntime.sendTurn(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Второе действие',
        },
        vi.fn(),
      );
      const deltasBeforeRollback =
        await fixture.backend.repositories.storyState.listDeltasForSession(
          project.defaultSession.id,
        );

      expect(deltasBeforeRollback).toEqual([]);

      await fixture.backend.services.storyRuntime.rollbackToMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          targetUserMessageId: firstTurn.userMessage.id,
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
        'Ответ 3',
      ]);
      const rollbackDeltas = await fixture.backend.repositories.storyState.listDeltasForSession(
        project.defaultSession.id,
      );
      const rollbackSnapshot = await fixture.backend.repositories.storyState.getCurrentSnapshot({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
      });

      expect(rollbackDeltas).toEqual([]);
      expect(rollbackSnapshot).toEqual(initialSnapshot);
      expect(afterRollback.some((message) => message.id === secondTurn.assistantMessage.id)).toBe(
        false,
      );
      expect(readStoryMechanicsMetadata(afterRollback[1]!)).toBeUndefined();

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
      const regenerateDeltas = await fixture.backend.repositories.storyState.listDeltasForSession(
        project.defaultSession.id,
      );
      const regenerateSnapshot = await fixture.backend.repositories.storyState.getCurrentSnapshot({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
      });

      expect(firstTurn.assistantMessage.id).not.toBe(afterRollback[1]?.id);
      expect(afterRegenerate.map((message) => message.content)).toEqual([
        'Первое действие изменено',
        'Ответ 4',
      ]);
      expect(regenerateDeltas).toEqual([]);
      expect(regenerateSnapshot).toEqual(initialSnapshot);
      expect(readStoryMechanicsMetadata(afterRegenerate[1]!)).toBeUndefined();
      expect(capturedMessages).toContainEqual(
        expect.arrayContaining([
          {
            role: 'user',
            content: 'Инструкция для перегенерации ответа: DISTINCTIVE_REGENERATE сделать тише',
          },
        ]),
      );
      expect(JSON.stringify(afterRegenerate)).not.toContain('DISTINCTIVE_REGENERATE');
    } finally {
      await fixture.cleanup();
    }
  });
});
