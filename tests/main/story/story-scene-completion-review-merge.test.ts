// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  type StoryCompletionMemoryPromotion,
  type StoryCompletionReviewApplyInput,
  type StoryCompletionReviewPacket,
  storyCompletionReviewPacketSchema,
} from '@shared/story-completion';
import {
  mergeStoryCompletionReview,
  toProjectCompletionMemoryType,
} from '@main/story/story-scene-completion-review-merge';

const timestamp = '2026-05-24T10:00:00.000Z';

function reviewPacket(
  overrides: Partial<StoryCompletionReviewPacket> = {},
): StoryCompletionReviewPacket {
  return storyCompletionReviewPacketSchema.parse({
    version: 1,
    id: 'review-1',
    status: 'pending',
    projectId: 'story-project-1',
    sessionId: 'scene-1',
    createdAt: timestamp,
    updatedAt: timestamp,
    completedAt: timestamp,
    source: {
      lastMessageId: 'assistant-1',
      stateSnapshotId: 'snapshot-1',
      summaryId: null,
    },
    sceneSummary: {
      text: 'Старая сводка сцены.',
      decision: 'approved',
    },
    memoryPromotions: [
      memoryPromotion({
        id: 'memory-1',
        content: 'Анна помнит обещание.',
        type: 'session-state',
      }),
      memoryPromotion({
        id: 'memory-2',
        content: 'Герой избегает кухни.',
        decision: 'rejected',
      }),
    ],
    canonEvents: [
      {
        id: 'canon-1',
        sourceEventId: 'event-1',
        summary: 'Анна оставила записку.',
        storyTime: 'утро',
        sceneKey: 'Кухня',
        entityLinks: [{ entityId: 'character-anna', role: 'actor' }],
        decision: 'approved',
      },
    ],
    patchNotes: [
      {
        id: 'patch-1',
        summary: 'Лор: записка была написана заранее.',
        decision: 'rejected',
      },
    ],
    applied: {
      memoryItemIds: [],
      storyEventIds: [],
    },
    ...overrides,
  });
}

function memoryPromotion(
  overrides: Partial<StoryCompletionMemoryPromotion> = {},
): StoryCompletionMemoryPromotion {
  return {
    id: 'memory-1',
    source: 'manual',
    content: 'Анна помнит обещание.',
    type: 'project-state',
    priority: 1,
    pinned: false,
    confidence: 0.8,
    subject: {
      kind: 'character',
      entityId: 'character-anna',
      label: 'Анна',
      refSlug: 'CH_ANNA_1',
    },
    decision: 'approved',
    ...overrides,
  };
}

function applyInput(
  overrides: Partial<StoryCompletionReviewApplyInput> = {},
): StoryCompletionReviewApplyInput {
  return {
    projectId: 'story-project-1',
    sessionId: 'scene-1',
    reviewId: 'review-1',
    memoryPromotions: [],
    canonEvents: [],
    patchNotes: [],
    ...overrides,
  };
}

describe('story scene completion review merge', () => {
  it('merges selected review edits while preserving untouched proposals', () => {
    const merged = mergeStoryCompletionReview(
      reviewPacket(),
      applyInput({
        sceneSummary: {
          text: 'Анна и герой договорились встретиться позже.',
          decision: 'approved',
        },
        memoryPromotions: [
          {
            id: 'memory-1',
            decision: 'approved',
            content: 'Анна теперь доверяет герою чуть больше.',
            type: 'project-state',
            priority: 3,
            pinned: true,
          },
        ],
        canonEvents: [
          {
            id: 'canon-1',
            decision: 'rejected',
            summary: 'Анна решила не оставлять записку.',
            storyTime: null,
            sceneKey: null,
            entityLinks: [],
          },
        ],
        patchNotes: [
          {
            id: 'patch-1',
            decision: 'approved',
            summary: 'Лор: записка была написана до рассвета.',
          },
        ],
      }),
    );

    expect(merged.sceneSummary.text).toBe('Анна и герой договорились встретиться позже.');
    expect(merged.memoryPromotions).toEqual([
      expect.objectContaining({
        id: 'memory-1',
        content: 'Анна теперь доверяет герою чуть больше.',
        priority: 3,
        pinned: true,
        decision: 'approved',
      }),
      expect.objectContaining({
        id: 'memory-2',
        content: 'Герой избегает кухни.',
        decision: 'rejected',
      }),
    ]);
    expect(merged.canonEvents[0]).toMatchObject({
      id: 'canon-1',
      decision: 'rejected',
      summary: 'Анна решила не оставлять записку.',
      storyTime: null,
      sceneKey: null,
      entityLinks: [],
    });
    expect(merged.patchNotes[0]).toMatchObject({
      id: 'patch-1',
      decision: 'approved',
      summary: 'Лор: записка была написана до рассвета.',
    });
  });

  it('rejects apply input that references unknown review item ids', () => {
    expect(() =>
      mergeStoryCompletionReview(
        reviewPacket(),
        applyInput({
          memoryPromotions: [{ id: 'missing-memory', decision: 'approved' }],
        }),
      ),
    ).toThrow('Unknown completion memory promotion: missing-memory.');
  });

  it('maps session-scoped memory promotions to project memory on persistence', () => {
    expect(toProjectCompletionMemoryType('session-state')).toBe('project-state');
    expect(toProjectCompletionMemoryType('fact')).toBe('fact');
    expect(toProjectCompletionMemoryType('project-state')).toBe('project-state');
  });
});
