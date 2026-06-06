// @vitest-environment node

import { mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createMainBackend } from '@main/backend';
import { createChatContextBudget, estimateMessageTokens } from '@main/chat/context-budget';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import { ProviderError } from '@main/providers/provider-errors';
import type {
  ProviderAdapter,
  ProviderChatMessage,
  ProviderChatStreamEvent,
} from '@main/providers/types';
import { createStoryRuntimeService } from '@main/services/story-runtime-service';
import { createStoryRepositories } from '@main/story/story-repositories';
import type { StorySceneSessionSettings } from '@shared/story-settings';
import { createPostgresTestDb } from '../db/postgres-test-db';

const LEGACY_CHARACTER_ID = '00000000-0000-4000-8000-000000000099';
let currentDefaultParticipantId = '00000000-0000-4000-8000-000000000001';

type LegacyProviderAdapter = Omit<ProviderAdapter, 'completeChat'> &
  Partial<Pick<ProviderAdapter, 'completeChat'>>;

function withLegacyCompleteChat(adapter: LegacyProviderAdapter): ProviderAdapter {
  if (adapter.completeChat !== undefined) {
    return adapter as ProviderAdapter;
  }

  return {
    ...adapter,
    async completeChat(input) {
      return collectLegacyProviderCompletion(adapter.streamChat(input));
    },
  };
}

async function collectLegacyProviderCompletion(
  events: AsyncIterable<ProviderChatStreamEvent>,
): Promise<{ readonly content: string; readonly finishReason: string | null }> {
  let content = '';
  let finishReason: string | null = null;

  for await (const event of events) {
    if (event.type === 'delta') {
      content += event.delta;
    } else {
      finishReason = event.finishReason;
    }
  }

  return { content, finishReason };
}

function withLegacyCompleteChatRegistry(
  registry: ProviderAdapterRegistry,
): ProviderAdapterRegistry {
  return {
    get(kind) {
      return withLegacyCompleteChat(registry.get(kind) as LegacyProviderAdapter);
    },
  };
}

function createTestProviderAdapterRegistry(
  get: ProviderAdapterRegistry['get'],
): ProviderAdapterRegistry {
  return withLegacyCompleteChatRegistry({ get });
}

