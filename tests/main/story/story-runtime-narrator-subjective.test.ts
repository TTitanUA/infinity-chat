// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProviderAdapter } from '@main/providers/types';
import { updateStoryNarratorSubjectiveProposalMetadata } from '@main/story/story-runtime-narrator-subjective';
import { prepareStorySendTurn } from '@main/story/story-runtime-send-turn';
import {
  createBackendFixture,
  createMockStoryProject,
  readySceneSettings,
  setStorySettings,
} from '../services/story-runtime-service.test-harness';

describe('story runtime narrator subjective metadata', () => {
  it('marks subjective extraction as skipped for non-agentic narrator turns', async () => {
    const completeChat = vi.fn(async () => ({
      content: '{"proposals":[]}',
      finishReason: 'stop',
    }));
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      completeChat,
      streamChat() {
        throw new Error('Subjective metadata update must not stream.');
      },
    };
    const fixture = await createBackendFixture();

    try {
      const project = await createMockStoryProject(fixture.backend);
      const storySettings = readySceneSettings();

      await setStorySettings(fixture.backend, project.defaultSession.id, storySettings);

      const preparedTurn = await prepareStorySendTurn({
        repositories: fixture.backend.repositories,
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        content: 'Я смотрю на мокрые камни у фонтана.',
      });
      const assistantMessage = await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'assistant',
        content: 'Камни блестят, и двор на мгновение кажется тише.',
        metadata: {
          runId: preparedTurn.runId,
          story: {
            mode: 'interactive-story',
            turnKind: 'narrator',
          },
        },
      });

      const updated = await updateStoryNarratorSubjectiveProposalMetadata({
        repositories: fixture.backend.repositories,
        adapter: fakeAdapter,
        project: preparedTurn.project,
        session: preparedTurn.session,
        userMessage: preparedTurn.userMessage,
        assistantMessage,
        turnRunId: preparedTurn.runId,
        storyEntityRefs: preparedTurn.storyEntityRefs,
        sceneSetup: storySettings.sceneSetup!,
        agenticFrame: null,
        characterAgentIntents: [],
        providerId: project.project.providerId!,
        model: 'story-mock-chat',
        settings: {},
      });

      expect(completeChat).not.toHaveBeenCalled();
      expect(updated.id).toBe(assistantMessage.id);
      expect(updated.content).toBe('Камни блестят, и двор на мгновение кажется тише.');
      expect(updated.metadata_json).toMatchObject({
        runId: preparedTurn.runId,
        story: {
          mode: 'interactive-story',
          turnKind: 'narrator',
          subjectiveProposals: {
            status: 'skipped',
            items: [],
            quality: {
              input: 0,
              kept: 0,
              suppressed: {
                confidence: 0,
                weak: 0,
                cap: 0,
              },
              bySource: {
                manual: 0,
                agent: 0,
                extractor: 0,
                system: 0,
              },
              byKind: {},
            },
          },
        },
      });
    } finally {
      await fixture.cleanup();
    }
  });
});
