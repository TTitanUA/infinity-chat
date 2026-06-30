// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { ProviderError } from '@main/providers/provider-errors';
import type { ProviderAdapter } from '@main/providers/types';
import { createStoryRuntimeService } from '@main/services/story-runtime-service';
import {
  createBackendFixture,
  createMockStoryProject,
  createTestProviderAdapterRegistry,
  readySceneSettings,
  setStorySettings,
} from './story-runtime-service.test-harness';

describe('story runtime service turn memory', () => {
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

  it('checks whether a scene checkpoint summary is due after a completed story narrator turn', async () => {
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: 'Нарратор отвечает.' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture();
    const storySceneCheckpoints = {
      enqueueDueCheckpoint: vi.fn(async () => ({ status: 'skipped' as const, reason: 'no-range' })),
    };

    try {
      const project = await createMockStoryProject(fixture.backend);
      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      const runtime = createStoryRuntimeService(
        fixture.backend.repositories,
        createTestProviderAdapterRegistry(() => fakeAdapter),
        undefined,
        { storySceneCheckpoints },
      );

      await runtime.sendTurn(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Я смотрю в окно поезда.',
        },
        vi.fn(),
      );

      expect(storySceneCheckpoints.enqueueDueCheckpoint).toHaveBeenCalledTimes(1);
      expect(storySceneCheckpoints.enqueueDueCheckpoint).toHaveBeenCalledWith({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
      });
    } finally {
      await fixture.cleanup();
    }
  });

  it('does not check scene checkpoint summaries while regenerating the mutable narrator answer', async () => {
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: 'Нарратор отвечает.' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture();
    const storySceneCheckpoints = {
      enqueueDueCheckpoint: vi.fn(async () => ({ status: 'skipped' as const, reason: 'no-range' })),
    };

    try {
      const project = await createMockStoryProject(fixture.backend);
      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      const runtime = createStoryRuntimeService(
        fixture.backend.repositories,
        createTestProviderAdapterRegistry(() => fakeAdapter),
        undefined,
        { storySceneCheckpoints },
      );
      const firstTurn = await runtime.sendTurn(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Я смотрю в окно поезда.',
        },
        vi.fn(),
      );
      storySceneCheckpoints.enqueueDueCheckpoint.mockClear();

      await runtime.regenerateAssistantMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          assistantMessageId: firstTurn.assistantMessage.id,
          instructions: 'Сделай ответ спокойнее.',
        },
        vi.fn(),
      );

      expect(storySceneCheckpoints.enqueueDueCheckpoint).not.toHaveBeenCalled();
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
        // Ф-M2: воспринявшие ход — reach новой памяти ставится на них.
        perceiverEntityIds: expect.any(Array),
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

  it('does not call story memory extraction policy when narrator output is rejected', async () => {
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: '{"choices":["Открыть дверь"]}' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture();
    const memoryExtractionPolicy = {
      afterAssistantCompletion: vi.fn(async () => ({
        status: 'enqueued' as const,
        jobId: 'job-story-guardrail',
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
      ).rejects.toMatchObject({
        userFacing: {
          code: 'unavailable',
          message: 'Нарратор вернул JSON вместо прозы сцены.',
        },
      });

      expect(memoryExtractionPolicy.afterAssistantCompletion).not.toHaveBeenCalled();
    } finally {
      await fixture.cleanup();
    }
  });

  it('runs normal memory extraction when regenerating a failed narrator JSON guardrail turn', async () => {
    let attempt = 0;
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        if (JSON.stringify(input.messages).includes('следишь за непрерывностью сцены')) {
          yield { type: 'delta', delta: '{"location":null,"newFacts":[]}' };
          yield { type: 'completed', finishReason: 'stop' };
          return;
        }
        attempt += 1;

        if (attempt === 1) {
          yield { type: 'delta', delta: '{"choices":["Открыть дверь"]}' };
        } else {
          yield { type: 'delta', delta: 'Анна открывает дверь и ждет ответа.' };
        }

        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture();
    const memoryExtractionPolicy = {
      afterAssistantCompletion: vi.fn(async () => ({
        status: 'enqueued' as const,
        jobId: 'job-story-retry',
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
      const firstEmit = vi.fn();

      await expect(
        runtime.sendTurn(
          {
            projectId: project.project.id,
            sessionId: project.defaultSession.id,
            content: 'Я открываю дверь.',
          },
          firstEmit,
        ),
      ).rejects.toMatchObject({
        userFacing: {
          code: 'unavailable',
          message: 'Нарратор вернул JSON вместо прозы сцены.',
        },
      });

      const afterFailedAttempt = await fixture.backend.services.messages.listRecent({
        sessionId: project.defaultSession.id,
        limit: 10,
      });
      const failedAssistant = afterFailedAttempt.find((message) => message.role === 'assistant');

      expect(attempt).toBe(1);
      expect(firstEmit.mock.calls.map(([event]) => event.type)).toEqual([
        'started',
        'delta',
        'failed',
      ]);
      expect(failedAssistant).toMatchObject({
        role: 'assistant',
        status: 'error',
        content: '{"choices":["Открыть дверь"]}',
        metadata: expect.objectContaining({
          error: {
            code: 'unavailable',
            message: 'Нарратор вернул JSON вместо прозы сцены.',
          },
        }),
      });
      expect(memoryExtractionPolicy.afterAssistantCompletion).not.toHaveBeenCalled();

      const regenerateResult = await runtime.regenerateAssistantMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          assistantMessageId: failedAssistant!.id,
        },
        vi.fn(),
      );

      expect(attempt).toBe(2);
      expect(regenerateResult.assistantMessage).toMatchObject({
        role: 'assistant',
        status: 'complete',
        content: 'Анна открывает дверь и ждет ответа.',
      });
      expect(regenerateResult.assistantMessage.id).not.toBe(failedAssistant!.id);
      expect(memoryExtractionPolicy.afterAssistantCompletion).toHaveBeenCalledTimes(1);
      expect(memoryExtractionPolicy.afterAssistantCompletion).toHaveBeenCalledWith({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        runId: regenerateResult.runId,
        userMessageId: regenerateResult.userMessage.id,
        assistantMessageId: regenerateResult.assistantMessage.id,
        memoryEnabled: true,
        source: 'story-narrator-turn',
        candidateScopeType: 'session',
        // Ф-M2: воспринявшие ход — reach новой памяти ставится на них.
        perceiverEntityIds: expect.any(Array),
      });
    } finally {
      await fixture.cleanup();
    }
  });
});