async function createBackendFixture(providerAdapters?: ProviderAdapterRegistry) {
  const userDataPath = join(tmpdir(), `infinity-story-runtime-${crypto.randomUUID()}`);
  await mkdir(userDataPath, { recursive: true });
  const postgres = await createPostgresTestDb();
  const backend = await createMainBackend({
    postgresPool: postgres.pool,
    userDataPath,
    ...(providerAdapters === undefined
      ? {}
      : { providerAdapters: withLegacyCompleteChatRegistry(providerAdapters) }),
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

async function createMockStoryProject(
  backend: Awaited<ReturnType<typeof createMainBackend>>,
  settingsOverrides: { readonly memoryEnabled?: boolean } = {},
) {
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
    memoryEnabled: settingsOverrides.memoryEnabled ?? true,
    filesEnabled: true,
  } as const;

  const created = await backend.services.projects.createStory({
    title: 'История с двориком',
    providerId: provider.id,
    chatModelId: chatModel.id,
  });
  await backend.repositories.projects.updateProjectConfiguration({
    id: created.project.id,
    providerId: provider.id,
    chatModelId: chatModel.id,
    embeddingModelId: null,
    rerankerModelId: null,
    settings: {
      createdBy: 'test-story-runtime',
      settingsVersion: 2,
      story: storySettings,
    },
  });
  const project = await backend.services.projects.get({ id: created.project.id });
  const defaultSession = await backend.services.storyScenes.create({
    projectId: created.project.id,
    title: 'Сцена 1',
  });
  const defaultParticipantId = crypto.randomUUID();
  currentDefaultParticipantId = defaultParticipantId;
  await backend.db
    .insertInto('story_entities')
    .values({
      id: defaultParticipantId,
      project_id: created.project.id,
      kind_id: 'character',
      label: 'Игрок-сосед',
      summary: 'Базовый участник тестовой сцены.',
      visibility: 'assistant-visible',
      status: 'active',
      attributes_json: {},
      ref_slug: 'CH_DEFAULT_PARTICIPANT_1',
      created_at: '2026-05-25T10:00:00.000Z',
      updated_at: '2026-05-25T10:00:00.000Z',
    })
    .execute();

  return { defaultSession, project: project!, storySettings };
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
      participants: [currentDefaultParticipantId],
      actors: [],
      npcAgents: [],
      openingSituation: 'DISTINCTIVE_OPENING игрок замечает свет в пустой квартире.',
      possibleDevelopments: [
        'DISTINCTIVE_DEVELOPMENT соседка признается, что слышала шаги.',
        'Можно проверить фонтан до дождя.',
      ],
      softLengthTarget: { unit: 'words', value: 180, note: 'DISTINCTIVE_LENGTH около 180 слов' },
      references: {
        fileIds: ['file-ref-1'],
        memoryItemIds: ['memory-ref-1'],
        storyEntityIds: [],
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

function readStorySubjectiveProposalsMetadata(message: { metadata: unknown }) {
  const metadata = message.metadata;

  if (typeof metadata !== 'object' || metadata === null || !('story' in metadata)) {
    return undefined;
  }

  const story = metadata.story;

  if (typeof story !== 'object' || story === null || !('subjectiveProposals' in story)) {
    return undefined;
  }

  return story.subjectiveProposals as Record<string, unknown> | undefined;
}

function subjectiveValue(
  overrides: Partial<{
    readonly summary: string;
    readonly evidence: string[];
    readonly confidence: number;
    readonly polarity: number;
    readonly band: number | null;
    readonly details: Record<string, unknown>;
  }> = {},
) {
  return {
    summary: 'Max quietly updates his image of the hero.',
    evidence: ['The hero kept the promise in front of Max.'],
    confidence: 0.72,
    polarity: 0.4,
    band: 1,
    details: {},
    ...overrides,
  };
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

  it('enqueues session-scoped memory extraction after a completed story narrator turn', async () => {
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: 'Нарратор отвечает.' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture();
    const memoryExtractionPolicy = {
      afterAssistantCompletion: vi.fn(async () => ({
        status: 'enqueued' as const,
        jobId: 'job-story-1',
      })),
    };

    try {
      const project = await createMockStoryProject(fixture.backend);
      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      const runtime = createStoryRuntimeService(
        fixture.backend.repositories,
        createTestProviderAdapterRegistry(() => fakeAdapter),
        undefined,
        { memoryExtractionPolicy },
      );

      const result = await runtime.sendTurn(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Я запоминаю синюю чашку Анны.',
        },
        vi.fn(),
      );

      expect(memoryExtractionPolicy.afterAssistantCompletion).toHaveBeenCalledTimes(1);
      expect(memoryExtractionPolicy.afterAssistantCompletion).toHaveBeenCalledWith({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        runId: result.runId,
        userMessageId: result.userMessage.id,
        assistantMessageId: result.assistantMessage.id,
        memoryEnabled: true,
        source: 'story-narrator-turn',
        candidateScopeType: 'session',
      });
    } finally {
      await fixture.cleanup();
    }
  });

  it('skips story memory extraction when story memory is disabled', async () => {
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: 'Нарратор отвечает.' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture();
    const memoryExtractionPolicy = {
      afterAssistantCompletion: vi.fn(async () => ({
        status: 'skipped' as const,
        reason: 'memory-disabled' as const,
      })),
    };

    try {
      const project = await createMockStoryProject(fixture.backend, { memoryEnabled: false });
      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      const runtime = createStoryRuntimeService(
        fixture.backend.repositories,
        createTestProviderAdapterRegistry(() => fakeAdapter),
        undefined,
        { memoryExtractionPolicy },
      );

      await runtime.sendTurn(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Я смотрю на фонтан.',
        },
        vi.fn(),
      );

      expect(memoryExtractionPolicy.afterAssistantCompletion).toHaveBeenCalledWith(
        expect.objectContaining({
          memoryEnabled: false,
          source: 'story-narrator-turn',
          candidateScopeType: 'session',
        }),
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('skips story memory extraction when automatic extraction is disabled', async () => {
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: 'Нарратор отвечает.' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture();
    const memoryExtractionPolicy = {
      afterAssistantCompletion: vi.fn(async () => ({
        status: 'skipped' as const,
        reason: 'memory-disabled' as const,
      })),
    };

    try {
      const project = await createMockStoryProject(fixture.backend);
      await fixture.backend.repositories.appSettings.set('memorySettings', {
        automaticExtractionEnabled: false,
        summaryRefreshEnabled: false,
        retrievalBudgetLevel: 'balanced',
        candidateReviewStrictness: 'balanced',
      });
      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      const runtime = createStoryRuntimeService(
        fixture.backend.repositories,
        createTestProviderAdapterRegistry(() => fakeAdapter),
        undefined,
        { memoryExtractionPolicy },
      );

      await runtime.sendTurn(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Я смотрю на записку.',
        },
        vi.fn(),
      );

      expect(memoryExtractionPolicy.afterAssistantCompletion).toHaveBeenCalledWith(
        expect.objectContaining({
          memoryEnabled: false,
          source: 'story-narrator-turn',
          candidateScopeType: 'session',
        }),
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('does not call story memory extraction policy when provider stream fails', async () => {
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
    const fixture = await createBackendFixture();
    const memoryExtractionPolicy = {
      afterAssistantCompletion: vi.fn(async () => ({
        status: 'enqueued' as const,
        jobId: 'job-story-1',
      })),
    };

    try {
      const project = await createMockStoryProject(fixture.backend);
      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      const runtime = createStoryRuntimeService(
        fixture.backend.repositories,
        createTestProviderAdapterRegistry(() => fakeAdapter),
        undefined,
        { memoryExtractionPolicy },
      );

      await expect(
        runtime.sendTurn(
          {
            projectId: project.project.id,
            sessionId: project.defaultSession.id,
            content: 'Я делаю шаг вперед.',
          },
          vi.fn(),
        ),
      ).rejects.toBe(providerError);

      expect(memoryExtractionPolicy.afterAssistantCompletion).not.toHaveBeenCalled();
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
    const completeChat = vi.fn(async (input) => {
      capturedMessages.push([...input.messages]);

      return {
        content:
          '```json\n{"choices":[{"label":"Постучать","actionText":"Я тихо стучу в дверь.","tags":["careful"],"risk":null,"tone":"quiet","mechanicHooks":{"trust":1},"rationale":"Мягкий бытовой ход."},{"label":"Позвать Анну","actionText":"Я зову Анну из коридора.","tags":["social"]}]}\n```',
        finishReason: 'stop',
      };
    });
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      completeChat,
      streamChat() {
        throw new Error('Hidden choice generation should not use streamChat.');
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
      expect(completeChat).toHaveBeenCalledTimes(1);
      expect(updatedAssistant?.content).not.toContain('```json');
    } finally {
      await fixture.cleanup();
    }
  });

  it('fits choice-generation provider context to the selected model input budget', async () => {
    const capturedMessages: ProviderChatMessage[][] = [];
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        capturedMessages.push([...input.messages]);
        yield {
          type: 'delta',
          delta:
            '{"choices":[{"label":"Проверить дверь","actionText":"Я проверяю дверь.","tags":["careful"],"risk":null,"tone":"quiet","mechanicHooks":{},"rationale":"Продолжает сцену."}]}',
        };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture({ get: () => fakeAdapter });

    try {
      const contextWindow = 512;
      const project = await createMockStoryProject(fixture.backend);
      await fixture.backend.repositories.providers.updateModel({
        id: project.project.chatModelId,
        contextWindow,
      });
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
        content: `Начало ответа. ${'длинная проза '.repeat(300)} LONG_NARRATOR_TAIL`,
      });

      await fixture.backend.services.storyRuntime.generateChoices({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        assistantMessageId: assistant.id,
      });

      const choiceMessages = capturedMessages.find((messages) =>
        messages.some((message) => message.content.startsWith('Сгенерируй')),
      );
      const inputBudget = createChatContextBudget({ contextWindow }).inputBudget;
      const estimatedInputTokens = choiceMessages?.reduce(
        (sum, message) => sum + estimateMessageTokens(message),
        0,
      );
      const choiceText = JSON.stringify(choiceMessages);

      expect(choiceMessages).toBeDefined();
      expect(estimatedInputTokens).toBeLessThanOrEqual(inputBudget);
      expect(choiceText).toContain('Сгенерируй');
      expect(choiceText).not.toContain('LONG_NARRATOR_TAIL');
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
      expect(systemText).toContain('не печатай choices/mechanics/debug metadata');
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
        } else if (text.includes('mechanics extraction pass')) {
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
          !text.includes('mechanics extraction pass') &&
          !text.includes('Сгенерируй варианты следующего действия')
        );
      });
      const choiceRequest = capturedMessages.find((messages) =>
        JSON.stringify(messages).includes('Сгенерируй варианты следующего действия'),
      );
      const mechanicsRequest = capturedMessages.find((messages) =>
        JSON.stringify(messages).includes('mechanics extraction pass'),
      );

      for (const request of [narratorRequest, choiceRequest, mechanicsRequest]) {
        const text = JSON.stringify(request);

        expect(text).toContain(`Анна (${anna.ref_slug})`);
        expect(text).toContain(`Борис (${boris.ref_slug})`);
        if (request !== mechanicsRequest) {
          expect(text).toContain(`playerRole.refSlug: ${anna.ref_slug}`);
        }
        expect(text).not.toContain('unresolved-story-entity');
        expect(text).not.toContain(anna.id);
        expect(text).not.toContain(boris.id);
      }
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

        if (text.includes('mechanics extraction pass')) {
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

        if (text.includes('mechanics extraction pass')) {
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

        if (text.includes('mechanics extraction pass')) {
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
          !text.includes('mechanics extraction pass') &&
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

        if (text.includes('mechanics extraction pass')) {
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

        return text.includes('Story project setup') && !text.includes('mechanics extraction pass');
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
              delta: JSON.stringify({
                intent: 'Offer tea without explaining why.',
                line: 'Хочешь чаю? PRIVATE_ANNA_SECRET',
                action: 'подвигает чашку ближе PRIVATE_ANNA_SECRET',
                feeling: 'осторожная забота PRIVATE_ANNA_SECRET',
                noticed: 'PRIVATE_ANNA_SECRET на столе',
                imageIntent: {
                  audience: 'игрок PRIVATE_ANNA_SECRET',
                  about: 'self',
                  desiredShift: 'казаться спокойной PRIVATE_ANNA_SECRET',
                  method: 'чай без объяснений PRIVATE_ANNA_SECRET',
                  privateReasoning: 'PRIVATE_ANNA_SECRET should stay hidden',
                },
                publicConstraints: ['не раскрывать письмо', 'PRIVATE_ANNA_SECRET'],
                privateReasoning: 'PRIVATE_ANNA_SECRET should stay hidden',
              }),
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
        label: 'Анна',
        summary: 'Соседка с теплой чашкой.',
      });
      const boris = await storyRepos.entities.create({
        projectId: project.project.id,
        kindId: 'character',
        label: 'Борис',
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
            participants: [anna.id, boris.id],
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
      expect(agentCalls[0]).toContain(`Анна (${anna.ref_slug})`);
      expect(agentCalls[0]).toContain(`Борис (${boris.ref_slug})`);
      expect(agentCalls[0]).not.toContain(anna.id);
      expect(agentCalls[0]).not.toContain(boris.id);
      expect(agentCalls[1]).toContain('PRIVATE_BORIS_SECRET');
      expect(agentCalls[1]).not.toContain('PRIVATE_ANNA_SECRET');
      expect(agentCalls[1]).toContain(`Анна (${anna.ref_slug})`);
      expect(agentCalls[1]).toContain(`Борис (${boris.ref_slug})`);
      expect(agentCalls[1]).not.toContain(anna.id);
      expect(agentCalls[1]).not.toContain(boris.id);
      expect(narratorCall).toContain('Offer tea without explaining why.');
      expect(narratorCall).toContain('Watch the player from the doorway.');
      expect(narratorCall).toContain(`Анна (${anna.ref_slug})`);
      expect(narratorCall).toContain(`Борис (${boris.ref_slug})`);
      expect(narratorCall).not.toContain(anna.id);
      expect(narratorCall).not.toContain(boris.id);
      expect(narratorCall).not.toContain('PRIVATE_ANNA_SECRET');
      expect(narratorCall).not.toContain('PRIVATE_BORIS_SECRET');
      expect(storedRuns).toHaveLength(2);
      expect(storedRuns).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            status: 'ok',
            sanitized_intent_json: expect.objectContaining({
              publicIntent: 'Offer tea without explaining why.',
              intent: 'Offer tea without explaining why.',
              speech: 'Хочешь чаю? [redacted]',
              line: 'Хочешь чаю? [redacted]',
              action: 'подвигает чашку ближе [redacted]',
              visibleEmotion: 'осторожная забота [redacted]',
              feeling: 'осторожная забота [redacted]',
              noticed: '[redacted] на столе',
              imageIntent: {
                audience: 'игрок [redacted]',
                targetEntityId: null,
                about: 'self',
                aboutEntityId: null,
                desiredShift: 'казаться спокойной [redacted]',
                method: 'чай без объяснений [redacted]',
              },
            }),
          }),
          expect.objectContaining({
            status: 'ok',
            sanitized_intent_json: expect.objectContaining({
              publicIntent: 'Watch the player from the doorway.',
              intent: 'Watch the player from the doorway.',
              line: null,
              visibleEmotion: 'настороженность',
              feeling: 'настороженность',
            }),
          }),
        ]),
      );
      expect(result.assistantMessage.metadata).toMatchObject({
        story: {
          characterAgents: {
            runs: expect.arrayContaining([
              expect.objectContaining({ entityId: anna.id, refSlug: anna.ref_slug }),
              expect.objectContaining({ entityId: boris.id, refSlug: boris.ref_slug }),
            ]),
          },
        },
      });
      expect(serializedMetadata).toContain('characterAgents');
      expect(serializedMetadata).toContain('Offer tea without explaining why.');
      expect(serializedMetadata).not.toContain('PRIVATE_ANNA_SECRET');
      expect(serializedMetadata).not.toContain('PRIVATE_BORIS_SECRET');
      expect(serializedMetadata).not.toContain('privateNotes');
      expect(serializedMetadata).not.toContain('privateReasoning');
      expect(serializedMetadata).not.toContain('story character agent intent request');
    } finally {
      await fixture.cleanup();
    }
  });

  it('runs agentic actor scenes through planner agents composer and final writer', async () => {
    const capturedCalls: string[] = [];
    const capturedMessages: ProviderChatMessage[][] = [];
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        capturedMessages.push([...input.messages]);
        const text = JSON.stringify(input.messages);

        if (text.includes('story agentic planner request')) {
          capturedCalls.push('planner');
          yield {
            type: 'delta',
            delta: JSON.stringify({
              beat: 'Макс проверяет, насколько героиня спокойна.',
              focusActors: ['CH_MAX_1'],
              constraints: ['не выводить OOC как реплику'],
              tone: 'quiet tension',
              orderHints: ['player before max'],
            }),
          };
        } else if (text.includes('story character agent intent request')) {
          capturedCalls.push('agent');
          yield {
            type: 'delta',
            delta: JSON.stringify({
              intent: 'сделать вид, что он не ждал вопроса',
              line: 'Ты поздно.',
              feeling: 'нервничает',
              noticed: 'героиня улыбается слишком спокойно',
              imageIntent: {
                audience: 'hero',
                about: 'self',
                desiredShift: 'казаться равнодушным',
                method: 'короткая реплика',
              },
            }),
          };
        } else if (text.includes('story agentic composer request')) {
          capturedCalls.push('composer');
          yield {
            type: 'delta',
            delta: JSON.stringify({
              eventSummary: 'Героиня улыбается, Макс отвечает коротко и скрывает нервозность.',
              orderedEvents: ['player smiles', 'max answers'],
              characterBeats: [
                {
                  actor: 'Макс',
                  outcome: 'скрывает нервозность',
                  line: 'Ты поздно.',
                  visibleEmotion: 'сдержанность',
                },
              ],
              writerInstructions: ['держать OOC как режиссерскую поправку'],
              unresolvedConflicts: [],
            }),
          };
        } else if (text.includes('story player self-report proposal extraction request')) {
          capturedCalls.push('player-self-report');
          yield { type: 'delta', delta: '{"proposals":[]}' };
        } else if (text.includes('subjective state proposals only')) {
          capturedCalls.push('subjective');
          yield { type: 'delta', delta: '{"proposals":[]}' };
        } else if (text.includes('mechanics extraction pass')) {
          capturedCalls.push('mechanics');
          yield {
            type: 'delta',
            delta:
              '{"version":1,"stats":[],"flags":[],"debug":{"mechanicsUsed":["none"],"rationale":"No mechanics change."}}',
          };
        } else {
          capturedCalls.push('writer');
          yield {
            type: 'delta',
            delta: 'Ты улыбаешься Максу, и он отвечает коротко, будто это ничего не значит.',
          };
        }

        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture({ get: () => fakeAdapter });

    try {
      const project = await createMockStoryProject(fixture.backend);
      const storyRepos = createStoryRepositories(fixture.backend.db);
      const max = await storyRepos.entities.create({
        projectId: project.project.id,
        kindId: 'character',
        label: 'Макс',
        summary: 'Сдержанный сосед.',
      });
      await fixture.backend.services.storyCharacterAgents.updateCharacterAgent({
        projectId: project.project.id,
        entityId: max.id,
        config: {
          enabled: true,
          displayName: 'Макс',
          publicPersona: 'Сдержанный и резкий.',
          privateNotes: 'PRIVATE_MAX_SECRET ждал героиню.',
          goals: ['скрыть ожидание'],
          boundaries: ['не признаться прямо'],
        },
      });
      const sceneSetup = readySceneSettings().sceneSetup!;

      await setStorySettings(
        fixture.backend,
        project.defaultSession.id,
        readySceneSettings({
          sceneSetup: {
            ...sceneSetup,
            participants: [currentDefaultParticipantId, max.id],
            actors: [
              {
                entityId: currentDefaultParticipantId,
                controller: 'player',
                roleLabel: 'Героиня',
                instructions: 'Игрок действует через героиню.',
              },
              {
                entityId: max.id,
                controller: 'ai-personal',
                roleLabel: 'Макс',
                instructions: '',
              },
            ],
            npcAgents: [],
          },
        }),
      );

      const result = await fixture.backend.services.storyRuntime.sendTurn(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content:
            'Я улыбаюсь Максу.\n(Я: Я не показываю Максу, что начинаю ему доверять.)\n(OOC: Сделай сцену напряженнее, но без ссоры.)',
        },
        vi.fn(),
      );
      const writerCall = capturedMessages.find((messages) =>
        JSON.stringify(messages).includes('Agentic scene event frame'),
      );
      const plannerCall = capturedMessages.find((messages) =>
        JSON.stringify(messages).includes('story agentic planner request'),
      );
      const composerCall = capturedMessages.find((messages) =>
        JSON.stringify(messages).includes('story agentic composer request'),
      );

      expect(capturedCalls).toEqual([
        'planner',
        'agent',
        'composer',
        'writer',
        'player-self-report',
        'subjective',
        'mechanics',
      ]);
      expect(JSON.stringify(plannerCall)).toContain('Сделай сцену напряженнее');
      expect(JSON.stringify(plannerCall)).toContain('не показываю Максу');
      expect(JSON.stringify(composerCall)).toContain('Сделай сцену напряженнее');
      expect(JSON.stringify(composerCall)).toContain('не показываю Максу');
      expect(JSON.stringify(writerCall)).toContain('playerAction: Я улыбаюсь Максу.');
      expect(JSON.stringify(writerCall)).toContain(
        'playerSelfReport: Я не показываю Максу, что начинаю ему доверять.',
      );
      expect(JSON.stringify(writerCall)).toContain('oocDirective: Сделай сцену напряженнее');
      expect(JSON.stringify(writerCall)).not.toContain('playerAction: Я улыбаюсь Максу.\\n(OOC:');
      expect(JSON.stringify(writerCall)).not.toContain('playerAction: Я улыбаюсь Максу.\\n(Я:');
      expect(result.userMessage.metadata).toMatchObject({
        story: {
          inputSplit: {
            playerAction: 'Я улыбаюсь Максу.',
            playerSelfReport: 'Я не показываю Максу, что начинаю ему доверять.',
            oocDirective: 'Сделай сцену напряженнее, но без ссоры.',
          },
        },
      });
      expect(result.assistantMessage.metadata).toMatchObject({
        story: {
          agentic: {
            inputSplit: {
              playerAction: 'Я улыбаюсь Максу.',
              playerSelfReport: 'Я не показываю Максу, что начинаю ему доверять.',
              oocDirective: 'Сделай сцену напряженнее, но без ссоры.',
            },
            planner: {
              beat: 'Макс проверяет, насколько героиня спокойна.',
            },
            composer: {
              eventSummary: 'Героиня улыбается, Макс отвечает коротко и скрывает нервозность.',
            },
            writer: {
              status: 'complete',
              contentLength: expect.any(Number),
            },
          },
        },
      });
      expect(JSON.stringify(result.assistantMessage.metadata)).toContain('казаться равнодушным');
      expect(JSON.stringify(result.assistantMessage.metadata)).not.toContain('PRIVATE_MAX_SECRET');
    } finally {
      await fixture.cleanup();
    }
  });

  it('persists pending subjective proposals after an agentic narrator turn', async () => {
    const callOrder: string[] = [];
    const completeChat = vi.fn(async (input) => {
      const text = JSON.stringify(input.messages);

      if (text.includes('story agentic planner request')) {
        callOrder.push('planner');
        return {
          content: JSON.stringify({
            beat: 'Max tests whether the hero is calm.',
            focusActors: ['CH_MAX_1'],
            constraints: ['Keep OOC out of visible dialogue.'],
            tone: 'quiet tension',
            orderHints: ['hero then max'],
          }),
          finishReason: 'stop',
        };
      }

      if (text.includes('story character agent intent request')) {
        callOrder.push('agent');
        return {
          content: JSON.stringify({
            intent: 'hide his nerves',
            line: 'You are late.',
            feeling: 'nervous but controlled',
            noticed: 'the hero smiles too calmly',
            imageIntent: {
              audience: 'Nora',
              targetEntityId: createdObserverId,
              about: 'self',
              aboutEntityId: null,
              desiredShift: 'appear indifferent to Nora',
              method: 'short answer',
            },
            psycheSignals: [
              {
                targetEntityId: currentDefaultParticipantId,
                kind: 'sentiment',
                stateKey: 'toward-hero',
                summary: 'Max is less hostile toward the hero but hides it.',
                evidence: ['The hero smiled calmly instead of escalating.'],
                confidence: 0.82,
                polarity: 0.4,
                band: 1,
                rationale: 'Self-report from Max.',
              },
              {
                targetEntityId: currentDefaultParticipantId,
                kind: 'currentThought',
                stateKey: 'mask-loop',
                summary: 'Max thinks the hero may notice his nerves.',
                evidence: ['The hero smiles too calmly.'],
                confidence: 0.69,
                polarity: -0.1,
                band: null,
                rationale: 'Max self-reports a private current thought.',
              },
            ],
          }),
          finishReason: 'stop',
        };
      }

      if (text.includes('story agentic composer request')) {
        callOrder.push('composer');
        return {
          content: JSON.stringify({
            eventSummary: 'The hero smiles, and Max hides his nerves behind a short answer.',
            orderedEvents: ['hero smiles', 'max answers shortly'],
            characterBeats: [
              {
                actor: 'Max',
                outcome: 'hides his nerves',
                line: 'You are late.',
                visibleEmotion: 'controlled calm',
              },
            ],
            writerInstructions: ['Render only observable behavior.'],
            unresolvedConflicts: [],
          }),
          finishReason: 'stop',
        };
      }

      if (text.includes('story player self-report proposal extraction request')) {
        callOrder.push('player-self-report');
        expect(text).toContain(currentDefaultParticipantId);
        expect(text).toContain('I do not show Max that I trust him more.');

        return {
          content: JSON.stringify({
            proposals: [
              {
                holderEntityId: currentDefaultParticipantId,
                targetEntityId: createdMaxId,
                kind: 'sentiment',
                stateKey: 'toward-max',
                proposedValue: {
                  summary: 'The hero trusts Max more but keeps it hidden.',
                  evidence: ['The player self-report says trust is growing but not shown.'],
                  confidence: 0.78,
                  polarity: 0.45,
                  band: 1,
                  details: {},
                },
                rationale: 'Direct player-character self-report.',
              },
              {
                holderEntityId: currentDefaultParticipantId,
                targetEntityId: createdMaxId,
                kind: 'currentThought',
                stateKey: 'private-mask',
                proposedValue: {
                  summary: 'The hero thinks she must keep her growing trust hidden.',
                  evidence: ['The player self-report says the trust is not shown.'],
                  confidence: 0.76,
                  polarity: 0.2,
                  band: null,
                  details: {},
                },
                rationale: 'Direct player-character current thought.',
              },
            ],
          }),
          finishReason: 'stop',
        };
      }

      if (text.includes('subjective state proposals only')) {
        callOrder.push('subjective');
        expect(text).toContain('nervous but controlled');
        expect(text).toContain('imageIntent');
        expect(text).toContain('psycheSignals');
        expect(text).toContain('Self-report from Max.');
        expect(text).toContain('playerSelfReport');
        expect(text).toContain('I do not show Max that I trust him more.');
        expect(text).toContain('Visible writer prose.');
        expect(text).not.toContain('PRIVATE_MAX_SECRET');

        return {
          content: JSON.stringify({
            proposals: [
              {
                holderEntityId: currentDefaultParticipantId,
                targetEntityId: createdMaxId,
                kind: 'sentiment',
                stateKey: 'toward-max',
                proposedValue: {
                  summary: 'Extractor duplicate of the player self-report should be ignored.',
                  evidence: ['The player self-report already covers this exact key.'],
                  confidence: 0.7,
                  polarity: 0.3,
                  band: 1,
                  details: { source: 'agentic-extractor-test' },
                },
                rationale: 'Duplicate of manual self-report.',
              },
              {
                holderEntityId: createdMaxId,
                targetEntityId: currentDefaultParticipantId,
                kind: 'sentiment',
                stateKey: 'toward-hero',
                proposedValue: {
                  summary: 'Max is wary of the hero after her calm smile.',
                  evidence: ['Max answers shortly while hiding his nerves.'],
                  confidence: 0.82,
                  polarity: -0.25,
                  band: -1,
                  details: { source: 'agentic-extractor-test' },
                },
                rationale:
                  'The agent feeling, image intent, composer frame, and final prose agree.',
              },
              {
                holderEntityId: createdMaxId,
                targetEntityId: createdObserverId,
                kind: 'desiredImage',
                stateKey: 'default',
                proposedValue: {
                  summary: 'Extractor duplicate of image intent should be ignored.',
                  evidence: ['The image intent already covers this exact key.'],
                  confidence: 0.7,
                  polarity: 0,
                  band: null,
                  details: { source: 'agentic-extractor-test' },
                },
                rationale: 'Duplicate of deterministic image intent.',
              },
              {
                holderEntityId: createdObserverId,
                targetEntityId: createdMaxId,
                kind: 'phantom',
                stateKey: `image:${createdMaxId}`,
                proposedValue: {
                  summary: 'Extractor duplicate of image poise should be ignored.',
                  evidence: ['The visible image attempt already covers this exact key.'],
                  confidence: 0.7,
                  polarity: 0,
                  band: null,
                  details: { source: 'agentic-extractor-test' },
                },
                rationale: 'Duplicate of deterministic image poise.',
              },
              {
                holderEntityId: createdObserverId,
                targetEntityId: createdMaxId,
                kind: 'belief',
                stateKey: 'low-confidence-max',
                proposedValue: {
                  summary: 'The observer briefly suspects Max is deflecting from the real issue.',
                  evidence: ['Visible writer prose shows Max answering shortly.'],
                  confidence: 0.45,
                  polarity: -0.1,
                  band: null,
                  details: { source: 'agentic-extractor-test' },
                },
                rationale: 'Low-confidence extractor-only draft.',
              },
              {
                holderEntityId: createdObserverId,
                targetEntityId: createdMaxId,
                kind: 'currentThought',
                stateKey: 'observer-focus',
                proposedValue: {
                  summary: 'The observer wonders why Max sounds so clipped.',
                  evidence: ['Visible writer prose shows Max answering shortly.'],
                  confidence: 0.66,
                  polarity: 0.1,
                  band: null,
                  details: {
                    source: 'agentic-extractor-test',
                    currentThoughtLifecycle: 'refocused',
                    lifecycleReason: 'SECRET_LIFECYCLE_REASON',
                  },
                },
                rationale: 'The extractor infers a separate current thought from the final prose.',
              },
            ],
          }),
          finishReason: 'stop',
        };
      }

      if (text.includes('mechanics extraction pass')) {
        callOrder.push('mechanics');
        return {
          content:
            '{"version":1,"stats":[],"flags":[],"debug":{"mechanicsUsed":["none"],"rationale":"No mechanics change."}}',
          finishReason: 'stop',
        };
      }

      throw new Error(`Unexpected hidden story completeChat request: ${text}`);
    });
    const streamChat = vi.fn(async function* () {
      callOrder.push('writer');
      yield { type: 'delta', delta: 'Visible writer prose.' };
      yield { type: 'completed', finishReason: 'stop' };
    });
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      completeChat,
      streamChat,
    };
    const fixture = await createBackendFixture({ get: () => fakeAdapter });
    let createdMaxId = '';
    let createdObserverId = '';

    try {
      const project = await createMockStoryProject(fixture.backend);
      const storyRepos = createStoryRepositories(fixture.backend.db);
      const max = await storyRepos.entities.create({
        projectId: project.project.id,
        kindId: 'character',
        label: 'Max',
        summary: 'A guarded neighbor.',
      });
      const observer = await storyRepos.entities.create({
        projectId: project.project.id,
        kindId: 'character',
        label: 'Nora',
        summary: 'A quiet neighbor watching from the stairs.',
      });
      createdMaxId = max.id;
      createdObserverId = observer.id;
      const priorDesiredImageState = await fixture.backend.repositories.storySubjective.upsertState(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          holderEntityId: max.id,
          targetEntityId: observer.id,
          kind: 'desiredImage',
          stateKey: 'default',
          value: subjectiveValue({
            summary: 'Max wants to appear indifferent to Nora.',
            evidence: ['A prior reviewed image intent.'],
            confidence: 0.71,
            polarity: 0,
            band: null,
            details: { source: 'test-prior-desired-image' },
          }),
          source: 'agent',
        },
      );

      await fixture.backend.services.storyCharacterAgents.updateCharacterAgent({
        projectId: project.project.id,
        entityId: max.id,
        config: {
          enabled: true,
          displayName: 'Max',
          publicPersona: 'Guarded and sharp.',
          privateNotes: 'PRIVATE_MAX_SECRET waited for the hero.',
          goals: ['hide that he waited'],
          boundaries: ['do not confess directly'],
        },
      });
      const sceneSetup = readySceneSettings().sceneSetup!;
      await setStorySettings(
        fixture.backend,
        project.defaultSession.id,
        readySceneSettings({
          sceneSetup: {
            ...sceneSetup,
            participants: [currentDefaultParticipantId, max.id, observer.id],
            actors: [
              {
                entityId: currentDefaultParticipantId,
                controller: 'player',
                roleLabel: 'Hero',
                instructions: 'Player controls Hero.',
              },
              {
                entityId: max.id,
                controller: 'ai-personal',
                roleLabel: 'Max',
                instructions: '',
              },
            ],
            npcAgents: [],
          },
        }),
      );

      const result = await fixture.backend.services.storyRuntime.sendTurn(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content:
            'I smile at Max. (Я: I do not show Max that I trust him more.) (OOC: Keep it tense.)',
        },
        vi.fn(),
      );
      const pending = await fixture.backend.repositories.storySubjective.listPendingProposals({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
      });
      const states = await fixture.backend.repositories.storySubjective.listStatesForHolders({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        holderEntityIds: [max.id],
      });

      expect(callOrder).toEqual([
        'planner',
        'agent',
        'composer',
        'writer',
        'player-self-report',
        'subjective',
        'mechanics',
      ]);
      expect(streamChat).toHaveBeenCalledTimes(1);
      expect(completeChat).toHaveBeenCalledTimes(6);
      const manualProposal = pending.find(
        (proposal) => proposal.source === 'manual' && proposal.kind === 'sentiment',
      );
      const manualThoughtProposal = pending.find(
        (proposal) =>
          proposal.source === 'manual' &&
          proposal.kind === 'currentThought' &&
          proposal.holder_entity_id === currentDefaultParticipantId,
      );
      const signalProposal = pending.find(
        (proposal) => proposal.source === 'agent' && proposal.kind === 'sentiment',
      );
      const signalThoughtProposal = pending.find(
        (proposal) =>
          proposal.source === 'agent' &&
          proposal.kind === 'currentThought' &&
          proposal.holder_entity_id === max.id,
      );
      const imageIntentProposal = pending.find(
        (proposal) => proposal.source === 'agent' && proposal.kind === 'desiredImage',
      );
      const imagePoiseProposal = pending.find(
        (proposal) => proposal.source === 'system' && proposal.kind === 'phantom',
      );
      const extractorProposal = pending.find(
        (proposal) => proposal.source === 'extractor' && proposal.kind === 'currentThought',
      );

      expect(pending).toHaveLength(7);
      expect(manualProposal).toMatchObject({
        project_id: project.project.id,
        session_id: project.defaultSession.id,
        holder_entity_id: currentDefaultParticipantId,
        target_entity_id: max.id,
        kind: 'sentiment',
        state_key: 'toward-max',
        source: 'manual',
        status: 'pending',
        turn_run_id: result.runId,
        user_message_id: result.userMessage.id,
        assistant_message_id: result.assistantMessage.id,
        proposed_value_json: expect.objectContaining({
          summary: 'The hero trusts Max more but keeps it hidden.',
          confidence: 0.78,
          details: { source: 'playerSelfReport' },
        }),
        rationale: 'Direct player-character self-report.',
      });
      expect(manualThoughtProposal).toMatchObject({
        project_id: project.project.id,
        session_id: project.defaultSession.id,
        holder_entity_id: currentDefaultParticipantId,
        target_entity_id: null,
        kind: 'currentThought',
        state_key: 'default',
        source: 'manual',
        status: 'pending',
        turn_run_id: result.runId,
        user_message_id: result.userMessage.id,
        assistant_message_id: result.assistantMessage.id,
        proposed_value_json: expect.objectContaining({
          summary: 'The hero thinks she must keep her growing trust hidden.',
          confidence: 0.76,
          details: { source: 'playerSelfReport' },
        }),
        rationale: 'Direct player-character current thought.',
      });
      expect(signalProposal).toMatchObject({
        project_id: project.project.id,
        session_id: project.defaultSession.id,
        holder_entity_id: max.id,
        target_entity_id: currentDefaultParticipantId,
        kind: 'sentiment',
        state_key: 'toward-hero',
        source: 'agent',
        status: 'pending',
        turn_run_id: result.runId,
        user_message_id: result.userMessage.id,
        assistant_message_id: result.assistantMessage.id,
        proposed_value_json: expect.objectContaining({
          summary: 'Max is less hostile toward the hero but hides it.',
          confidence: 0.82,
          details: { source: 'psycheSignal' },
        }),
        rationale: 'Self-report from Max.',
      });
      expect(signalThoughtProposal).toMatchObject({
        project_id: project.project.id,
        session_id: project.defaultSession.id,
        holder_entity_id: max.id,
        target_entity_id: null,
        kind: 'currentThought',
        state_key: 'default',
        source: 'agent',
        status: 'pending',
        turn_run_id: result.runId,
        user_message_id: result.userMessage.id,
        assistant_message_id: result.assistantMessage.id,
        proposed_value_json: expect.objectContaining({
          summary: 'Max thinks the hero may notice his nerves.',
          confidence: 0.69,
          details: { source: 'psycheSignal' },
        }),
        rationale: 'Max self-reports a private current thought.',
      });
      expect(imageIntentProposal).toMatchObject({
        project_id: project.project.id,
        session_id: project.defaultSession.id,
        holder_entity_id: max.id,
        target_entity_id: observer.id,
        kind: 'desiredImage',
        state_key: 'default',
        source: 'agent',
        status: 'pending',
        turn_run_id: result.runId,
        user_message_id: result.userMessage.id,
        assistant_message_id: result.assistantMessage.id,
        proposed_value_json: expect.objectContaining({
          summary: 'appear indifferent to Nora',
          evidence: ['short answer'],
          confidence: 0.65,
          polarity: 0,
          band: null,
          details: {
            source: 'imageIntent',
            audience: 'Nora',
            about: 'self',
            method: 'short answer',
            aboutEntityId: null,
          },
        }),
        rationale: 'NPC image intent addressed a present scene entity.',
      });
      expect(imagePoiseProposal).toMatchObject({
        project_id: project.project.id,
        session_id: project.defaultSession.id,
        holder_entity_id: observer.id,
        target_entity_id: max.id,
        kind: 'phantom',
        state_key: `image:${max.id}`,
        source: 'system',
        status: 'pending',
        turn_run_id: result.runId,
        user_message_id: result.userMessage.id,
        assistant_message_id: result.assistantMessage.id,
        proposed_value_json: expect.objectContaining({
          summary: 'Nora may read Max as appear indifferent to Nora',
          evidence: ['short answer'],
          confidence: 0.64,
          polarity: 0,
          band: null,
          details: {
            source: 'imagePoise',
            attemptHolderEntityId: max.id,
            method: 'short answer',
            desiredShift: 'appear indifferent to Nora',
            evidenceSignals: {
              method: true,
              publicSurfaceCount: 3,
              priorDesiredImageMatch: true,
              existingAudiencePhantom: 'none',
            },
          },
        }),
        rationale: 'Visible image management may shape an audience phantom.',
      });
      expect(extractorProposal).toMatchObject({
        project_id: project.project.id,
        session_id: project.defaultSession.id,
        holder_entity_id: observer.id,
        target_entity_id: null,
        kind: 'currentThought',
        state_key: 'default',
        source: 'extractor',
        status: 'pending',
        turn_run_id: result.runId,
        user_message_id: result.userMessage.id,
        assistant_message_id: result.assistantMessage.id,
        proposed_value_json: expect.objectContaining({
          summary: 'The observer wonders why Max sounds so clipped.',
          confidence: 0.66,
          details: {
            source: 'agentic-extractor-test',
            currentThoughtLifecycle: 'refocused',
            lifecycleReason: 'SECRET_LIFECYCLE_REASON',
          },
        }),
        rationale: 'The extractor infers a separate current thought from the final prose.',
      });
      expect(
        pending.some(
          (proposal) => proposal.source === 'extractor' && proposal.state_key === 'toward-hero',
        ),
      ).toBe(false);
      expect(
        pending.some(
          (proposal) => proposal.source === 'extractor' && proposal.state_key === 'toward-max',
        ),
      ).toBe(false);
      expect(
        pending.some(
          (proposal) =>
            proposal.source === 'extractor' &&
            proposal.kind === 'belief' &&
            proposal.state_key === 'low-confidence-max',
        ),
      ).toBe(false);
      expect(
        pending.some(
          (proposal) =>
            proposal.source === 'extractor' &&
            proposal.kind === 'desiredImage' &&
            proposal.state_key === 'default',
        ),
      ).toBe(false);
      expect(
        pending.some(
          (proposal) =>
            proposal.source === 'extractor' &&
            proposal.kind === 'phantom' &&
            proposal.state_key === `image:${max.id}`,
        ),
      ).toBe(false);
      expect(states).toEqual([priorDesiredImageState]);
      expect(readStorySubjectiveProposalsMetadata(result.assistantMessage)).toMatchObject({
        status: 'ok',
        quality: {
          input: 8,
          kept: 7,
          suppressed: { confidence: 1, weak: 0, cap: 0 },
          bySource: { manual: 2, agent: 3, extractor: 2, system: 1 },
          byKind: { sentiment: 2, currentThought: 3, desiredImage: 1, phantom: 1, belief: 1 },
        },
        items: [
          {
            id: manualProposal?.id,
            holderEntityId: currentDefaultParticipantId,
            targetEntityId: max.id,
            kind: 'sentiment',
            stateKey: 'toward-max',
            summary: 'The hero trusts Max more but keeps it hidden.',
            confidence: 0.78,
            source: 'manual',
            rationale: 'Direct player-character self-report.',
            status: 'pending',
          },
          {
            id: manualThoughtProposal?.id,
            holderEntityId: currentDefaultParticipantId,
            targetEntityId: null,
            kind: 'currentThought',
            stateKey: 'default',
            summary: 'The hero thinks she must keep her growing trust hidden.',
            confidence: 0.76,
            source: 'manual',
            rationale: 'Direct player-character current thought.',
            status: 'pending',
          },
          {
            id: signalProposal?.id,
            holderEntityId: max.id,
            targetEntityId: currentDefaultParticipantId,
            kind: 'sentiment',
            stateKey: 'toward-hero',
            summary: 'Max is less hostile toward the hero but hides it.',
            confidence: 0.82,
            source: 'agent',
            rationale: 'Self-report from Max.',
            status: 'pending',
          },
          {
            id: signalThoughtProposal?.id,
            holderEntityId: max.id,
            targetEntityId: null,
            kind: 'currentThought',
            stateKey: 'default',
            summary: 'Max thinks the hero may notice his nerves.',
            confidence: 0.69,
            source: 'agent',
            rationale: 'Max self-reports a private current thought.',
            status: 'pending',
          },
          {
            id: imageIntentProposal?.id,
            holderEntityId: max.id,
            targetEntityId: observer.id,
            kind: 'desiredImage',
            stateKey: 'default',
            summary: 'appear indifferent to Nora',
            confidence: 0.65,
            source: 'agent',
            rationale: 'NPC image intent addressed a present scene entity.',
            status: 'pending',
          },
          {
            id: imagePoiseProposal?.id,
            holderEntityId: observer.id,
            targetEntityId: max.id,
            kind: 'phantom',
            stateKey: `image:${max.id}`,
            summary: 'Nora may read Max as appear indifferent to Nora',
            confidence: 0.64,
            source: 'system',
            rationale: 'Visible image management may shape an audience phantom.',
            status: 'pending',
          },
          {
            id: extractorProposal?.id,
            holderEntityId: observer.id,
            targetEntityId: null,
            kind: 'currentThought',
            stateKey: 'default',
            summary: 'The observer wonders why Max sounds so clipped.',
            confidence: 0.66,
            source: 'extractor',
            currentThoughtLifecycle: 'refocused',
            rationale: 'The extractor infers a separate current thought from the final prose.',
            status: 'pending',
          },
        ],
      });
      expect(JSON.stringify(result.assistantMessage.metadata)).not.toContain(
        'SECRET_LIFECYCLE_REASON',
      );
      expect(JSON.stringify(result.assistantMessage.metadata)).not.toContain('lifecycleReason');
    } finally {
      await fixture.cleanup();
    }
  });

  it('suppresses image poise duplicates from existing non-actor audience phantom rows', async () => {
    let createdObserverId = '';
    const completeChat = vi.fn(async (input) => {
      const text = JSON.stringify(input.messages);

      if (text.includes('story agentic planner request')) {
        return {
          content: JSON.stringify({
            beat: 'Max tries to look unmoved while Nora watches.',
            focusActors: ['CH_MAX_1'],
            constraints: [],
            tone: 'restrained',
            orderHints: ['max'],
          }),
          finishReason: 'stop',
        };
      }

      if (text.includes('story character agent intent request')) {
        return {
          content: JSON.stringify({
            intent: 'look unbothered for Nora',
            line: 'It is fine.',
            feeling: 'controlled calm',
            noticed: 'Nora watches from the stairs',
            imageIntent: {
              audience: 'Nora',
              targetEntityId: createdObserverId,
              about: 'self',
              aboutEntityId: null,
              desiredShift: 'appear indifferent to Nora',
              method: 'short answer',
            },
            psycheSignals: [],
          }),
          finishReason: 'stop',
        };
      }

      if (text.includes('story agentic composer request')) {
        return {
          content: JSON.stringify({
            eventSummary: 'Max answers shortly while Nora watches.',
            orderedEvents: ['max answers shortly'],
            characterBeats: [
              {
                actor: 'Max',
                outcome: 'keeps his image controlled',
                line: 'It is fine.',
                visibleEmotion: 'controlled calm',
              },
            ],
            writerInstructions: ['Keep the action visible.'],
            unresolvedConflicts: [],
          }),
          finishReason: 'stop',
        };
      }

      if (text.includes('subjective state proposals only')) {
        return {
          content: JSON.stringify({ proposals: [] }),
          finishReason: 'stop',
        };
      }

      if (text.includes('mechanics extraction pass')) {
        return {
          content:
            '{"version":1,"stats":[],"flags":[],"debug":{"mechanicsUsed":["none"],"rationale":"No mechanics change."}}',
          finishReason: 'stop',
        };
      }

      throw new Error(`Unexpected hidden story completeChat request: ${text}`);
    });
    const streamChat = vi.fn(async function* () {
      yield { type: 'delta', delta: 'Max says it is fine while Nora watches.' };
      yield { type: 'completed', finishReason: 'stop' };
    });
    const fixture = await createBackendFixture({
      get: () => ({
        kind: 'mock',
        listModels: async () => [],
        completeChat,
        streamChat,
      }),
    });

    try {
      const project = await createMockStoryProject(fixture.backend);
      const storyRepos = createStoryRepositories(fixture.backend.db);
      const max = await storyRepos.entities.create({
        projectId: project.project.id,
        kindId: 'character',
        label: 'Max',
        summary: 'A guarded neighbor.',
      });
      const observer = await storyRepos.entities.create({
        projectId: project.project.id,
        kindId: 'character',
        label: 'Nora',
        summary: 'A quiet neighbor watching from the stairs.',
      });
      createdObserverId = observer.id;

      await fixture.backend.repositories.storySubjective.upsertState({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        holderEntityId: observer.id,
        targetEntityId: max.id,
        kind: 'phantom',
        stateKey: `image:${max.id}`,
        value: subjectiveValue({
          summary: 'SECRET_NON_ACTOR_PHANTOM_ROW: Nora may read Max as appear indifferent to Nora.',
          evidence: ['Earlier reviewed image poise.'],
          confidence: 0.6,
          polarity: 0,
          band: null,
          details: { source: 'existing-audience-phantom' },
        }),
        source: 'system',
      });
      await fixture.backend.services.storyCharacterAgents.updateCharacterAgent({
        projectId: project.project.id,
        entityId: max.id,
        config: {
          enabled: true,
          displayName: 'Max',
          publicPersona: 'Guarded and sharp.',
          privateNotes: '',
          goals: ['look unbothered'],
          boundaries: [],
        },
      });
      await setStorySettings(
        fixture.backend,
        project.defaultSession.id,
        readySceneSettings({
          sceneSetup: {
            ...readySceneSettings().sceneSetup!,
            participants: [currentDefaultParticipantId, max.id, observer.id],
            actors: [
              {
                entityId: currentDefaultParticipantId,
                controller: 'player',
                roleLabel: 'Hero',
                instructions: 'Player controls Hero.',
              },
              {
                entityId: max.id,
                controller: 'ai-personal',
                roleLabel: 'Max',
                instructions: '',
              },
            ],
            npcAgents: [],
          },
        }),
      );

      await fixture.backend.services.storyRuntime.sendTurn(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'I watch Max answer Nora.',
        },
        vi.fn(),
      );
      const pending = await fixture.backend.repositories.storySubjective.listPendingProposals({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
      });

      expect(pending).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            source: 'agent',
            holder_entity_id: max.id,
            target_entity_id: observer.id,
            kind: 'desiredImage',
            state_key: 'default',
          }),
        ]),
      );
      expect(
        pending.some(
          (proposal) =>
            proposal.source === 'system' &&
            proposal.holder_entity_id === observer.id &&
            proposal.target_entity_id === max.id &&
            proposal.kind === 'phantom' &&
            proposal.state_key === `image:${max.id}`,
        ),
      ).toBe(false);
      const subjectivePromptText = JSON.stringify(
        completeChat.mock.calls.find((call) =>
          JSON.stringify(call[0].messages).includes('subjective state proposals only'),
        )?.[0].messages ?? [],
      );

      expect(subjectivePromptText).toContain('Current subjective rows JSON:');
      expect(subjectivePromptText).not.toContain('SECRET_NON_ACTOR_PHANTOM_ROW');
    } finally {
      await fixture.cleanup();
    }
  });

  it('applies a pending subjective proposal into state and assistant metadata', async () => {
    const fixture = await createBackendFixture();

    try {
      const project = await createMockStoryProject(fixture.backend);
      const max = await fixture.backend.repositories.storyCodex.createEntity({
        projectId: project.project.id,
        kindId: 'character',
        label: 'Max',
        summary: 'A guarded neighbor.',
      });
      await setStorySettings(
        fixture.backend,
        project.defaultSession.id,
        readySceneSettings({
          sceneSetup: {
            ...readySceneSettings().sceneSetup!,
            participants: [currentDefaultParticipantId, max.id],
          },
        }),
      );
      const assistantMessage = await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'assistant',
        content: 'Max notices the hero returned the key.',
        metadata: {
          story: {
            scene: { mood: 'watchful' },
          },
          retained: true,
        },
      });
      const { proposals } =
        await fixture.backend.repositories.storySubjective.createProposalsForAssistantMessage({
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          assistantMessageId: assistantMessage.id,
          proposals: [
            {
              holderEntityId: max.id,
              targetEntityId: currentDefaultParticipantId,
              kind: 'belief',
              stateKey: 'hero-keeps-promises',
              proposedValue: subjectiveValue({
                summary: 'Max believes the hero keeps promises.',
                confidence: 0.84,
                details: { cue: 'returned key' },
              }),
              source: 'extractor',
              rationale: 'The narrated action confirms the promise.',
            },
          ],
          buildAssistantMetadata: (createdProposals) => ({
            story: {
              scene: { mood: 'watchful' },
              subjectiveProposals: {
                status: 'ok',
                items: createdProposals.map((proposal) => ({
                  id: proposal.id,
                  holderEntityId: proposal.holder_entity_id,
                  targetEntityId: proposal.target_entity_id,
                  kind: proposal.kind,
                  stateKey: proposal.state_key,
                  summary: 'Max believes the hero keeps promises.',
                  confidence: 0.84,
                  rationale: proposal.rationale,
                  status: proposal.status,
                })),
              },
            },
            retained: true,
          }),
        });
      const [proposal] = proposals;

      const result = await fixture.backend.services.storyRuntime.applySubjectiveProposal({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        proposalId: proposal.id,
      });
      const states = await fixture.backend.repositories.storySubjective.listStatesForHolders({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        holderEntityIds: [max.id],
      });

      expect(result.proposal).toMatchObject({
        id: proposal.id,
        holderEntityId: max.id,
        targetEntityId: currentDefaultParticipantId,
        kind: 'belief',
        stateKey: 'hero-keeps-promises',
        status: 'applied',
        proposedValue: expect.objectContaining({
          summary: 'Max believes the hero keeps promises.',
          confidence: 0.84,
          details: { cue: 'returned key' },
        }),
      });
      expect(result.state).toMatchObject({
        holderEntityId: max.id,
        targetEntityId: currentDefaultParticipantId,
        kind: 'belief',
        stateKey: 'hero-keeps-promises',
        sourceMessageId: assistantMessage.id,
        source: 'extractor',
        value: expect.objectContaining({
          summary: 'Max believes the hero keeps promises.',
          confidence: 0.84,
          details: { cue: 'returned key' },
        }),
      });
      expect(states).toHaveLength(1);
      expect(result.assistantMessage?.id).toBe(assistantMessage.id);
      expect(readStorySubjectiveProposalsMetadata(result.assistantMessage!)).toMatchObject({
        status: 'ok',
        items: [
          {
            id: proposal.id,
            status: 'applied',
            summary: 'Max believes the hero keeps promises.',
          },
        ],
      });
    } finally {
      await fixture.cleanup();
    }
  });

  it('approves and rejects pending subjective proposals without creating state', async () => {
    const fixture = await createBackendFixture();

    try {
      const project = await createMockStoryProject(fixture.backend);
      const max = await fixture.backend.repositories.storyCodex.createEntity({
        projectId: project.project.id,
        kindId: 'character',
        label: 'Max',
        summary: 'A guarded neighbor.',
      });
      await setStorySettings(
        fixture.backend,
        project.defaultSession.id,
        readySceneSettings({
          sceneSetup: {
            ...readySceneSettings().sceneSetup!,
            participants: [currentDefaultParticipantId, max.id],
          },
        }),
      );
      const assistantMessage = await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'assistant',
        content: 'Max weighs two impressions at once.',
      });
      const { proposals } =
        await fixture.backend.repositories.storySubjective.createProposalsForAssistantMessage({
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          assistantMessageId: assistantMessage.id,
          proposals: [
            {
              holderEntityId: max.id,
              targetEntityId: currentDefaultParticipantId,
              kind: 'sentiment',
              stateKey: 'toward-hero',
              proposedValue: subjectiveValue({
                summary: 'Max warms to the hero.',
                confidence: 0.63,
              }),
              rationale: 'Max saw a reassuring gesture.',
            },
            {
              holderEntityId: max.id,
              targetEntityId: null,
              kind: 'currentThought',
              stateKey: 'surface',
              proposedValue: subjectiveValue({
                summary: 'Max thinks the hero is hiding something.',
                confidence: 0.51,
                polarity: -0.2,
                band: -1,
              }),
              rationale: 'This is only a weak read.',
            },
          ],
          buildAssistantMetadata: (createdProposals) => ({
            story: {
              subjectiveProposals: {
                status: 'ok',
                items: createdProposals.map((proposal) => ({
                  id: proposal.id,
                  holderEntityId: proposal.holder_entity_id,
                  targetEntityId: proposal.target_entity_id,
                  kind: proposal.kind,
                  stateKey: proposal.state_key,
                  summary:
                    proposal.state_key === 'toward-hero'
                      ? 'Max warms to the hero.'
                      : 'Max thinks the hero is hiding something.',
                  confidence: proposal.confidence,
                  rationale: proposal.rationale,
                  status: proposal.status,
                })),
              },
            },
          }),
        });
      const [approvedProposal, rejectedProposal] = proposals;

      const approved = await fixture.backend.services.storyRuntime.approveSubjectiveProposal({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        proposalId: approvedProposal.id,
      });
      const rejected = await fixture.backend.services.storyRuntime.rejectSubjectiveProposal({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        proposalId: rejectedProposal.id,
      });
      const states = await fixture.backend.repositories.storySubjective.listStatesForHolders({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        holderEntityIds: [max.id],
      });

      expect(approved.proposal.status).toBe('approved');
      expect(approved.state).toBeNull();
      expect(rejected.proposal.status).toBe('rejected');
      expect(rejected.state).toBeNull();
      expect(states).toEqual([]);
      expect(readStorySubjectiveProposalsMetadata(rejected.assistantMessage!)).toMatchObject({
        status: 'ok',
        items: [
          { id: approvedProposal.id, status: 'approved' },
          { id: rejectedProposal.id, status: 'rejected' },
        ],
      });
      await expect(
        fixture.backend.services.storyRuntime.rejectSubjectiveProposal({
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          proposalId: approvedProposal.id,
        }),
      ).rejects.toThrow();
    } finally {
      await fixture.cleanup();
    }
  });

  it('lists pending subjective proposals for the validated story scene only', async () => {
    const fixture = await createBackendFixture();

    try {
      const project = await createMockStoryProject(fixture.backend);
      const playerId = currentDefaultParticipantId;
      const max = await fixture.backend.repositories.storyCodex.createEntity({
        projectId: project.project.id,
        kindId: 'character',
        label: 'Max',
        summary: 'A guarded neighbor.',
      });
      await setStorySettings(
        fixture.backend,
        project.defaultSession.id,
        readySceneSettings({
          sceneSetup: {
            ...readySceneSettings().sceneSetup!,
            participants: [playerId, max.id],
          },
        }),
      );
      const assistantMessage = await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'assistant',
        content: 'Max keeps watching the player.',
      });
      const { proposals } =
        await fixture.backend.repositories.storySubjective.createProposalsForAssistantMessage({
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          assistantMessageId: assistantMessage.id,
          proposals: [
            {
              holderEntityId: max.id,
              targetEntityId: playerId,
              kind: 'belief',
              stateKey: 'hero-keeps-promises',
              proposedValue: subjectiveValue({
                summary: 'Max believes the hero keeps promises.',
                confidence: 0.84,
                details: { cue: 'returned key' },
              }),
              source: 'extractor',
              rationale: 'The narrated action confirms the promise.',
            },
            {
              holderEntityId: max.id,
              targetEntityId: playerId,
              kind: 'sentiment',
              stateKey: 'toward-hero',
              proposedValue: subjectiveValue({
                summary: 'Max feels warmer toward the hero.',
                confidence: 0.67,
              }),
              source: 'agent',
              rationale: 'A new directed subjective slot from the same scene.',
            },
            {
              holderEntityId: max.id,
              targetEntityId: null,
              kind: 'currentThought',
              stateKey: 'surface',
              proposedValue: subjectiveValue({
                summary: 'Max thinks the hero is hiding something.',
                confidence: 0.51,
              }),
              source: 'agent',
              rationale: 'This weak read was already handled.',
            },
          ],
          buildAssistantMetadata: () => ({
            story: {
              subjectiveProposals: {
                status: 'ok',
                items: [],
              },
            },
          }),
        });
      const [overwriteProposal, createProposal, resolvedProposal] = proposals;
      await fixture.backend.repositories.storySubjective.resolveProposal({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        proposalId: resolvedProposal.id,
        status: 'rejected',
      });
      await fixture.backend.repositories.storySubjective.upsertState({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        holderEntityId: max.id,
        targetEntityId: playerId,
        kind: 'belief',
        stateKey: 'hero-keeps-promises',
        value: subjectiveValue({
          summary: 'Existing private state must not be exposed in the hint.',
          confidence: 0.61,
          details: { privateCurrentDetails: 'CURRENT_STATE_SECRET' },
        }),
        source: 'manual',
      });
      const otherScene = await fixture.backend.services.storyScenes.create({
        projectId: project.project.id,
        title: 'Сцена 2',
      });
      const otherSceneProposal = await fixture.backend.repositories.storySubjective.createProposal({
        projectId: project.project.id,
        sessionId: otherScene.id,
        holderEntityId: max.id,
        targetEntityId: playerId,
        kind: 'sentiment',
        stateKey: 'toward-hero',
        proposedValue: subjectiveValue({ summary: 'Other scene proposal.' }),
        source: 'manual',
        rationale: 'Belongs to another scene.',
      });
      const otherProject = await createMockStoryProject(fixture.backend);
      const otherProjectHolderId = currentDefaultParticipantId;
      const otherProjectProposal =
        await fixture.backend.repositories.storySubjective.createProposal({
          projectId: otherProject.project.id,
          sessionId: otherProject.defaultSession.id,
          holderEntityId: otherProjectHolderId,
          targetEntityId: null,
          kind: 'currentThought',
          stateKey: 'surface',
          proposedValue: subjectiveValue({ summary: 'Other project proposal.' }),
          source: 'extractor',
          rationale: 'Belongs to another project.',
        });

      const result = await fixture.backend.services.storyRuntime.listPendingSubjectiveProposals({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
      });

      expect(result).toHaveLength(2);
      expect(result).toEqual(expect.arrayContaining([
        expect.objectContaining({
          id: overwriteProposal.id,
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          holderEntityId: max.id,
          targetEntityId: playerId,
          kind: 'belief',
          stateKey: 'hero-keeps-promises',
          source: 'extractor',
          rationale: 'The narrated action confirms the promise.',
          status: 'pending',
          resolvedAt: null,
          applyHint: { effect: 'overwrite' },
          proposedValue: expect.objectContaining({
            summary: 'Max believes the hero keeps promises.',
            confidence: 0.84,
            details: { cue: 'returned key' },
          }),
        }),
        expect.objectContaining({
          id: createProposal.id,
          holderEntityId: max.id,
          targetEntityId: playerId,
          kind: 'sentiment',
          stateKey: 'toward-hero',
          source: 'agent',
          status: 'pending',
          applyHint: { effect: 'create' },
          proposedValue: expect.objectContaining({
            summary: 'Max feels warmer toward the hero.',
            confidence: 0.67,
          }),
        }),
      ]));
      expect(JSON.stringify(result)).not.toContain('CURRENT_STATE_SECRET');
      expect(JSON.stringify(result)).not.toContain('Existing private state must not be exposed');
      expect(result.map((proposal) => proposal.id)).not.toContain(resolvedProposal.id);
      expect(result.map((proposal) => proposal.id)).not.toContain(otherSceneProposal.id);
      expect(result.map((proposal) => proposal.id)).not.toContain(otherProjectProposal.id);
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects pending subjective proposal listing for non-story projects', async () => {
    const fixture = await createBackendFixture();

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
        fixture.backend.services.storyRuntime.listPendingSubjectiveProposals({
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
        }),
      ).rejects.toThrow('Проект не является интерактивной историей.');
    } finally {
      await fixture.cleanup();
    }
  });

  it('keeps an agentic narrator turn complete when subjective extraction fails', async () => {
    const completeChat = vi.fn(async (input) => {
      const text = JSON.stringify(input.messages);

      if (text.includes('story agentic planner request')) {
        return {
          content: JSON.stringify({
            beat: 'Mila watches the room.',
            focusActors: ['CH_MILA_1'],
            constraints: [],
            tone: 'quiet',
            orderHints: [],
          }),
          finishReason: 'stop',
        };
      }

      if (text.includes('story character agent intent request')) {
        return {
          content: JSON.stringify({
            intent: 'watch carefully',
            feeling: 'alert',
            noticed: 'the player stops at the door',
            psycheSignals: [
              {
                targetEntityId: null,
                kind: 'currentThought',
                stateKey: 'default',
                summary: 'Mila focuses on why the player stopped at the door.',
                evidence: ['The player stops at the door.'],
                confidence: 0.71,
                polarity: 0,
                band: null,
                rationale: 'NPC self-report before subjective extractor failure.',
              },
            ],
          }),
          finishReason: 'stop',
        };
      }

      if (text.includes('story agentic composer request')) {
        return {
          content: JSON.stringify({
            eventSummary: 'Mila notices the player pause.',
            orderedEvents: ['player pauses', 'mila watches'],
            characterBeats: [],
            writerInstructions: [],
            unresolvedConflicts: [],
          }),
          finishReason: 'stop',
        };
      }

      if (text.includes('subjective state proposals only')) {
        throw new Error('PRIVATE_PROVIDER_STACK should not leak');
      }

      if (text.includes('mechanics extraction pass')) {
        return {
          content:
            '{"version":1,"stats":[],"flags":[],"debug":{"mechanicsUsed":["none"],"rationale":"No mechanics change."}}',
          finishReason: 'stop',
        };
      }

      throw new Error(`Unexpected hidden story completeChat request: ${text}`);
    });
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      completeChat,
      async *streamChat() {
        yield { type: 'delta', delta: 'Visible agentic prose survives.' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture({ get: () => fakeAdapter });

    try {
      const project = await createMockStoryProject(fixture.backend);
      const storyRepos = createStoryRepositories(fixture.backend.db);
      const mila = await storyRepos.entities.create({
        projectId: project.project.id,
        kindId: 'character',
        label: 'Mila',
        summary: 'An observant neighbor.',
      });
      await fixture.backend.services.storyCharacterAgents.updateCharacterAgent({
        projectId: project.project.id,
        entityId: mila.id,
        config: {
          enabled: true,
          displayName: 'Mila',
          publicPersona: 'Observant.',
          privateNotes: 'PRIVATE_MILA_SECRET knows why the door is locked.',
          goals: ['notice the player'],
          boundaries: [],
        },
      });
      const sceneSetup = readySceneSettings().sceneSetup!;
      await setStorySettings(
        fixture.backend,
        project.defaultSession.id,
        readySceneSettings({
          sceneSetup: {
            ...sceneSetup,
            participants: [currentDefaultParticipantId, mila.id],
            actors: [
              {
                entityId: currentDefaultParticipantId,
                controller: 'player',
                roleLabel: 'Hero',
                instructions: 'Player controls Hero.',
              },
              {
                entityId: mila.id,
                controller: 'ai-personal',
                roleLabel: 'Mila',
                instructions: '',
              },
            ],
            npcAgents: [],
          },
        }),
      );

      const result = await fixture.backend.services.storyRuntime.sendTurn(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'I stop at the door.',
        },
        vi.fn(),
      );
      const pending = await fixture.backend.repositories.storySubjective.listPendingProposals({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
      });
      const serializedMetadata = JSON.stringify(result.assistantMessage.metadata);

      expect(result.assistantMessage).toMatchObject({
        status: 'complete',
        content: 'Visible agentic prose survives.',
      });
      expect(pending).toEqual([]);
      expect(readStorySubjectiveProposalsMetadata(result.assistantMessage)).toMatchObject({
        status: 'error',
        items: [],
        error: 'Subjective proposal extraction failed.',
        quality: {
          input: 1,
          kept: 1,
          suppressed: { confidence: 0, weak: 0, cap: 0 },
          bySource: { manual: 0, agent: 1, extractor: 0, system: 0 },
          byKind: { currentThought: 1 },
        },
      });
      expect(serializedMetadata).not.toContain('PRIVATE_PROVIDER_STACK');
      expect(serializedMetadata).not.toContain('PRIVATE_MILA_SECRET');
    } finally {
      await fixture.cleanup();
    }
  });

  it('skips subjective proposal extraction for legacy non-agentic story turns', async () => {
    const completeChat = vi.fn(async (input) => {
      const text = JSON.stringify(input.messages);

      if (text.includes('subjective state proposals only')) {
        throw new Error('Non-agentic turns must not run subjective proposal extraction.');
      }

      if (text.includes('mechanics extraction pass')) {
        return {
          content:
            '{"version":1,"stats":[],"flags":[],"debug":{"mechanicsUsed":["none"],"rationale":"No mechanics change."}}',
          finishReason: 'stop',
        };
      }

      throw new Error(`Unexpected hidden story completeChat request: ${text}`);
    });
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      completeChat,
      async *streamChat() {
        yield { type: 'delta', delta: 'Legacy narrator prose.' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture({ get: () => fakeAdapter });

    try {
      const project = await createMockStoryProject(fixture.backend);
      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());

      const result = await fixture.backend.services.storyRuntime.sendTurn(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'I look at the fountain.',
        },
        vi.fn(),
      );
      const pending = await fixture.backend.repositories.storySubjective.listPendingProposals({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
      });

      expect(pending).toEqual([]);
      expect(completeChat).toHaveBeenCalledTimes(1);
      expect(readStorySubjectiveProposalsMetadata(result.assistantMessage)).toMatchObject({
        status: 'skipped',
        items: [],
        quality: {
          input: 0,
          kept: 0,
          suppressed: { confidence: 0, weak: 0, cap: 0 },
          bySource: { manual: 0, agent: 0, extractor: 0, system: 0 },
          byKind: {},
        },
      });
    } finally {
      await fixture.cleanup();
    }
  });

  it('reruns agentic stages when rollback and regenerate replace narrator branches', async () => {
    const stageOrder: string[] = [];
    const capturedMessages: ProviderChatMessage[][] = [];
    let cycle = 0;
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        capturedMessages.push([...input.messages]);
        const text = JSON.stringify(input.messages);

        if (text.includes('story agentic planner request')) {
          cycle += 1;
          stageOrder.push(`planner:${cycle}`);
          yield {
            type: 'delta',
            delta: JSON.stringify({
              beat: `planner-cycle-${cycle}`,
              focusActors: ['CH_MILA_1'],
              constraints: [`constraint-cycle-${cycle}`],
              tone: `tone-cycle-${cycle}`,
              orderHints: [`order-cycle-${cycle}`],
            }),
          };
        } else if (text.includes('story character agent intent request')) {
          stageOrder.push(`agent:${cycle}`);
          yield {
            type: 'delta',
            delta: JSON.stringify({
              intent: `agent-intent-cycle-${cycle}`,
              line: `agent-line-cycle-${cycle}`,
              feeling: `agent-feeling-cycle-${cycle}`,
              noticed: `agent-noticed-cycle-${cycle}`,
              imageIntent: {
                audience: 'hero',
                about: 'self',
                desiredShift: `agent-shift-cycle-${cycle}`,
                method: `agent-method-cycle-${cycle}`,
              },
            }),
          };
        } else if (text.includes('story agentic composer request')) {
          stageOrder.push(`composer:${cycle}`);
          yield {
            type: 'delta',
            delta: JSON.stringify({
              eventSummary: `composer-cycle-${cycle}`,
              orderedEvents: [`event-cycle-${cycle}`],
              characterBeats: [
                {
                  actor: 'Мила',
                  outcome: `outcome-cycle-${cycle}`,
                  line: `line-cycle-${cycle}`,
                  visibleEmotion: `emotion-cycle-${cycle}`,
                },
              ],
              writerInstructions: [`writer-instruction-cycle-${cycle}`],
              unresolvedConflicts: [],
            }),
          };
        } else if (text.includes('subjective state proposals only')) {
          stageOrder.push(`subjective:${cycle}`);
          yield { type: 'delta', delta: '{"proposals":[]}' };
        } else if (text.includes('mechanics extraction pass')) {
          stageOrder.push(`mechanics:${cycle}`);
          yield {
            type: 'delta',
            delta:
              '{"version":1,"stats":[],"flags":[],"debug":{"mechanicsUsed":["none"],"rationale":"No mechanics change."}}',
          };
        } else {
          stageOrder.push(`writer:${cycle}`);
          yield { type: 'delta', delta: `Ответ replacement ${cycle}` };
        }

        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture({ get: () => fakeAdapter });

    try {
      const project = await createMockStoryProject(fixture.backend);
      const storyRepos = createStoryRepositories(fixture.backend.db);
      const mila = await storyRepos.entities.create({
        projectId: project.project.id,
        kindId: 'character',
        label: 'Мила',
        summary: 'Соседка, которая замечает детали.',
      });
      await fixture.backend.services.storyCharacterAgents.updateCharacterAgent({
        projectId: project.project.id,
        entityId: mila.id,
        config: {
          enabled: true,
          displayName: 'Мила',
          publicPersona: 'Внимательная и осторожная.',
          privateNotes: 'PRIVATE_MILA_SECRET знает больше, чем говорит.',
          goals: ['проверить настроение игрока'],
          boundaries: ['не раскрывать секрет прямо'],
        },
      });
      const sceneSetup = readySceneSettings().sceneSetup!;

      await setStorySettings(
        fixture.backend,
        project.defaultSession.id,
        readySceneSettings({
          sceneSetup: {
            ...sceneSetup,
            participants: [currentDefaultParticipantId, mila.id],
            actors: [
              {
                entityId: currentDefaultParticipantId,
                controller: 'player',
                roleLabel: 'Героиня',
                instructions: 'Игрок действует через героиню.',
              },
              {
                entityId: mila.id,
                controller: 'ai-personal',
                roleLabel: 'Мила',
                instructions: '',
              },
            ],
            npcAgents: [],
          },
        }),
      );
      const targetUser = await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'user',
        content: 'Старое действие',
      });
      const oldAssistant = await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'assistant',
        content: 'Старый ответ',
        metadata: {
          story: {
            agentic: {
              planner: { beat: 'stale-planner' },
              composer: { eventSummary: 'stale-composer' },
            },
          },
        },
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
          targetUserMessageId: targetUser.id,
          content: 'Действие после отката',
        },
        vi.fn(),
      );
      const afterRollback = await fixture.backend.services.messages.listRecent({
        sessionId: project.defaultSession.id,
        limit: 10,
      });

      expect(afterRollback.map((message) => message.content)).toEqual([
        'Действие после отката',
        'Ответ replacement 1',
      ]);
      expect(afterRollback[1]?.id).not.toBe(oldAssistant.id);
      expect(afterRollback[1]?.metadata).toMatchObject({
        story: {
          agentic: {
            planner: { beat: 'planner-cycle-1' },
            personalAgents: expect.arrayContaining([
              expect.objectContaining({ entityId: mila.id, status: 'ok' }),
            ]),
            composer: { eventSummary: 'composer-cycle-1' },
            writer: {
              status: 'complete',
              contentLength: expect.any(Number),
            },
          },
        },
      });
      expect(
        (
          afterRollback[1]?.metadata as {
            story?: { agentic?: { writer?: { contentLength?: unknown } } };
          }
        ).story?.agentic?.writer?.contentLength,
      ).toBeGreaterThan(0);
      expect(JSON.stringify(afterRollback[1]?.metadata)).not.toContain('stale-planner');
      expect(JSON.stringify(afterRollback[1]?.metadata)).not.toContain('stale-composer');
      expect(JSON.stringify(afterRollback[1]?.metadata)).not.toContain('PRIVATE_MILA_SECRET');

      await fixture.backend.services.storyRuntime.regenerateAssistantMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          assistantMessageId: afterRollback[1]!.id,
          instructions: 'DISTINCTIVE_REGENERATE оставить больше пауз',
        },
        vi.fn(),
      );
      const afterRegenerate = await fixture.backend.services.messages.listRecent({
        sessionId: project.defaultSession.id,
        limit: 10,
      });
      const regenerateInstructionCall = capturedMessages.find((messages) =>
        JSON.stringify(messages).includes('DISTINCTIVE_REGENERATE оставить больше пауз'),
      );

      expect(afterRegenerate.map((message) => message.content)).toEqual([
        'Действие после отката',
        'Ответ replacement 2',
      ]);
      expect(afterRegenerate[1]?.id).not.toBe(afterRollback[1]?.id);
      expect(afterRegenerate[1]?.metadata).toMatchObject({
        story: {
          agentic: {
            planner: { beat: 'planner-cycle-2' },
            personalAgents: expect.arrayContaining([
              expect.objectContaining({ entityId: mila.id, status: 'ok' }),
            ]),
            composer: { eventSummary: 'composer-cycle-2' },
            writer: {
              status: 'complete',
              contentLength: expect.any(Number),
            },
          },
        },
      });
      expect(
        (
          afterRegenerate[1]?.metadata as {
            story?: { agentic?: { writer?: { contentLength?: unknown } } };
          }
        ).story?.agentic?.writer?.contentLength,
      ).toBeGreaterThan(0);
      expect(JSON.stringify(afterRegenerate)).not.toContain('DISTINCTIVE_REGENERATE');
      expect(JSON.stringify(afterRegenerate[1]?.metadata)).not.toContain('PRIVATE_MILA_SECRET');
      expect(JSON.stringify(regenerateInstructionCall)).toContain(
        'Инструкция для перегенерации ответа: DISTINCTIVE_REGENERATE оставить больше пауз',
      );
      expect(JSON.stringify(regenerateInstructionCall)).toContain('Agentic scene event frame');
      expect(stageOrder).toEqual([
        'planner:1',
        'agent:1',
        'composer:1',
        'writer:1',
        'subjective:1',
        'mechanics:1',
        'planner:2',
        'agent:2',
        'composer:2',
        'writer:2',
        'subjective:2',
        'mechanics:2',
      ]);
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
