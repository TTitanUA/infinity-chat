// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { createStoryScenesService } from '@main/services/story-scenes-service';
import { storyCompletionTextMaxLength } from '@shared/story-completion';
import {
  completionReviewPacket,
  createRepositoriesMock,
  memoryCandidateRow,
  messageRow,
  preparedSceneSetup,
  readySceneSessionRow,
  sceneCheckpointSummary,
  timestamp,
} from './story-scenes-service-test-utils';

describe('story scenes service completion', () => {
  it('completes a ready scene with a pending review packet and preserved settings', async () => {
    const { repositories, sessions, messages } = createRepositoriesMock({
      session: readySceneSessionRow({
        settings_json: {
          prompts: { systemPrompt: 'Keep me' },
          story: {
            sessionKind: 'scene',
            phase: 'ready',
            preparationRequired: false,
            readyAt: timestamp,
            sceneSetup: preparedSceneSetup(),
          },
        },
      }),
    });
    const service = createStoryScenesService(repositories);

    const result = await service.complete({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });
    const updateInput = sessions.updateSession.mock.calls.at(-1)?.[0];

    expect(messages.hasActiveMessagesForSession).toHaveBeenCalledWith('scene-1');
    expect(updateInput).toMatchObject({
      id: 'scene-1',
      settings: {
        prompts: { systemPrompt: 'Keep me' },
        story: {
          sessionKind: 'scene',
          phase: 'completed',
          preparationRequired: false,
          completedAt: expect.any(String),
          completionReview: {
            status: 'pending',
            projectId: 'story-project-1',
            sessionId: 'scene-1',
            sceneSummary: {
              text: expect.stringContaining('Анна ставит чашку на стол.'),
              decision: 'approved',
            },
          },
        },
      },
    });
    expect(result.review).toMatchObject({
      status: 'pending',
      source: {
        lastMessageId: 'assistant-1',
        stateSnapshotId: 'snapshot-1',
      },
      memoryPromotions: [expect.objectContaining({ sourceMemoryItemId: 'memory-session-1' })],
      canonEvents: [expect.objectContaining({ sourceEventId: 'event-session-1' })],
    });
  });

  it('completion review includes only current scene session-scoped memory candidates', async () => {
    const { repositories } = createRepositoriesMock({
      session: readySceneSessionRow(),
      memoryCandidates: [
        memoryCandidateRow({
          id: 'candidate-session-1',
          scope_type: 'session',
          session_id: 'scene-1',
          content: 'Анна спрятала синюю чашку у фонтана.',
        }),
        memoryCandidateRow({
          id: 'candidate-project-1',
          scope_type: 'project',
          session_id: 'scene-1',
          content: 'Project-scoped candidate should stay out of scene review.',
        }),
        memoryCandidateRow({
          id: 'candidate-other-scene',
          scope_type: 'session',
          session_id: 'scene-2',
          content: 'Other scene candidate should stay out of scene review.',
        }),
        memoryCandidateRow({
          id: 'candidate-project-global',
          scope_type: 'project',
          session_id: null,
          content: 'Global project candidate should stay out of scene review.',
        }),
      ],
    });
    const service = createStoryScenesService(repositories);

    const result = await service.complete({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });
    const promotedCandidateIds = result.review.memoryPromotions.map(
      (promotion) => promotion.sourceCandidateId,
    );

    expect(promotedCandidateIds).toContain('candidate-session-1');
    expect(promotedCandidateIds).not.toContain('candidate-project-1');
    expect(promotedCandidateIds).not.toContain('candidate-other-scene');
    expect(promotedCandidateIds).not.toContain('candidate-project-global');
  });

  it('builds fallback completion summary from public transcript only', async () => {
    const { repositories } = createRepositoriesMock({
      session: readySceneSessionRow(),
      recentMessages: [
        messageRow({
          id: 'user-1',
          role: 'user',
          content:
            'Артем садится у окна.\n(Я: SECRET_PLAYER_SELF_FOR_COMPLETION)\n(OOC: SECRET_DIRECTOR_FOR_COMPLETION)',
          order_index: 0,
        }),
        messageRow({
          id: 'assistant-1',
          role: 'assistant',
          content: 'Алина открывает книгу.',
          order_index: 1,
        }),
      ],
    });
    const service = createStoryScenesService(repositories);

    const result = await service.complete({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });

    expect(result.review.sceneSummary.text).toContain('Игрок: Артем садится у окна.');
    expect(result.review.sceneSummary.text).not.toContain('SECRET_PLAYER_SELF_FOR_COMPLETION');
    expect(result.review.sceneSummary.text).not.toContain('SECRET_DIRECTOR_FOR_COMPLETION');
  });

  it('uses approved scene checkpoint summaries as the completion summary backbone', async () => {
    const { repositories } = createRepositoriesMock({
      session: readySceneSessionRow(),
      sceneCheckpoints: [
        sceneCheckpointSummary({
          id: 'checkpoint-approved',
          content: 'Алина пытается смягчить разговор, пока Артем злится из-за поездки.',
        }),
        sceneCheckpointSummary({
          id: 'checkpoint-excluded',
          content: 'Исключённая сводка не должна попасть в финал.',
          metadata_json: {
            domain: 'story-scene-checkpoint',
            formatVersion: 1,
            reviewStatus: 'excluded',
            editedByUser: false,
            excludedFromCompletion: true,
            source: 'background',
          },
        }),
      ],
    });
    const service = createStoryScenesService(repositories);

    const result = await service.complete({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });

    expect(result.review.source.summaryId).toBe('checkpoint-approved');
    expect(result.review.sceneSummary.text).toContain(
      'Алина пытается смягчить разговор, пока Артем злится из-за поездки.',
    );
    expect(result.review.sceneSummary.text).not.toContain('Исключённая сводка');
  });

  it('caps long checkpoint-backed completion summaries to the review schema limit', async () => {
    const longCheckpointText = 'Алина и Артем продолжают длинный разговор о дороге. '.repeat(140);
    const { repositories } = createRepositoriesMock({
      session: readySceneSessionRow(),
      sceneCheckpoints: [
        sceneCheckpointSummary({
          id: 'checkpoint-long-1',
          content: longCheckpointText,
          range_start_message_id: 'user-1',
          range_end_message_id: 'assistant-1',
        }),
        sceneCheckpointSummary({
          id: 'checkpoint-long-2',
          content: longCheckpointText,
          range_start_message_id: 'user-2',
          range_end_message_id: 'assistant-2',
        }),
      ],
    });
    const service = createStoryScenesService(repositories);

    const result = await service.complete({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });

    expect(result.review.sceneSummary.text.length).toBeLessThanOrEqual(
      storyCompletionTextMaxLength,
    );
    expect(result.review.sceneSummary.text).toContain('Сводка обрезана до лимита ревью');
  });

  it('creates and uses a completion tail checkpoint before building the review', async () => {
    const { repositories, summaries } = createRepositoriesMock({
      session: readySceneSessionRow(),
      recentMessages: [
        messageRow({ id: 'user-1', role: 'user', content: 'Артем смотрит в окно.', order_index: 0 }),
        messageRow({
          id: 'assistant-1',
          role: 'assistant',
          content: 'Алина осторожно начинает разговор.',
          order_index: 1,
        }),
        messageRow({ id: 'user-2', role: 'user', content: 'Артем отвечает резко.', order_index: 2 }),
        messageRow({
          id: 'assistant-2',
          role: 'assistant',
          content: 'Алина не спорит и делает паузу.',
          order_index: 3,
        }),
        messageRow({
          id: 'user-3',
          role: 'user',
          content:
            'Артем предлагает выйти в тамбур.\n(Я: SECRET_PLAYER_SELF_FOR_TAIL)\n(OOC: SECRET_DIRECTOR_FOR_TAIL)',
          order_index: 4,
        }),
        messageRow({
          id: 'assistant-3',
          role: 'assistant',
          content: 'Алина соглашается проветриться.',
          order_index: 5,
        }),
        messageRow({
          id: 'user-4',
          role: 'user',
          content: 'Артем молча идет к двери.',
          order_index: 6,
        }),
        messageRow({
          id: 'assistant-4',
          role: 'assistant',
          content: 'Алина идет рядом, сохраняя осторожную надежду.',
          order_index: 7,
        }),
      ],
      sceneCheckpoints: [
        sceneCheckpointSummary({
          id: 'checkpoint-background',
          content: 'Алина пытается начать разговор, но Артем отвечает резко.',
          range_start_message_id: 'user-1',
          range_end_message_id: 'assistant-2',
          metadata_json: {
            domain: 'story-scene-checkpoint',
            formatVersion: 1,
            reviewStatus: 'approved',
            editedByUser: false,
            excludedFromCompletion: false,
            source: 'background',
            turnStart: 1,
            turnEnd: 2,
            messageStartId: 'user-1',
            messageEndId: 'assistant-2',
            sealed: true,
            memoryExtractComparison: [],
          },
        }),
      ],
    });
    const storySceneCheckpointSummarizer = {
      summarize: vi.fn(async () => ({
        content: 'Артем предлагает выйти в тамбур, и Алина принимает это как шанс снизить напряжение.',
      })),
    };
    const service = createStoryScenesService(repositories, { storySceneCheckpointSummarizer });

    const result = await service.complete({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });

    expect(storySceneCheckpointSummarizer.summarize).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        messages: [
          expect.objectContaining({ id: 'user-3' }),
          expect.objectContaining({ id: 'assistant-3' }),
          expect.objectContaining({ id: 'user-4' }),
          expect.objectContaining({ id: 'assistant-4' }),
        ],
      }),
    );
    expect(
      JSON.stringify(storySceneCheckpointSummarizer.summarize.mock.calls[0]?.[0].messages),
    ).not.toContain('SECRET_PLAYER_SELF_FOR_TAIL');
    expect(
      JSON.stringify(storySceneCheckpointSummarizer.summarize.mock.calls[0]?.[0].messages),
    ).not.toContain('SECRET_DIRECTOR_FOR_TAIL');
    expect(summaries.createSummary).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        kind: 'range',
        content:
          'Артем предлагает выйти в тамбур, и Алина принимает это как шанс снизить напряжение.',
        rangeStartMessageId: 'user-3',
        rangeEndMessageId: 'assistant-4',
        metadata: expect.objectContaining({
          domain: 'story-scene-checkpoint',
          source: 'completion',
          turnStart: 3,
          turnEnd: 4,
          messageStartId: 'user-3',
          messageEndId: 'assistant-4',
        }),
      }),
    );
    expect(result.review.source.summaryId).toBe('checkpoint-completion-tail');
    expect(result.review.sceneSummary.text).toContain(
      'Алина пытается начать разговор, но Артем отвечает резко.',
    );
    expect(result.review.sceneSummary.text).toContain(
      'Артем предлагает выйти в тамбур, и Алина принимает это как шанс снизить напряжение.',
    );
    expect(result.review.sceneSummary.text).not.toContain('Артем молча идет к двери.');
  });

  it('completion review excludes stale memory candidates whose source message is gone', async () => {
    const { repositories } = createRepositoriesMock({
      session: readySceneSessionRow(),
      memoryCandidates: [
        memoryCandidateRow({
          id: 'candidate-current-source',
          scope_type: 'session',
          session_id: 'scene-1',
          source_message_id: 'assistant-1',
          content: 'Анна спрятала синюю чашку у фонтана.',
        }),
        memoryCandidateRow({
          id: 'candidate-deleted-source',
          scope_type: 'session',
          session_id: 'scene-1',
          source_message_id: null,
          content: 'Rollback orphan should stay out of scene review.',
        }),
        memoryCandidateRow({
          id: 'candidate-missing-source',
          scope_type: 'session',
          session_id: 'scene-1',
          source_message_id: 'assistant-deleted',
          content: 'Missing source should stay out of scene review.',
        }),
      ],
    });
    const service = createStoryScenesService(repositories);

    const result = await service.complete({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });
    const promotedCandidateIds = result.review.memoryPromotions.map(
      (promotion) => promotion.sourceCandidateId,
    );

    expect(promotedCandidateIds).toContain('candidate-current-source');
    expect(promotedCandidateIds).not.toContain('candidate-deleted-source');
    expect(promotedCandidateIds).not.toContain('candidate-missing-source');
  });

  it('rejects scene completion while messages are pending or streaming', async () => {
    const { repositories, sessions } = createRepositoriesMock({
      hasActiveMessages: true,
      session: readySceneSessionRow(),
    });
    const service = createStoryScenesService(repositories);

    await expect(
      service.complete({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
      }),
    ).rejects.toThrow(RangeError);
    expect(sessions.updateSession).not.toHaveBeenCalled();
  });

  it('rejects scene completion when the latest player action has no narrator answer', async () => {
    const { repositories, sessions } = createRepositoriesMock({
      session: readySceneSessionRow(),
      recentMessages: [
        messageRow({
          id: 'user-1',
          role: 'user',
          content: 'Я задаю Анне вопрос.',
          order_index: 0,
        }),
      ],
    });
    const service = createStoryScenesService(repositories);

    await expect(
      service.complete({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
      }),
    ).rejects.toThrow('Дождитесь ответа нарратора');
    expect(sessions.updateSession).not.toHaveBeenCalled();
  });

  it('applies approved completion review items to project memory and canon only', async () => {
    const review = completionReviewPacket();
    const { repositories, storyCompletion, projects } = createRepositoriesMock({
      session: readySceneSessionRow({
        settings_json: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: review,
          },
        },
      }),
    });
    const storyCanonSemanticIndexer = {
      upsertEntity: vi.fn(async () => undefined),
      upsertEvent: vi.fn(async () => undefined),
      deleteEntity: vi.fn(async () => undefined),
      deleteEvent: vi.fn(async () => undefined),
    };
    const service = createStoryScenesService(repositories, { storyCanonSemanticIndexer });

    const result = await service.applyCompletionReview({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      reviewId: 'review-1',
      sceneSummary: {
        text: 'Анна и герой договорились поговорить позже.',
        decision: 'approved',
      },
      memoryPromotions: [
        {
          id: 'memory-proposal-1',
          decision: 'approved',
          content: 'Анна доверяет герою чуть больше.',
          type: 'project-state',
          priority: 2,
          pinned: true,
        },
      ],
      canonEvents: [{ id: 'canon-proposal-1', decision: 'rejected' }],
      patchNotes: [
        {
          id: 'patch-note-1',
          decision: 'approved',
          summary: 'Лор: записка была написана заранее.',
        },
      ],
    });

    expect(storyCompletion.applyCompletionReview).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        reviewId: 'review-1',
        memoryPromotions: [
          expect.objectContaining({
            content: 'Анна доверяет герою чуть больше.',
            type: 'project-state',
            pinned: true,
          }),
        ],
        storyEvents: [
          expect.objectContaining({
            attributes: expect.objectContaining({ kind: 'scene-summary' }),
          }),
          expect.objectContaining({
            attributes: expect.objectContaining({ kind: 'canon-patch-note' }),
          }),
        ],
      }),
    );
    expect(result.review).toMatchObject({
      status: 'applied',
      applied: {
        memoryItemIds: [expect.any(String)],
        storyEventIds: [expect.any(String), expect.any(String)],
      },
    });
    expect(result.promotedMemory).toEqual([
      expect.objectContaining({
        id: expect.any(String),
        scopeType: 'project',
        sessionId: null,
      }),
    ]);
    expect(result.approvedCanonEvents).toHaveLength(2);
    expect(storyCanonSemanticIndexer.upsertEvent).toHaveBeenCalledTimes(2);
    expect(storyCanonSemanticIndexer.upsertEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'canon',
        summary: 'Анна и герой договорились поговорить позже.',
      }),
    );
    expect(projects.withProjectIndexingLock).toHaveBeenCalledWith(
      'story-project-1',
      expect.any(Function),
    );
  });

  it('applies only the requested completion review step without finalizing the review', async () => {
    const review = completionReviewPacket();
    const { repositories, storyCompletion } = createRepositoriesMock({
      session: readySceneSessionRow({
        settings_json: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: review,
          },
        },
      }),
    });
    const service = createStoryScenesService(repositories);

    const result = await service.applyCompletionReviewStep({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      reviewId: 'review-1',
      step: 'memory-promotions',
      memoryPromotions: [
        {
          id: 'memory-proposal-1',
          decision: 'approved',
          content: 'Анна доверяет герою чуть больше.',
          type: 'project-state',
          priority: 2,
          pinned: true,
        },
      ],
    });

    expect(storyCompletion.applyCompletionReview).toHaveBeenCalledWith(
      expect.objectContaining({
        memoryPromotions: [
          expect.objectContaining({
            id: expect.any(String),
            content: 'Анна доверяет герою чуть больше.',
            type: 'project-state',
          }),
        ],
        storyEvents: [],
      }),
    );
    expect(result.review.status).toBe('pending');
    expect(result.review.memoryPromotions[0]).toMatchObject({
      id: 'memory-proposal-1',
      appliedMemoryItemId: expect.any(String),
    });
    expect(result.review.applied.memoryItemIds).toHaveLength(1);
    expect(result.promotedMemory).toHaveLength(1);
    expect(result.approvedCanonEvents).toHaveLength(0);
  });

  it('does not create duplicate memory when a completion step is retried after success', async () => {
    const review = completionReviewPacket({
      memoryPromotions: [
        {
          ...completionReviewPacket().memoryPromotions[0],
          appliedMemoryItemId: 'memory-created-1',
        },
      ],
      applied: {
        memoryItemIds: ['memory-created-1'],
        storyEventIds: [],
      },
    });
    const { repositories, storyCompletion } = createRepositoriesMock({
      session: readySceneSessionRow({
        settings_json: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: review,
          },
        },
      }),
    });
    const service = createStoryScenesService(repositories);

    const result = await service.applyCompletionReviewStep({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      reviewId: 'review-1',
      step: 'memory-promotions',
      memoryPromotions: [{ id: 'memory-proposal-1', decision: 'approved' }],
    });

    expect(storyCompletion.applyCompletionReview).not.toHaveBeenCalled();
    expect(result.review.status).toBe('pending');
    expect(result.review.applied.memoryItemIds).toEqual(['memory-created-1']);
    expect(result.promotedMemory).toHaveLength(0);
    expect(result.approvedCanonEvents).toHaveLength(0);
  });
});
