// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { createChatContextBudget, estimateMessageTokens } from '@main/chat/context-budget';
import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import {
  createBackendFixture,
  createMockStoryProject,
  readStoryChoicesMetadata,
  readySceneSettings,
  setStorySettings,
} from './story-runtime-service.test-harness';

type TestStoryChoice = {
  readonly id: string;
  readonly label: string;
  readonly actionText: string;
  readonly tags: readonly string[];
  readonly risk: string | null;
  readonly tone: string;
  readonly mechanicHooks: Record<string, unknown>;
  readonly rationale: string;
  readonly createdAt: string;
};

function storyChoice(overrides: Partial<TestStoryChoice> = {}): TestStoryChoice {
  return {
    id: 'choice-knock',
    label: 'Постучать',
    actionText: 'Я тихо стучу в дверь.',
    tags: ['careful'],
    risk: null,
    tone: 'quiet',
    mechanicHooks: {},
    rationale: 'Мягкий бытовой ход.',
    createdAt: '2026-05-25T10:01:00.000Z',
    ...overrides,
  };
}

async function appendLatestAssistantWithChoices(
  fixture: Awaited<ReturnType<typeof createBackendFixture>>,
  project: Awaited<ReturnType<typeof createMockStoryProject>>,
  choices: readonly TestStoryChoice[] = [storyChoice()],
) {
  await fixture.backend.repositories.messages.appendMessage({
    projectId: project.project.id,
    sessionId: project.defaultSession.id,
    role: 'user',
    content: 'Я прислушиваюсь у двери.',
  });
  const assistant = await fixture.backend.repositories.messages.appendMessage({
    projectId: project.project.id,
    sessionId: project.defaultSession.id,
    role: 'assistant',
    content: 'За дверью кто-то тихо переставляет чашку.',
  });

  return fixture.backend.repositories.messages.updateMessage({
    id: assistant.id,
    metadata: {
      story: {
        choices: {
          sourceAssistantMessageId: assistant.id,
          stateSnapshotId: 'snapshot-after-turn',
          generatedAt: '2026-05-25T10:01:00.000Z',
          rawText: JSON.stringify({ choices }),
          choices,
        },
      },
    },
  });
}

describe('story runtime service choices', () => {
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
      await appendLatestAssistantWithChoices(fixture, project);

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
      const playerTurn = messages.find((message) => message.content === 'Я тихо стучу в дверь.');

      expect(playerTurn?.metadata).toMatchObject({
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

  it('rejects unknown selected choice ids before appending a player turn or streaming', async () => {
    const streamChat = vi.fn(async function* () {
      yield { type: 'delta', delta: '' };
      throw new Error('Provider stream should not be called for an unknown selected choice.');
    });
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      streamChat,
    };
    const getAdapter = vi.fn(() => fakeAdapter);
    const fixture = await createBackendFixture({ get: getAdapter });

    try {
      const project = await createMockStoryProject(fixture.backend);
      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      await appendLatestAssistantWithChoices(fixture, project);
      const messagesBefore = await fixture.backend.services.messages.listRecent({
        sessionId: project.defaultSession.id,
        limit: 10,
      });

      await expect(
        fixture.backend.services.storyRuntime.sendTurn(
          {
            projectId: project.project.id,
            sessionId: project.defaultSession.id,
            content: 'Я выбираю несуществующий вариант.',
            selectedChoiceId: 'choice-unknown',
          },
          vi.fn(),
        ),
      ).rejects.toThrow('Выбранный вариант действия больше недоступен.');

      const messagesAfter = await fixture.backend.services.messages.listRecent({
        sessionId: project.defaultSession.id,
        limit: 10,
      });

      expect(messagesAfter.map((message) => message.id)).toEqual(
        messagesBefore.map((message) => message.id),
      );
      expect(getAdapter).not.toHaveBeenCalled();
      expect(streamChat).not.toHaveBeenCalled();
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
          mechanicHooks: {},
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
      expect(JSON.stringify(capturedMessages[0])).toContain(
        'mechanicHooks - legacy compatibility field',
      );
      expect(JSON.stringify(capturedMessages[0])).not.toContain('mechanics/debug');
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

  it('offers no choices in open agency mode (choicesPerTurn=0) and clears any prior choices without calling the model', async () => {
    const streamChat = vi.fn(async function* () {
      yield { type: 'delta', delta: '{"choices":[]}' };
      yield { type: 'completed', finishReason: 'stop' };
    });
    const completeChat = vi.fn(async () => ({
      content: '{"choices":[]}',
      finishReason: 'stop' as const,
    }));
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      completeChat,
      streamChat,
    };
    const fixture = await createBackendFixture({ get: () => fakeAdapter });

    try {
      const project = await createMockStoryProject(fixture.backend, { choicesPerTurn: 0 });
      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      const assistant = await appendLatestAssistantWithChoices(fixture, project);

      const result = await fixture.backend.services.storyRuntime.generateChoices({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        assistantMessageId: assistant.id,
      });

      expect(result.choices).toEqual([]);
      expect(completeChat).not.toHaveBeenCalled();
      expect(streamChat).not.toHaveBeenCalled();

      const storedMessages = await fixture.backend.services.messages.listRecent({
        sessionId: project.defaultSession.id,
        limit: 10,
      });
      const updatedAssistant = storedMessages.find((message) => message.id === assistant.id);

      expect(readStoryChoicesMetadata(updatedAssistant!)).toMatchObject({ choices: [] });
    } finally {
      await fixture.cleanup();
    }
  });
});
