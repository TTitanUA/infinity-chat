// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import { createStoryNarratorResponse } from '@main/story/story-runtime-narrator-response';
import { prepareStorySendTurn } from '@main/story/story-runtime-send-turn';
import {
  createBackendFixture,
  createMockStoryProject,
  createTestProviderAdapterRegistry,
  readySceneSettings,
  setStorySettings,
} from '../services/story-runtime-service.test-harness';

describe('story runtime narrator response use case', () => {
  it('streams and persists a narrator response for a prepared Story turn', async () => {
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      completeChat: vi.fn(async () => ({
        content: '{}',
        finishReason: 'stop',
      })),
      async *streamChat() {
        yield { type: 'delta', delta: 'Фонтан отвечает низким эхом, ' };
        yield { type: 'delta', delta: 'и за каменным бортиком вспыхивает тонкая синяя искра.' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture();

    try {
      const project = await createMockStoryProject(fixture.backend);
      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      const preparedTurn = await prepareStorySendTurn({
        repositories: fixture.backend.repositories,
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        content: 'Я заглядываю за фонтан.',
      });
      const emit = vi.fn();

      const result = await createStoryNarratorResponse({
        repositories: fixture.backend.repositories,
        adapterRegistry: createTestProviderAdapterRegistry(() => fakeAdapter),
        contextDependencies: {},
        project: preparedTurn.project,
        session: preparedTurn.session,
        userMessage: preparedTurn.userMessage,
        emit,
        responsePlan: preparedTurn.responsePlan,
        runId: preparedTurn.runId,
        storyEntities: preparedTurn.storyEntities,
        storyEntityRefs: preparedTurn.storyEntityRefs,
      });
      const messages = await fixture.backend.services.messages.listRecent({
        sessionId: project.defaultSession.id,
        limit: 10,
      });

      expect(result.runId).toBe(preparedTurn.runId);
      expect(messages.map((message) => message.content)).toEqual([
        'Я заглядываю за фонтан.',
        'Фонтан отвечает низким эхом, и за каменным бортиком вспыхивает тонкая синяя искра.',
      ]);
      expect(result.userMessage).toMatchObject({
        id: preparedTurn.userMessage.id,
        content: 'Я заглядываю за фонтан.',
        metadata: {
          runId: preparedTurn.runId,
          story: { mode: 'interactive-story', turnKind: 'player-action' },
        },
      });
      expect(result.assistantMessage).toMatchObject({
        content:
          'Фонтан отвечает низким эхом, и за каменным бортиком вспыхивает тонкая синяя искра.',
        status: 'complete',
        metadata: {
          runId: preparedTurn.runId,
          providerKind: 'mock',
          story: {
            mode: 'interactive-story',
            turnKind: 'narrator',
          },
        },
      });
      // Non-agentic narrator turns carry no AI characters, so v2 subjective extraction is skipped.
      expect(result.assistantMessage.metadata.story).not.toHaveProperty('subjectiveProposals');
      expect(result.assistantMessage.metadata.story).not.toHaveProperty('narrativeQuality');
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

  it('projects player input before building narrator provider context', async () => {
    const capturedMessages: ProviderChatMessage[][] = [];
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      completeChat: vi.fn(async () => ({
        content: '{}',
        finishReason: 'stop',
      })),
      async *streamChat(input) {
        capturedMessages.push([...input.messages]);
        yield { type: 'delta', delta: 'Алина смотрит на Артема внимательнее.' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture();

    try {
      const project = await createMockStoryProject(fixture.backend);
      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'user',
        content:
          'Артем закрывает телефон.\n(Я: SECRET_PREVIOUS_SELF_FOR_NARRATOR)\n(OOC: SECRET_PREVIOUS_OOC_FOR_NARRATOR)',
      });
      await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'assistant',
        content: 'Алина делает вид, что читает.',
      });
      const preparedTurn = await prepareStorySendTurn({
        repositories: fixture.backend.repositories,
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        content:
          'Я спрашиваю Алину о дороге.\n(Я: SECRET_CURRENT_SELF_FOR_NARRATOR)\n(OOC: SECRET_CURRENT_OOC_FOR_NARRATOR)',
      });

      const result = await createStoryNarratorResponse({
        repositories: fixture.backend.repositories,
        adapterRegistry: createTestProviderAdapterRegistry(() => fakeAdapter),
        contextDependencies: {},
        project: preparedTurn.project,
        session: preparedTurn.session,
        userMessage: preparedTurn.userMessage,
        emit: vi.fn(),
        responsePlan: preparedTurn.responsePlan,
        runId: preparedTurn.runId,
        storyEntities: preparedTurn.storyEntities,
        storyEntityRefs: preparedTurn.storyEntityRefs,
      });
      const serializedProviderMessages = JSON.stringify(capturedMessages[0]);

      expect(result.userMessage.content).toContain('SECRET_CURRENT_SELF_FOR_NARRATOR');
      expect(serializedProviderMessages).toContain('Артем закрывает телефон.');
      expect(serializedProviderMessages).toContain('Я спрашиваю Алину о дороге.');
      expect(serializedProviderMessages).toContain('SECRET_CURRENT_OOC_FOR_NARRATOR');
      expect(serializedProviderMessages).toContain('Режиссерская инструкция пользователя');
      expect(serializedProviderMessages).not.toContain('SECRET_PREVIOUS_SELF_FOR_NARRATOR');
      expect(serializedProviderMessages).not.toContain('SECRET_PREVIOUS_OOC_FOR_NARRATOR');
      expect(serializedProviderMessages).not.toContain('SECRET_CURRENT_SELF_FOR_NARRATOR');
      expect(serializedProviderMessages).not.toContain('(Я:');
      expect(serializedProviderMessages).not.toContain('(OOC:');
    } finally {
      await fixture.cleanup();
    }
  });

  it('stores soft narrative quality diagnostics without failing the narrator turn', async () => {
    const fakeAdapter = createStreamingAdapter(['Конечно, я могу продолжить сцену.']);
    const fixture = await createBackendFixture();

    try {
      const project = await createMockStoryProject(fixture.backend);
      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      const preparedTurn = await prepareStorySendTurn({
        repositories: fixture.backend.repositories,
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        content: 'Я заглядываю за фонтан.',
      });
      const emit = vi.fn();

      const result = await createStoryNarratorResponse({
        repositories: fixture.backend.repositories,
        adapterRegistry: createTestProviderAdapterRegistry(() => fakeAdapter),
        contextDependencies: {},
        project: preparedTurn.project,
        session: preparedTurn.session,
        userMessage: preparedTurn.userMessage,
        emit,
        responsePlan: preparedTurn.responsePlan,
        runId: preparedTurn.runId,
        storyEntities: preparedTurn.storyEntities,
        storyEntityRefs: preparedTurn.storyEntityRefs,
      });

      expect(result.assistantMessage).toMatchObject({
        content: 'Конечно, я могу продолжить сцену.',
        status: 'complete',
        metadata: {
          runId: preparedTurn.runId,
          story: {
            mode: 'interactive-story',
            turnKind: 'narrator',
            narrativeQuality: {
              status: 'warning',
            },
          },
        },
      });
      expect(result.assistantMessage.metadata.story).not.toHaveProperty('subjectiveProposals');
      expect(
        result.assistantMessage.metadata.story.narrativeQuality.signals.map((signal) => signal.id),
      ).toContain('chatty-assistant');
      expect(emit.mock.calls.map(([event]) => event.type)).toEqual([
        'started',
        'delta',
        'completed',
      ]);
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects whitespace-only narrator output and saves the assistant as an error', async () => {
    const fakeAdapter = createStreamingAdapter([]);
    const fixture = await createBackendFixture();

    try {
      const project = await createMockStoryProject(fixture.backend);
      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      const preparedTurn = await prepareStorySendTurn({
        repositories: fixture.backend.repositories,
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        content: 'Я заглядываю за фонтан.',
      });
      const emit = vi.fn();

      await expect(
        createStoryNarratorResponse({
          repositories: fixture.backend.repositories,
          adapterRegistry: createTestProviderAdapterRegistry(() => fakeAdapter),
          contextDependencies: {},
          project: preparedTurn.project,
          session: preparedTurn.session,
          userMessage: preparedTurn.userMessage,
          emit,
          responsePlan: preparedTurn.responsePlan,
          runId: preparedTurn.runId,
          storyEntities: preparedTurn.storyEntities,
          storyEntityRefs: preparedTurn.storyEntityRefs,
        }),
      ).rejects.toMatchObject({
        userFacing: {
          code: 'unavailable',
          message: 'Нарратор вернул пустой ответ.',
        },
      });

      const messages = await fixture.backend.services.messages.listRecent({
        sessionId: project.defaultSession.id,
        limit: 10,
      });
      const assistantMessage = messages.at(-1);

      expect(assistantMessage).toMatchObject({
        content: '',
        status: 'error',
        metadata: {
          runId: preparedTurn.runId,
          error: {
            code: 'unavailable',
            message: 'Нарратор вернул пустой ответ.',
          },
          story: { mode: 'interactive-story', turnKind: 'narrator' },
        },
      });
      expect(assistantMessage?.metadata.story).not.toHaveProperty('subjectiveProposals');
      expect(emit.mock.calls.map(([event]) => event.type)).toEqual(['started', 'failed']);
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects top-level choices JSON while keeping raw assistant content', async () => {
    const rawJson = '{"choices":["Открыть дверь","Позвать Анну"]}';
    const fakeAdapter = createStreamingAdapter([rawJson]);
    const fixture = await createBackendFixture();

    try {
      const project = await createMockStoryProject(fixture.backend);
      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      const preparedTurn = await prepareStorySendTurn({
        repositories: fixture.backend.repositories,
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        content: 'Я заглядываю за фонтан.',
      });
      const emit = vi.fn();

      await expect(
        createStoryNarratorResponse({
          repositories: fixture.backend.repositories,
          adapterRegistry: createTestProviderAdapterRegistry(() => fakeAdapter),
          contextDependencies: {},
          project: preparedTurn.project,
          session: preparedTurn.session,
          userMessage: preparedTurn.userMessage,
          emit,
          responsePlan: preparedTurn.responsePlan,
          runId: preparedTurn.runId,
          storyEntities: preparedTurn.storyEntities,
          storyEntityRefs: preparedTurn.storyEntityRefs,
        }),
      ).rejects.toMatchObject({
        userFacing: {
          code: 'unavailable',
          message: 'Нарратор вернул JSON вместо прозы сцены.',
        },
      });

      const messages = await fixture.backend.services.messages.listRecent({
        sessionId: project.defaultSession.id,
        limit: 10,
      });
      const assistantMessage = messages.at(-1);

      expect(assistantMessage).toMatchObject({
        content: rawJson,
        status: 'error',
        metadata: {
          runId: preparedTurn.runId,
          error: {
            code: 'unavailable',
            message: 'Нарратор вернул JSON вместо прозы сцены.',
          },
          story: { mode: 'interactive-story', turnKind: 'narrator' },
        },
      });
      expect(assistantMessage?.metadata.story).not.toHaveProperty('subjectiveProposals');
      expect(emit.mock.calls.map(([event]) => event.type)).toEqual(['started', 'delta', 'failed']);
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects inline choices in narrator prose on the failed stream path', async () => {
    const fakeAdapter = createStreamingAdapter(['Варианты действий:\n1. Открыть дверь']);
    const fixture = await createBackendFixture();

    try {
      const project = await createMockStoryProject(fixture.backend);
      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      const preparedTurn = await prepareStorySendTurn({
        repositories: fixture.backend.repositories,
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        content: 'Я заглядываю за фонтан.',
      });
      const emit = vi.fn();

      await expect(
        createStoryNarratorResponse({
          repositories: fixture.backend.repositories,
          adapterRegistry: createTestProviderAdapterRegistry(() => fakeAdapter),
          contextDependencies: {},
          project: preparedTurn.project,
          session: preparedTurn.session,
          userMessage: preparedTurn.userMessage,
          emit,
          responsePlan: preparedTurn.responsePlan,
          runId: preparedTurn.runId,
          storyEntities: preparedTurn.storyEntities,
          storyEntityRefs: preparedTurn.storyEntityRefs,
        }),
      ).rejects.toMatchObject({
        userFacing: {
          code: 'unavailable',
          message: 'Нарратор вернул варианты действий внутри прозы.',
        },
      });

      const messages = await fixture.backend.services.messages.listRecent({
        sessionId: project.defaultSession.id,
        limit: 10,
      });
      const assistantMessage = messages.at(-1);

      expect(assistantMessage).toMatchObject({
        status: 'error',
        metadata: {
          error: {
            code: 'unavailable',
            message: 'Нарратор вернул варианты действий внутри прозы.',
          },
          story: { mode: 'interactive-story', turnKind: 'narrator' },
        },
      });
      expect(assistantMessage?.metadata.story).not.toHaveProperty('subjectiveProposals');
      expect(emit.mock.calls.map(([event]) => event.type)).toEqual(['started', 'delta', 'failed']);
    } finally {
      await fixture.cleanup();
    }
  });
});

function createStreamingAdapter(chunks: readonly string[]): ProviderAdapter {
  return {
    kind: 'mock',
    listModels: async () => [],
    completeChat: vi.fn(async () => ({
      content: '{}',
      finishReason: 'stop',
    })),
    async *streamChat() {
      for (const chunk of chunks) {
        yield { type: 'delta' as const, delta: chunk };
      }
      yield { type: 'completed' as const, finishReason: 'stop' as const };
    },
  };
}
