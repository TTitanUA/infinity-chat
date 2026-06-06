// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { TokenizerRuntime } from '@main/chat/tokenizer-runtime';
import { prepareStorySendTurn } from '@main/story/story-runtime-send-turn';
import {
  createBackendFixture,
  createMockStoryProject,
  readySceneSettings,
  setStorySettings,
} from '../services/story-runtime-service.test-harness';

describe('story runtime send turn setup', () => {
  it('appends a complete player-action message with split metadata and response context', async () => {
    const tokenizerRuntime: TokenizerRuntime = {
      countText: vi.fn(async (input) => ({
        tokens: 17,
        source: 'exact',
        profile: input.profile ?? { kind: 'estimated' },
        tokenizer: {
          id: 'test-tokenizer',
          family: 'test',
          version: 1,
        },
      })),
      countMessages: vi.fn(async (input) => ({
        tokens: input.messages.length,
        source: 'exact',
        profile: input.profile ?? { kind: 'estimated' },
        tokenizer: {
          id: 'test-tokenizer',
          family: 'test',
          version: 1,
        },
      })),
    };
    const fixture = await createBackendFixture();

    try {
      const project = await createMockStoryProject(fixture.backend);

      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());

      const result = await prepareStorySendTurn({
        repositories: fixture.backend.repositories,
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        content:
          'Я улыбаюсь Анне.\n(Я: Я скрываю, что начинаю ей доверять.)\n(OOC: Держи тихое напряжение.)',
        selectedChoiceId: 'choice-open-door',
        tokenizerRuntime,
      });

      expect(tokenizerRuntime.countText).toHaveBeenCalledWith({
        text: 'Я улыбаюсь Анне.\n(Я: Я скрываю, что начинаю ей доверять.)\n(OOC: Держи тихое напряжение.)',
        profile: { kind: 'estimated' },
      });
      expect(result.project.id).toBe(project.project.id);
      expect(result.session.id).toBe(project.defaultSession.id);
      expect(result.responsePlan.modelSelection.chatModel.id).toBe(project.project.chatModelId);
      expect(result.storyEntities).toHaveLength(1);
      expect(result.storyEntityRefs).toEqual([
        expect.objectContaining({
          id: expect.any(String),
          refSlug: 'CH_DEFAULT_PARTICIPANT_1',
        }),
      ]);
      expect(result.userMessage).toMatchObject({
        project_id: project.project.id,
        session_id: project.defaultSession.id,
        role: 'user',
        status: 'complete',
        token_count: 17,
      });
      expect(result.userMessage.metadata_json).toMatchObject({
        runId: result.runId,
        story: {
          mode: 'interactive-story',
          turnKind: 'player-action',
          selectedChoiceId: 'choice-open-door',
          inputSplit: {
            playerAction: 'Я улыбаюсь Анне.',
            playerSelfReport: 'Я скрываю, что начинаю ей доверять.',
            oocDirective: 'Держи тихое напряжение.',
          },
        },
      });
    } finally {
      await fixture.cleanup();
    }
  });
});
