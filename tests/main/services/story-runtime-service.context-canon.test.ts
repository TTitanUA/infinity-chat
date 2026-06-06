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
      expect(systemText).toContain('file-ref-1');
      expect(systemText).toContain('memory-ref-1');
      expect(systemText).toContain(`storyEntityRefs=[${reference.ref_slug}]`);
      expect(systemText).toContain('event-ref-1');
      expect(systemText).not.toContain(anna.id);
      expect(systemText).not.toContain(guard.id);
      expect(systemText).not.toContain(reference.id);
      expect(systemText).toContain('не печатай choices/scene-state/debug metadata');
      expect(systemText).not.toContain('choices/mechanics/debug metadata');
      expect(systemText).toContain('Choices генерируются отдельным служебным запросом');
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

  it('adds scoped visible story canon to narrator, choices, context state, and trace diagnostics', async () => {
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
        } else if (text.includes('Сгенерируй варианты следующего действия')) {
          yield {
            type: 'delta',
            delta:
              '{"choices":[{"label":"Спросить Анну","actionText":"Я спрашиваю Анну о фонтане.","tags":["canon-aware"],"risk":null,"tone":"quiet","mechanicHooks":{},"rationale":"Uses known canon."}]}',
          };
        } else {
          yield { type: 'delta', delta: 'Анна смотрит на фонтан внимательнее.' };
        }

        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture({ get: () => fakeAdapter });

    try {
      const project = await createMockStoryProject(fixture.backend);
      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      const otherSession = await fixture.backend.repositories.sessions.createSession({
        projectId: project.project.id,
        title: 'Другая сцена',
        settings: {
          story: readySceneSettings({
            sceneSetup: {
              ...readySceneSettings().sceneSetup!,
              confirmedAt: '2026-05-25T11:00:00.000Z',
            },
          }),
        },
      });
      const otherProject = await createMockStoryProject(fixture.backend);

      const anna = await fixture.backend.repositories.storyCodex.createEntity({
        projectId: project.project.id,
        kindId: 'character',
        label: 'CANON_ANNA',
        summary: 'CANON_ANNA_SUMMARY remembers the courtyard fountain.',
        visibility: 'assistant-visible',
      });
      const courtyard = await fixture.backend.repositories.storyCodex.createEntity({
        projectId: project.project.id,
        kindId: 'location',
        label: 'CANON_COURTYARD',
        summary: 'CANON_COURTYARD_SUMMARY has the old dry fountain.',
        visibility: 'user-visible',
      });
      const privateEntity = await fixture.backend.repositories.storyCodex.createEntity({
        projectId: project.project.id,
        kindId: 'character',
        label: 'PRIVATE_ENTITY_SECRET',
        summary: 'PRIVATE_ENTITY_SECRET summary must stay out.',
        visibility: 'private',
      });
      const archivedEntity = await fixture.backend.repositories.storyCodex.createEntity({
        projectId: project.project.id,
        kindId: 'item',
        label: 'ARCHIVED_ENTITY_SECRET',
        summary: 'ARCHIVED_ENTITY_SECRET summary must stay out.',
        visibility: 'assistant-visible',
      });

      await fixture.backend.repositories.storyCodex.archiveEntity({
        projectId: project.project.id,
        id: archivedEntity.id,
      });
      await fixture.backend.repositories.storyCodex.createEntity({
        projectId: otherProject.project.id,
        kindId: 'character',
        label: 'OTHER_PROJECT_ENTITY_SECRET',
        summary: 'OTHER_PROJECT_ENTITY_SECRET summary must stay out.',
        visibility: 'assistant-visible',
      });
      await fixture.backend.repositories.storyCodex.createEvent({
        projectId: project.project.id,
        sessionId: null,
        summary: 'CANON_PROJECT_EVENT the fountain stopped working last spring.',
        entityLinks: [{ entityId: courtyard.id, role: 'place' }],
      });
      await fixture.backend.repositories.storyCodex.createEvent({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        summary: 'CANON_CURRENT_EVENT Anna noticed fresh water under the fountain.',
        entityLinks: [{ entityId: anna.id, role: 'witness' }],
      });
      await fixture.backend.repositories.storyCodex.createEvent({
        projectId: project.project.id,
        sessionId: otherSession.id,
        summary: 'OTHER_SESSION_EVENT_SECRET belongs to another scene.',
        entityLinks: [{ entityId: anna.id, role: 'witness' }],
      });
      await fixture.backend.repositories.storyCodex.createEvent({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        status: 'draft',
        summary: 'DRAFT_EVENT_SECRET is not canon yet.',
        entityLinks: [{ entityId: anna.id, role: 'witness' }],
      });
      await fixture.backend.repositories.storyCodex.createRelation({
        projectId: project.project.id,
        sourceEntityId: anna.id,
        targetEntityId: courtyard.id,
        relationType: 'CANON_RELATION_GUARDS',
        strength: 2,
        visibility: 'assistant-visible',
      });
      await fixture.backend.repositories.storyCodex.createRelation({
        projectId: project.project.id,
        sourceEntityId: anna.id,
        targetEntityId: courtyard.id,
        relationType: 'PRIVATE_RELATION_SECRET',
        strength: 5,
        visibility: 'private',
      });
      await fixture.backend.repositories.storyCodex.createRelation({
        projectId: project.project.id,
        sourceEntityId: anna.id,
        targetEntityId: privateEntity.id,
        relationType: 'RELATION_TO_PRIVATE_ENTITY_SECRET',
        strength: 4,
        visibility: 'assistant-visible',
      });

      const result = await fixture.backend.services.storyRuntime.sendTurn(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Я спрашиваю Анну про фонтан.',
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
      const narratorText = JSON.stringify(narratorRequest);
      const choiceText = JSON.stringify(choiceRequest);

      for (const text of [narratorText, choiceText]) {
        expect(text).toContain('Story canon context');
        expect(text).toContain(`CANON_ANNA (${anna.ref_slug})`);
        expect(text).toContain(`CANON_COURTYARD (${courtyard.ref_slug})`);
        expect(text).toContain('CANON_PROJECT_EVENT');
        expect(text).toContain('CANON_CURRENT_EVENT');
        expect(text).toContain(`place=CANON_COURTYARD (${courtyard.ref_slug})`);
        expect(text).toContain(`witness=CANON_ANNA (${anna.ref_slug})`);
        expect(text).toContain(
          `CANON_ANNA (${anna.ref_slug}) -> CANON_COURTYARD (${courtyard.ref_slug})`,
        );
        expect(text).toContain('CANON_RELATION_GUARDS');
        expect(text).not.toContain(anna.id);
        expect(text).not.toContain(courtyard.id);
        expect(text).not.toContain('PRIVATE_ENTITY_SECRET');
        expect(text).not.toContain('ARCHIVED_ENTITY_SECRET');
        expect(text).not.toContain('OTHER_PROJECT_ENTITY_SECRET');
        expect(text).not.toContain('OTHER_SESSION_EVENT_SECRET');
        expect(text).not.toContain('DRAFT_EVENT_SECRET');
        expect(text).not.toContain('PRIVATE_RELATION_SECRET');
        expect(text).not.toContain('RELATION_TO_PRIVATE_ENTITY_SECRET');
      }

      const contextState = await fixture.backend.services.storyRuntime.getContextState({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
      });

      expect(contextState.preview.segments).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: 'storyCanon',
            label: 'Story canon',
            included: true,
          }),
        ]),
      );
      expect(contextState.lastRun?.segments).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: 'storyCanon' })]),
      );

      const trace = await fixture.backend.services.messageTraces.get({
        sessionId: project.defaultSession.id,
        assistantMessageId: result.assistantMessage.id,
      });
      const traceText = JSON.stringify(trace);

      expect(trace?.graph.nodes).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: 'contextAssembly', kind: 'contextAssembly' }),
          expect.objectContaining({ id: 'providerRequest', kind: 'providerRequest' }),
        ]),
      );
      expect(traceText).toContain('[redacted:story-canon]');
      expect(traceText).not.toContain('CANON_ANNA_SUMMARY');
      expect(traceText).not.toContain('CANON_PROJECT_EVENT');
    } finally {
      await fixture.cleanup();
    }
  });

  it('prioritizes semantic story canon hits inside the existing story canon segment', async () => {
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
          yield { type: 'delta', delta: 'Анна вспоминает важную деталь.' };
        }

        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture();
    const storyCanonSemanticRetriever = {
      retrieve: vi.fn(async () => ({
        entityIds: [] as string[],
        eventIds: [] as string[],
        scores: {},
      })),
    };

    try {
      const project = await createMockStoryProject(fixture.backend);
      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      for (let index = 0; index < 82; index += 1) {
        await fixture.backend.repositories.storyCodex.createEntity({
          projectId: project.project.id,
          kindId: 'character',
          label: `IRRELEVANT_${String(index).padStart(2, '0')}`,
          name: `IRRELEVANT_${String(index).padStart(2, '0')}`,
          summary: 'Фоновая запись кодекса.',
          visibility: 'assistant-visible',
        });
      }
      const relevant = await fixture.backend.repositories.storyCodex.createEntity({
        projectId: project.project.id,
        kindId: 'character',
        label: 'ZZZ_SEMANTIC_RELEVANT_ENTITY',
        summary: 'Эта запись должна попасть в story canon через semantic hit.',
        visibility: 'assistant-visible',
      });
      storyCanonSemanticRetriever.retrieve.mockResolvedValue({
        entityIds: [relevant.id],
        eventIds: [],
        scores: { [relevant.id]: 0.97 },
      });
      const runtime = createStoryRuntimeService(
        fixture.backend.repositories,
        createTestProviderAdapterRegistry(() => fakeAdapter),
        undefined,
        { storyCanonSemanticRetriever },
      );

      await runtime.sendTurn(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Я спрашиваю Анну о старом фонтане.',
        },
        vi.fn(),
      );

      const narratorRequest = capturedMessages.find((messages) => {
        const text = JSON.stringify(messages);

        return (
          text.includes('Story project setup') &&
          !text.includes('scene-state continuity extraction pass')
        );
      });
      const narratorText = JSON.stringify(narratorRequest);

      expect(storyCanonSemanticRetriever.retrieve).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          query: expect.stringContaining('Я спрашиваю Анну о старом фонтане.'),
        }),
      );
      expect(narratorText).toContain('Story canon context');
      expect(narratorText).toContain('ZZZ_SEMANTIC_RELEVANT_ENTITY');
    } finally {
      await fixture.cleanup();
    }
  });
});
