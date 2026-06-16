// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { createChatContextBudget, estimateMessageTokens } from '@main/chat/context-budget';
import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import { createStoryRuntimeService } from '@main/services/story-runtime-service';
import {
  LEGACY_CHARACTER_ID,
  createBackendFixture,
  createMockStoryProject,
  createTestProviderAdapterRegistry,
  readySceneSettings,
  setStorySettings,
} from './story-runtime-service.test-harness';

describe('story runtime service context and canon', () => {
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
      const anna = await fixture.backend.repositories.storyCodex.createEntity({
        projectId: project.project.id,
        kindId: 'character',
        label: 'Анна',
        summary: 'Соседка с теплой чашкой.',
      });
      const guard = await fixture.backend.repositories.storyCodex.createEntity({
        projectId: project.project.id,
        kindId: 'character',
        label: 'Сторож',
        summary: 'Сторожит пустую квартиру.',
      });
      const reference = await fixture.backend.repositories.storyCodex.createEntity({
        projectId: project.project.id,
        kindId: 'item',
        label: 'Письмо',
        summary: 'Старое письмо из почтового ящика.',
      });
      const sceneSetup = readySceneSettings().sceneSetup!;
      await setStorySettings(
        fixture.backend,
        project.defaultSession.id,
        readySceneSettings({
          sceneSetup: {
            ...sceneSetup,
            participants: [anna.id],
            npcAgents: [
              { entityId: anna.id, enabled: true, agentMode: 'manual' },
              { entityId: guard.id, enabled: false, agentMode: 'manual' },
            ],
            references: {
              ...sceneSetup.references,
              storyEntityIds: [reference.id],
            },
          },
        }),
      );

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
      expect(systemText).toContain(`participants: Анна (${anna.ref_slug})`);
      expect(systemText).toContain(`Анна (${anna.ref_slug}): enabled=true`);
      expect(systemText).toContain('DISTINCTIVE_OPENING');
      expect(systemText).toContain('DISTINCTIVE_DEVELOPMENT');
      expect(systemText).toContain('DISTINCTIVE_LENGTH');
      // Raw file/memory/event reference ids are intentionally no longer sent to the
      // narrator (pure noise for prose); only entity ref slugs remain.
      expect(systemText).not.toContain('file-ref-1');
      expect(systemText).not.toContain('memory-ref-1');
      expect(systemText).toContain(`storyEntityRefs=[${reference.ref_slug}]`);
      expect(systemText).not.toContain('event-ref-1');
      expect(systemText).not.toContain(anna.id);
      expect(systemText).not.toContain(guard.id);
      expect(systemText).not.toContain(reference.id);
      expect(systemText).toContain(
        'не выводи варианты действий, состояние сцены, debug-поля или metadata',
      );
      expect(systemText).not.toContain('choices/scene-state/debug metadata');
      expect(systemText).not.toContain('choices/mechanics/debug metadata');
      expect(systemText).toContain('Варианты действий генерируются отдельным служебным запросом');
      expect(capturedMessages[0]).toContainEqual({ role: 'user', content: 'Я говорю с Анной.' });
    } finally {
      await fixture.cleanup();
    }
  });

  it('renders story entity refs instead of internal ids in narrator and choice prompts', async () => {
    const capturedMessages: ProviderChatMessage[][] = [];
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        capturedMessages.push([...input.messages]);
        const text = JSON.stringify(input.messages);

        if (text.includes('Сгенерируй варианты следующего действия')) {
          yield {
            type: 'delta',
            delta:
              '{"choices":[{"label":"Спросить Анну","actionText":"Я спрашиваю Анну, что она заметила.","tags":["social"]}]}',
          };
        } else if (text.includes('scene-state continuity extraction pass')) {
          yield {
            type: 'delta',
            delta:
              '{"version":1,"stats":[],"flags":[],"scene":{},"debug":{"mechanicsUsed":[],"rationale":"No mechanics change."}}',
          };
        } else {
          yield { type: 'delta', delta: 'Анна и Борис переглядываются.' };
        }

        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture({ get: () => fakeAdapter });

    try {
      const project = await createMockStoryProject(fixture.backend);
      const anna = await fixture.backend.repositories.storyCodex.createEntity({
        projectId: project.project.id,
        kindId: 'character',
        label: 'Анна',
        summary: 'Соседка с теплой чашкой.',
      });
      const boris = await fixture.backend.repositories.storyCodex.createEntity({
        projectId: project.project.id,
        kindId: 'character',
        label: 'Борис',
        summary: 'Сосед, который редко говорит.',
      });
      const sceneSetup = readySceneSettings().sceneSetup!;

      await setStorySettings(
        fixture.backend,
        project.defaultSession.id,
        readySceneSettings({
          sceneSetup: {
            ...sceneSetup,
            participants: [anna.id, boris.id],
            npcAgents: [{ entityId: anna.id, enabled: true, agentMode: 'manual' }],
            playerRoleMode: 'character',
            playerRoleEntityId: anna.id,
            playerRoleLabel: 'Анна',
            references: {
              ...sceneSetup.references,
              storyEntityIds: [anna.id, boris.id],
            },
          },
        }),
      );

      const result = await fixture.backend.services.storyRuntime.sendTurn(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Я спрашиваю Анну про Бориса.',
        },
        vi.fn(),
      );
      await fixture.backend.services.storyRuntime.generateChoices({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        assistantMessageId: result.assistantMessage.id,
      });

      const narratorRequest = capturedMessages.find((messages) => {
        const text = JSON.stringify(messages);

        return (
          text.includes('Story project setup') &&
          !text.includes('scene-state continuity extraction pass') &&
          !text.includes('Сгенерируй варианты следующего действия')
        );
      });
      const choiceRequest = capturedMessages.find((messages) =>
        JSON.stringify(messages).includes('Сгенерируй варианты следующего действия'),
      );
      const sceneStateExtractionRequest = capturedMessages.find((messages) =>
        JSON.stringify(messages).includes('scene-state continuity extraction pass'),
      );

      for (const request of [narratorRequest, choiceRequest]) {
        const text = JSON.stringify(request);

        expect(text).toContain(`Анна (${anna.ref_slug})`);
        expect(text).toContain(`Борис (${boris.ref_slug})`);
        expect(text).toContain(`playerRole.refSlug: ${anna.ref_slug}`);
        expect(text).not.toContain('unresolved-story-entity');
        expect(text).not.toContain(anna.id);
        expect(text).not.toContain(boris.id);
      }
      expect(sceneStateExtractionRequest).toBeUndefined();
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects unknown story entity ids in prepared scene setup before narrator provider calls', async () => {
    const streamChat = vi.fn(async function* () {
      yield { type: 'delta' as const, delta: 'Не должно быть вызвано.' };
      yield { type: 'completed' as const, finishReason: 'stop' as const };
    });
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      streamChat,
    };
    const fixture = await createBackendFixture({ get: () => fakeAdapter });

    try {
      const project = await createMockStoryProject(fixture.backend);
      const anna = await fixture.backend.repositories.storyCodex.createEntity({
        projectId: project.project.id,
        kindId: 'character',
        label: 'Анна',
        summary: 'Соседка с теплой чашкой.',
      });
      const sceneSetup = readySceneSettings().sceneSetup!;
      await setStorySettings(
        fixture.backend,
        project.defaultSession.id,
        readySceneSettings({
          sceneSetup: {
            ...sceneSetup,
            participants: [anna.id, 'missing-story-entity-id'],
            npcAgents: [{ entityId: anna.id, enabled: true, agentMode: 'manual' }],
          },
        }),
      );

      await expect(
        fixture.backend.services.storyRuntime.sendTurn(
          {
            projectId: project.project.id,
            sessionId: project.defaultSession.id,
            content: 'Я спрашиваю Анну.',
          },
          vi.fn(),
        ),
      ).rejects.toThrow(/Unknown story entity id.*participants.*missing-story-entity-id/i);
      expect(streamChat).not.toHaveBeenCalled();
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects unknown story entity ids in prepared scene references before choice provider calls', async () => {
    const streamChat = vi.fn(async function* () {
      yield { type: 'delta' as const, delta: '{"choices":[]}' };
      yield { type: 'completed' as const, finishReason: 'stop' as const };
    });
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      streamChat,
    };
    const fixture = await createBackendFixture({ get: () => fakeAdapter });

    try {
      const project = await createMockStoryProject(fixture.backend);
      const anna = await fixture.backend.repositories.storyCodex.createEntity({
        projectId: project.project.id,
        kindId: 'character',
        label: 'Анна',
        summary: 'Соседка с теплой чашкой.',
      });
      const sceneSetup = readySceneSettings().sceneSetup!;
      await setStorySettings(
        fixture.backend,
        project.defaultSession.id,
        readySceneSettings({
          sceneSetup: {
            ...sceneSetup,
            participants: [anna.id],
            references: {
              ...sceneSetup.references,
              storyEntityIds: ['missing-story-entity-id'],
            },
          },
        }),
      );
      const assistant = await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'assistant',
        content: 'Анна ждет ответа.',
      });

      await expect(
        fixture.backend.services.storyRuntime.generateChoices({
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          assistantMessageId: assistant.id,
        }),
      ).rejects.toThrow(
        /Unknown story entity id.*references\.storyEntityIds.*missing-story-entity-id/i,
      );
      expect(streamChat).not.toHaveBeenCalled();
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects story entity rows without ref_slug before runtime can load them', async () => {
    const streamChat = vi.fn(async function* () {
      yield { type: 'delta' as const, delta: 'Не должно быть вызвано.' };
      yield { type: 'completed' as const, finishReason: 'stop' as const };
    });
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      streamChat,
    };
    const fixture = await createBackendFixture({ get: () => fakeAdapter });

    try {
      const project = await createMockStoryProject(fixture.backend);

      await expect(
        fixture.backend.db
          .insertInto('story_entities')
          .values({
            id: LEGACY_CHARACTER_ID,
            project_id: project.project.id,
            kind_id: 'character',
            label: 'Персонаж без slug',
            summary: '',
            visibility: 'assistant-visible',
            status: 'active',
            attributes_json: {},
            created_at: '2026-05-25T10:00:00.000Z',
            updated_at: '2026-05-25T10:00:00.000Z',
          })
          .execute(),
      ).rejects.toThrow(/ref_slug/i);
      expect(streamChat).not.toHaveBeenCalled();
    } finally {
      await fixture.cleanup();
    }
  });

  it('reuses loaded story entities for narrator refs and canon context', async () => {
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        const text = JSON.stringify(input.messages);

        if (text.includes('scene-state continuity extraction pass')) {
          yield {
            type: 'delta',
            delta:
              '{"version":1,"stats":[],"flags":[],"scene":{},"debug":{"mechanicsUsed":[],"rationale":"No mechanics change."}}',
          };
        } else {
          yield { type: 'delta', delta: 'Анна смотрит на старое письмо.' };
        }

        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture({ get: () => fakeAdapter });

    try {
      const project = await createMockStoryProject(fixture.backend);
      const anna = await fixture.backend.repositories.storyCodex.createEntity({
        projectId: project.project.id,
        kindId: 'character',
        label: 'Анна',
        summary: 'Соседка с теплой чашкой.',
      });
      const letter = await fixture.backend.repositories.storyCodex.createEntity({
        projectId: project.project.id,
        kindId: 'item',
        label: 'Письмо',
        summary: 'Старое письмо из почтового ящика.',
      });
      const sceneSetup = readySceneSettings().sceneSetup!;
      await setStorySettings(
        fixture.backend,
        project.defaultSession.id,
        readySceneSettings({
          sceneSetup: {
            ...sceneSetup,
            participants: [anna.id],
            references: {
              ...sceneSetup.references,
              storyEntityIds: [letter.id],
            },
          },
        }),
      );
      const listEntitiesSpy = vi.spyOn(fixture.backend.repositories.storyCodex, 'listEntities');
      const runtime = createStoryRuntimeService(
        fixture.backend.repositories,
        createTestProviderAdapterRegistry(() => fakeAdapter),
      );

      await runtime.sendTurn(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Я показываю Анне письмо.',
        },
        vi.fn(),
      );

      expect(listEntitiesSpy).toHaveBeenCalledTimes(1);
    } finally {
      await fixture.cleanup();
    }
  });

  it('fits narrator provider context to the selected model input budget', async () => {
    const capturedMessages: ProviderChatMessage[][] = [];
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        capturedMessages.push([...input.messages]);
        const text = JSON.stringify(input.messages);

        if (text.includes('scene-state continuity extraction pass')) {
          yield {
            type: 'delta',
            delta:
              '{"version":1,"stats":[],"flags":[],"scene":{},"debug":{"mechanicsUsed":[],"rationale":"No mechanics change."}}',
          };
        } else {
          yield { type: 'delta', delta: 'Сцена продолжается.' };
        }

        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture({ get: () => fakeAdapter });

    try {
      const contextWindow = 512;
      const project = await createMockStoryProject(fixture.backend);
      const baseSceneSetup = readySceneSettings().sceneSetup!;
      await fixture.backend.repositories.providers.updateModel({
        id: project.project.chatModelId,
        contextWindow,
      });
      await setStorySettings(
        fixture.backend,
        project.defaultSession.id,
        readySceneSettings({
          sceneSetup: {
            ...baseSceneSetup,
            npcAgents: [],
          },
        }),
      );

      for (let index = 0; index < 8; index += 1) {
        await fixture.backend.repositories.messages.appendMessage({
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          role: 'user',
          content: `VERY_OLD_STORY_TURN_${index} ${'давнее действие '.repeat(80)}`,
        });
        await fixture.backend.repositories.messages.appendMessage({
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          role: 'assistant',
          content: `OLD_NARRATOR_TURN_${index} ${'давний ответ '.repeat(80)}`,
        });
      }

      const result = await fixture.backend.services.storyRuntime.sendTurn(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'CURRENT_PLAYER_ACTION_MARKER я проверяю дверь.',
        },
        vi.fn(),
      );

      const narratorMessages = capturedMessages.find((messages) =>
        messages.some((message) => message.content.includes('Ты русский нарратор')),
      );
      const inputBudget = createChatContextBudget({ contextWindow }).inputBudget;
      const estimatedInputTokens = narratorMessages?.reduce(
        (sum, message) => sum + estimateMessageTokens(message),
        0,
      );
      const narratorText = JSON.stringify(narratorMessages);

      expect(narratorMessages).toBeDefined();
      expect(estimatedInputTokens).toBeLessThanOrEqual(inputBudget);
      expect(narratorText).toContain('CURRENT_PLAYER_ACTION_MARKER');
      expect(narratorText).not.toContain('VERY_OLD_STORY_TURN_0');

      await fixture.backend.services.storyRuntime.regenerateAssistantMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          assistantMessageId: result.assistantMessage.id,
          instructions: `REGEN_LONG_INSTRUCTION_MARKER ${'сделай сцену тише '.repeat(120)}`,
        },
        vi.fn(),
      );

      const regenerateMessages = capturedMessages.find((messages) =>
        messages.some(
          (message) => message.role === 'user' && message.content.startsWith('Инструкция'),
        ),
      );
      const estimatedRegenerateInputTokens = regenerateMessages?.reduce(
        (sum, message) => sum + estimateMessageTokens(message),
        0,
      );

      expect(regenerateMessages).toBeDefined();
      expect(estimatedRegenerateInputTokens).toBeLessThanOrEqual(inputBudget);
    } finally {
      await fixture.cleanup();
    }
  });
});
