// @vitest-environment node

import { mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createMainBackend } from '@main/backend';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import { ProviderError } from '@main/providers/provider-errors';
import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import { createStoryRepositories } from '@main/story/story-repositories';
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
  const storySettings = {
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
  } as const;

  const created = await backend.services.projects.createStory({
    title: 'История с двориком',
    providerId: provider.id,
    chatModelId: chatModel.id,
    settings: storySettings,
  });

  return { ...created, storySettings };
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

function readStoryMechanicsMetadata(message: { metadata: unknown }) {
  const metadata = message.metadata;

  if (typeof metadata !== 'object' || metadata === null || !('story' in metadata)) {
    return undefined;
  }

  const story = metadata.story;

  if (typeof story !== 'object' || story === null || !('mechanics' in story)) {
    return undefined;
  }

  return story.mechanics as Record<string, unknown> | undefined;
}

function readStoryChoicesMetadata(message: { metadata: unknown }) {
  const metadata = message.metadata;

  if (typeof metadata !== 'object' || metadata === null || !('story' in metadata)) {
    return undefined;
  }

  const story = metadata.story;

  if (typeof story !== 'object' || story === null || !('choices' in story)) {
    return undefined;
  }

  return story.choices as Record<string, unknown> | undefined;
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

  it('persists the selected generated choice id on the player turn metadata', async () => {
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: 'Нарратор отвечает на выбранный вариант.' };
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
          content: 'Я тихо стучу в дверь.',
          selectedChoiceId: 'choice-knock',
        },
        vi.fn(),
      );
      const messages = await fixture.backend.services.messages.listRecent({
        sessionId: project.defaultSession.id,
        limit: 10,
      });

      expect(messages[0]?.metadata).toMatchObject({
        story: {
          mode: 'interactive-story',
          selectedChoiceId: 'choice-knock',
          turnKind: 'player-action',
        },
      });
    } finally {
      await fixture.cleanup();
    }
  });

  it('generates action choices as separate assistant metadata without changing narrator prose', async () => {
    const capturedMessages: ProviderChatMessage[][] = [];
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        capturedMessages.push([...input.messages]);
        yield {
          type: 'delta',
          delta:
            '```json\n{"choices":[{"label":"Постучать","actionText":"Я тихо стучу в дверь.","tags":["careful"],"risk":null,"tone":"quiet","mechanicHooks":{"trust":1},"rationale":"Мягкий бытовой ход."},{"label":"Позвать Анну","actionText":"Я зову Анну из коридора.","tags":["social"]}]}\n```',
        };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture({ get: () => fakeAdapter });

    try {
      const project = await createMockStoryProject(fixture.backend);
      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'user',
        content: 'Я подхожу к двери.',
      });
      const assistant = await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'assistant',
        content: 'За дверью слышно, как кто-то ставит чашку на стол.',
        metadata: {
          story: {
            mechanics: {
              stateAfterSnapshotId: 'snapshot-after-turn',
            },
          },
        },
      });

      const result = await fixture.backend.services.storyRuntime.generateChoices({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        assistantMessageId: assistant.id,
      });
      const storedAssistant = await fixture.backend.services.messages.listRecent({
        sessionId: project.defaultSession.id,
        limit: 10,
      });
      const updatedAssistant = storedAssistant.find((message) => message.id === assistant.id);

      expect(result.assistantMessage.content).toBe(
        'За дверью слышно, как кто-то ставит чашку на стол.',
      );
      expect(result.choices).toEqual([
        expect.objectContaining({
          label: 'Постучать',
          actionText: 'Я тихо стучу в дверь.',
          tags: ['careful'],
          mechanicHooks: { trust: 1 },
        }),
        expect.objectContaining({
          label: 'Позвать Анну',
          actionText: 'Я зову Анну из коридора.',
          tags: ['social'],
        }),
      ]);
      expect(readStoryChoicesMetadata(updatedAssistant!)).toMatchObject({
        sourceAssistantMessageId: assistant.id,
        choices: expect.arrayContaining([
          expect.objectContaining({
            id: result.choices[0]?.id,
            actionText: 'Я тихо стучу в дверь.',
          }),
        ]),
        rawText: expect.stringContaining('"choices"'),
      });
      expect(capturedMessages[0]?.some((message) => message.content.includes('JSON'))).toBe(true);
      expect(updatedAssistant?.content).not.toContain('```json');
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects choice generation for non-latest narrator turns without mutating metadata', async () => {
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: '{"choices":[]}' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture({ get: () => fakeAdapter });

    try {
      const project = await createMockStoryProject(fixture.backend);
      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      await fixture.backend.repositories.messages.appendMessage({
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
        metadata: { story: { mechanics: { stateAfterSnapshotId: 'old-snapshot' } } },
      });
      await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'user',
        content: 'Второе действие',
      });
      await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'assistant',
        content: 'Последний ответ',
      });

      await expect(
        fixture.backend.services.storyRuntime.generateChoices({
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          assistantMessageId: oldAssistant.id,
        }),
      ).rejects.toThrow('последнего ответа нарратора');

      const storedMessages = await fixture.backend.services.messages.listRecent({
        sessionId: project.defaultSession.id,
        limit: 10,
      });
      const storedOldAssistant = storedMessages.find((message) => message.id === oldAssistant.id);

      expect(readStoryChoicesMetadata(storedOldAssistant!)).toBeUndefined();
    } finally {
      await fixture.cleanup();
    }
  });

  it('does not mutate assistant metadata when choice generation returns invalid JSON', async () => {
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: 'не json' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture({ get: () => fakeAdapter });

    try {
      const project = await createMockStoryProject(fixture.backend);
      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'user',
        content: 'Я подхожу к двери.',
      });
      const assistant = await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'assistant',
        content: 'За дверью тихо.',
        metadata: { story: { mechanics: { stateAfterSnapshotId: 'snapshot-after' } } },
      });

      await expect(
        fixture.backend.services.storyRuntime.generateChoices({
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          assistantMessageId: assistant.id,
        }),
      ).rejects.toThrow('корректный JSON');

      const storedAssistant = await fixture.backend.services.messages.listRecent({
        sessionId: project.defaultSession.id,
        limit: 10,
      });
      const updatedAssistant = storedAssistant.find((message) => message.id === assistant.id);

      expect(readStoryChoicesMetadata(updatedAssistant!)).toBeUndefined();
      expect(updatedAssistant?.metadata).toMatchObject({
        story: { mechanics: { stateAfterSnapshotId: 'snapshot-after' } },
      });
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
      expect(systemText).toContain('не печатай choices/mechanics/debug metadata');
      expect(systemText).toContain('Choices генерируются отдельным служебным запросом');
      expect(capturedMessages[0]).toContainEqual({ role: 'user', content: 'Я говорю с Анной.' });
    } finally {
      await fixture.cleanup();
    }
  });

  it('runs selected character agents before narrator and redacts private context from narrator metadata', async () => {
    const capturedMessages: ProviderChatMessage[][] = [];
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        capturedMessages.push([...input.messages]);
        const text = JSON.stringify(input.messages);

        if (text.includes('story character agent intent request')) {
          if (text.includes('PRIVATE_ANNA_SECRET')) {
            yield {
              type: 'delta',
              delta:
                '{"publicIntent":"Offer tea without explaining why.","speech":"Хочешь чаю? PRIVATE_ANNA_SECRET","action":"подвигает чашку ближе","visibleEmotion":"осторожная забота","publicConstraints":["не раскрывать письмо","PRIVATE_ANNA_SECRET"],"privateReasoning":"PRIVATE_ANNA_SECRET should stay hidden"}',
            };
          } else {
            yield {
              type: 'delta',
              delta:
                '{"publicIntent":"Watch the player from the doorway.","speech":null,"action":"задерживается у двери","visibleEmotion":"настороженность","publicConstraints":["говорить мало"],"privateReasoning":"PRIVATE_BORIS_SECRET should stay hidden"}',
            };
          }
        } else if (text.includes('mechanics extraction pass')) {
          yield {
            type: 'delta',
            delta:
              '{"version":1,"stats":[],"flags":[],"debug":{"mechanicsUsed":["none"],"rationale":"No mechanics change."}}',
          };
        } else {
          yield {
            type: 'delta',
            delta: 'Анна придвигает чашку, а Борис задерживается в дверях.',
          };
        }

        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture({ get: () => fakeAdapter });

    try {
      const project = await createMockStoryProject(fixture.backend);
      const storyRepos = createStoryRepositories(fixture.backend.db);
      const anna = await storyRepos.entities.create({
        projectId: project.project.id,
        kindId: 'character',
        name: 'Анна',
        summary: 'Соседка с теплой чашкой.',
      });
      const boris = await storyRepos.entities.create({
        projectId: project.project.id,
        kindId: 'character',
        name: 'Борис',
        summary: 'Сосед, который редко говорит.',
      });

      await fixture.backend.services.storyCharacterAgents.updateCharacterAgent({
        projectId: project.project.id,
        entityId: anna.id,
        config: {
          enabled: true,
          displayName: 'Анна',
          publicPersona: 'Теплая и наблюдательная.',
          privateNotes: 'PRIVATE_ANNA_SECRET хранит старое письмо.',
          goals: ['поддержать игрока'],
          boundaries: ['не раскрывать письмо'],
        },
      });
      await fixture.backend.services.storyCharacterAgents.updateCharacterAgent({
        projectId: project.project.id,
        entityId: boris.id,
        config: {
          enabled: true,
          displayName: 'Борис',
          publicPersona: 'Молчаливый и осторожный.',
          privateNotes: 'PRIVATE_BORIS_SECRET видел ночной свет.',
          goals: ['понять, опасен ли игрок'],
          boundaries: ['не говорить первым'],
        },
      });

      const sceneSetup = readySceneSettings().sceneSetup!;
      await setStorySettings(
        fixture.backend,
        project.defaultSession.id,
        readySceneSettings({
          sceneSetup: {
            ...sceneSetup,
            participants: ['player-neighbor', anna.id, boris.id],
            npcAgents: [
              { entityId: anna.id, enabled: true, agentMode: 'manual' },
              { entityId: boris.id, enabled: true, agentMode: 'manual' },
            ],
          },
        }),
      );

      const result = await fixture.backend.services.storyRuntime.sendTurn(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Я спрашиваю, почему все собрались на кухне.',
        },
        vi.fn(),
      );
      const serializedCalls = capturedMessages.map((messages) => JSON.stringify(messages));
      const agentCalls = serializedCalls.filter((text) =>
        text.includes('story character agent intent request'),
      );
      const narratorCall = serializedCalls.find((text) =>
        text.includes('Sanitized character agent intents'),
      );
      const storedRuns =
        await fixture.backend.repositories.storyCharacterAgents.listRunsForAssistantMessage(
          result.assistantMessage.id,
        );
      const serializedMetadata = JSON.stringify(result.assistantMessage.metadata);

      expect(agentCalls).toHaveLength(2);
      expect(agentCalls[0]).toContain('PRIVATE_ANNA_SECRET');
      expect(agentCalls[0]).not.toContain('PRIVATE_BORIS_SECRET');
      expect(agentCalls[1]).toContain('PRIVATE_BORIS_SECRET');
      expect(agentCalls[1]).not.toContain('PRIVATE_ANNA_SECRET');
      expect(narratorCall).toContain('Offer tea without explaining why.');
      expect(narratorCall).toContain('Watch the player from the doorway.');
      expect(narratorCall).not.toContain('PRIVATE_ANNA_SECRET');
      expect(narratorCall).not.toContain('PRIVATE_BORIS_SECRET');
      expect(storedRuns).toHaveLength(2);
      expect(storedRuns).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            status: 'ok',
            sanitized_intent_json: expect.objectContaining({
              publicIntent: 'Offer tea without explaining why.',
            }),
          }),
          expect.objectContaining({
            status: 'ok',
            sanitized_intent_json: expect.objectContaining({
              publicIntent: 'Watch the player from the doorway.',
            }),
          }),
        ]),
      );
      expect(serializedMetadata).toContain('characterAgents');
      expect(serializedMetadata).toContain('Offer tea without explaining why.');
      expect(serializedMetadata).not.toContain('PRIVATE_ANNA_SECRET');
      expect(serializedMetadata).not.toContain('PRIVATE_BORIS_SECRET');
    } finally {
      await fixture.cleanup();
    }
  });

  it('includes current session mechanics state in the narrator context', async () => {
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
        content: 'Подготовка механик',
      });
      const setupAssistant = await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'assistant',
        content: 'Механики подготовлены',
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

      expect(narratorSystemText).toContain('Current session mechanics state');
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

  it('applies a completed narrator turn mechanics delta and stores debug metadata without changing prose', async () => {
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        const systemText =
          input.messages.find((message) => message.role === 'system')?.content ?? '';
        if (systemText.includes('mechanics extraction pass')) {
          yield {
            type: 'delta',
            delta: '{"version":1,"stats":[{"id":"curiosity","delta":1,"reason":"Investigated"}],',
          };
          yield {
            type: 'delta',
            delta:
              '"flags":[{"id":"askedAboutFountain","value":true}],"scene":{"objective":"Follow Anna to the fountain"},"debug":{"mechanicsUsed":["curiosity"],"rationale":"The player investigates the fountain."}}',
          };
        } else {
          yield { type: 'delta', delta: 'Нарратор оставляет видимую прозу без JSON.' };
        }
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
      expect(deltas).toHaveLength(1);
      expect(currentSnapshot?.revision).toBe(1);
      expect(currentSnapshot?.state_json).toMatchObject({
        stats: expect.arrayContaining([expect.objectContaining({ id: 'curiosity', value: 2 })]),
        flags: { askedAboutFountain: true },
        scene: { objective: 'Follow Anna to the fountain' },
      });
      expect(messages.at(-1)?.metadata).toMatchObject({
        story: {
          mechanics: {
            stateBeforeSnapshotId: expect.any(String),
            deltaId: deltas[0]?.id,
            stateAfterSnapshotId: currentSnapshot?.id,
            delta: expect.objectContaining({
              stats: [expect.objectContaining({ id: 'curiosity', delta: 1 })],
            }),
            rejectedChanges: [],
            extractionRawText: expect.stringContaining('"askedAboutFountain"'),
          },
        },
      });
      expect(emit.mock.calls.map(([event]) => event.type)).toEqual([
        'started',
        'delta',
        'completed',
      ]);
    } finally {
      await fixture.cleanup();
    }
  });

  it('creates sequential mechanics revisions for completed story turns', async () => {
    let narratorCallCount = 0;
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        const systemText =
          input.messages.find((message) => message.role === 'system')?.content ?? '';
        if (systemText.includes('mechanics extraction pass')) {
          const userText = input.messages.find((message) => message.role === 'user')?.content ?? '';
          const delta = userText.includes('Ответ 2')
            ? '{"version":1,"stats":[{"id":"trust","delta":1,"reason":"Trusted Anna"}],"flags":[],"debug":{"mechanicsUsed":["trust"],"rationale":"Second turn trust."}}'
            : '{"version":1,"stats":[{"id":"curiosity","delta":1,"reason":"Investigated"}],"flags":[],"debug":{"mechanicsUsed":["curiosity"],"rationale":"First turn curiosity."}}';
          yield { type: 'delta', delta };
        } else {
          narratorCallCount += 1;
          yield { type: 'delta', delta: `Ответ ${narratorCallCount}` };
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
      expect(snapshotAfterFirst).toMatchObject({
        revision: 1,
        source_message_id: firstTurn.assistantMessage.id,
      });
      expect(snapshotAfterSecond).toMatchObject({
        revision: 2,
        source_message_id: secondTurn.assistantMessage.id,
        state_json: {
          stats: expect.arrayContaining([
            expect.objectContaining({ id: 'curiosity', value: 2 }),
            expect.objectContaining({ id: 'trust', value: 1 }),
          ]),
        },
      });
      expect(deltas).toHaveLength(2);
      expect(deltas[0]).toMatchObject({
        user_message_id: firstTurn.userMessage.id,
        assistant_message_id: firstTurn.assistantMessage.id,
        base_snapshot_id: initialSnapshot.id,
        resulting_snapshot_id: snapshotAfterFirst?.id,
      });
      expect(deltas[1]).toMatchObject({
        user_message_id: secondTurn.userMessage.id,
        assistant_message_id: secondTurn.assistantMessage.id,
        base_snapshot_id: snapshotAfterFirst?.id,
        resulting_snapshot_id: snapshotAfterSecond?.id,
      });
      expect(readStoryMechanicsMetadata(firstTurn.assistantMessage)).toMatchObject({
        stateBeforeSnapshotId: initialSnapshot.id,
        stateAfterSnapshotId: snapshotAfterFirst?.id,
        deltaId: deltas[0]?.id,
      });
      expect(readStoryMechanicsMetadata(secondTurn.assistantMessage)).toMatchObject({
        stateBeforeSnapshotId: snapshotAfterFirst?.id,
        stateAfterSnapshotId: snapshotAfterSecond?.id,
        deltaId: deltas[1]?.id,
      });
    } finally {
      await fixture.cleanup();
    }
  });

  it('keeps a completed narrator turn and leaves state unchanged when mechanics extraction fails', async () => {
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        const systemText =
          input.messages.find((message) => message.role === 'system')?.content ?? '';
        if (systemText.includes('mechanics extraction pass')) {
          yield { type: 'delta', delta: '{not json' };
        } else {
          yield { type: 'delta', delta: 'Видимая проза завершена.' };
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
          story: expect.objectContaining({
            mechanics: {
              stateBeforeSnapshotId: currentSnapshot?.id,
              error: expect.stringContaining('Invalid JSON'),
              extractionRawText: '{not json',
            },
          }),
        }),
      });
      expect(deltas).toEqual([]);
      expect(currentSnapshot).toEqual(initialSnapshot);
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

  it('rolls back and regenerates story turns while replacing branch-linked mechanics state', async () => {
    const capturedMessages: ProviderChatMessage[][] = [];
    let narratorCallCount = 0;
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        capturedMessages.push([...input.messages]);
        const systemText =
          input.messages.find((message) => message.role === 'system')?.content ?? '';
        if (systemText.includes('mechanics extraction pass')) {
          const userText = input.messages.find((message) => message.role === 'user')?.content ?? '';
          const narratorProseMatch = userText.match(/Narrator prose:\n([\s\S]*)$/);
          const narratorProse = narratorProseMatch?.[1] ?? '';
          const deltaByProse: Record<string, string> = {
            'Ответ 1':
              '{"version":1,"stats":[{"id":"curiosity","delta":1,"reason":"First branch"}],"flags":[],"debug":{"mechanicsUsed":["curiosity"],"rationale":"First branch."}}',
            'Ответ 2':
              '{"version":1,"stats":[{"id":"trust","delta":1,"reason":"Second branch"}],"flags":[],"debug":{"mechanicsUsed":["trust"],"rationale":"Second branch."}}',
            'Ответ 3':
              '{"version":1,"stats":[{"id":"curiosity","delta":-1,"reason":"Rollback replacement"}],"flags":[],"debug":{"mechanicsUsed":["curiosity"],"rationale":"Rollback replacement."}}',
            'Ответ 4':
              '{"version":1,"stats":[{"id":"trust","delta":2,"reason":"Regenerate replacement"}],"flags":[],"debug":{"mechanicsUsed":["trust"],"rationale":"Regenerate replacement."}}',
          };
          yield {
            type: 'delta',
            delta:
              deltaByProse[narratorProse] ??
              '{"version":1,"stats":[],"flags":[],"debug":{"mechanicsUsed":["none"],"rationale":"No mechanics change."}}',
          };
        } else {
          narratorCallCount += 1;
          yield { type: 'delta', delta: `Ответ ${narratorCallCount}` };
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

      expect(deltasBeforeRollback).toHaveLength(2);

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

      expect(rollbackDeltas).toHaveLength(1);
      expect(rollbackDeltas[0]?.id).not.toBe(deltasBeforeRollback[0]?.id);
      expect(rollbackDeltas[0]?.id).not.toBe(deltasBeforeRollback[1]?.id);
      expect(rollbackDeltas[0]).toMatchObject({
        user_message_id: firstTurn.userMessage.id,
        assistant_message_id: afterRollback[1]?.id,
        base_snapshot_id: initialSnapshot.id,
        resulting_snapshot_id: rollbackSnapshot?.id,
      });
      expect(
        rollbackDeltas.some(
          (delta) => delta.assistant_message_id === secondTurn.assistantMessage.id,
        ),
      ).toBe(false);
      expect(rollbackSnapshot).toMatchObject({
        revision: 1,
        source_message_id: afterRollback[1]?.id,
        state_json: {
          stats: expect.arrayContaining([expect.objectContaining({ id: 'curiosity', value: 0 })]),
        },
      });
      expect(readStoryMechanicsMetadata(afterRollback[1]!)).toMatchObject({
        stateBeforeSnapshotId: initialSnapshot.id,
        stateAfterSnapshotId: rollbackSnapshot?.id,
        deltaId: rollbackDeltas[0]?.id,
      });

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
      expect(regenerateDeltas).toHaveLength(1);
      expect(regenerateDeltas[0]?.id).not.toBe(rollbackDeltas[0]?.id);
      expect(regenerateDeltas[0]).toMatchObject({
        user_message_id: firstTurn.userMessage.id,
        assistant_message_id: afterRegenerate[1]?.id,
        base_snapshot_id: initialSnapshot.id,
        resulting_snapshot_id: regenerateSnapshot?.id,
      });
      expect(regenerateSnapshot).toMatchObject({
        revision: 1,
        source_message_id: afterRegenerate[1]?.id,
        state_json: {
          stats: expect.arrayContaining([
            expect.objectContaining({ id: 'curiosity', value: 1 }),
            expect.objectContaining({ id: 'trust', value: 2 }),
          ]),
        },
      });
      expect(readStoryMechanicsMetadata(afterRegenerate[1]!)).toMatchObject({
        stateBeforeSnapshotId: initialSnapshot.id,
        stateAfterSnapshotId: regenerateSnapshot?.id,
        deltaId: regenerateDeltas[0]?.id,
      });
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
