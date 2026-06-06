// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProviderAdapter } from '@main/providers/types';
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
        yield { type: 'delta', delta: 'Нарратор ' };
        yield { type: 'delta', delta: 'отвечает из домена.' };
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
        'Нарратор отвечает из домена.',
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
        content: 'Нарратор отвечает из домена.',
        status: 'complete',
        metadata: {
          runId: preparedTurn.runId,
          providerKind: 'mock',
          story: {
            mode: 'interactive-story',
            turnKind: 'narrator',
            subjectiveProposals: {
              status: 'skipped',
              items: [],
            },
          },
        },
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
});
