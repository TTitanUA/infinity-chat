import {
  type StoryCompletionMemoryPromotion,
  type StoryCompletionReviewPacket,
  storyCompletionReviewPacketSchema,
} from '@shared/story-completion';
import {
  buildCompletionReviewSections,
  countApprovedCompletionReviewItems,
  type CompletionReviewSectionId,
  type CompletionReviewSectionSummary,
} from '@features/story/story-completion-review-sections-model';
import { describe, expect, it } from 'vitest';

const timestamp = '2026-05-24T10:00:00.000Z';

describe('story completion review sections model', () => {
  it('builds completion review sections with durable-effect labels and counters', () => {
    const review = reviewPacket();
    const before = JSON.stringify(review);
    const expectedIds = [
      'scene-summary',
      'memory-promotions',
      'canon-events',
      'patch-notes',
    ] satisfies readonly CompletionReviewSectionId[];

    const sections = buildCompletionReviewSections(review);

    expect(sections.map((section) => section.id)).toEqual(expectedIds);
    expect(sections).toEqual([
      {
        id: 'scene-summary',
        title: 'Итог сцены',
        approvedCount: 1,
        totalCount: 1,
        description: 'Краткий итог сцены сохранится как опора для продолжения истории.',
        counterLabel: 'Итог сцены: 1/1 выбрано',
      },
      {
        id: 'memory-promotions',
        title: 'Память',
        approvedCount: 1,
        totalCount: 2,
        description: 'Одобренные пункты станут долговременной памятью проекта.',
        counterLabel: 'Память: 1/2 выбрано',
      },
      {
        id: 'canon-events',
        title: 'Канон',
        approvedCount: 1,
        totalCount: 1,
        description: 'Одобренные события попадут в долговременный канон истории.',
        counterLabel: 'Канон: 1/1 выбрано',
      },
      {
        id: 'patch-notes',
        title: 'Patch notes',
        approvedCount: 0,
        totalCount: 1,
        description: 'Patch notes не становятся каноном, но сохраняют объяснение правок.',
        counterLabel: 'Patch notes: 0/1 выбрано',
      },
    ] satisfies readonly CompletionReviewSectionSummary[]);
    expect(countApprovedCompletionReviewItems(review)).toBe(3);
    expect(JSON.stringify(review)).toBe(before);
  });

  it('counts a rejected scene summary as zero approved items', () => {
    const review = reviewPacket({
      sceneSummary: {
        text: 'Сцена завершилась без устойчивого итога.',
        decision: 'rejected',
      },
    });

    expect(countApprovedCompletionReviewItems(review)).toBe(2);
    expect(buildCompletionReviewSections(review)[0]).toMatchObject({
      id: 'scene-summary',
      approvedCount: 0,
      counterLabel: 'Итог сцены: 0/1 выбрано',
    });
  });
});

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
      text: 'Анна и герой договорились встретиться позже.',
      decision: 'approved',
    },
    memoryPromotions: [
      memoryPromotion({
        id: 'memory-1',
        content: 'Анна теперь осторожно доверяет герою.',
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
        summary: 'Анна оставила записку у двери.',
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
