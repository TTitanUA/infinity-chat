import { describe, expect, it } from 'vitest';
import {
  storyCompletionCollectionMaxItems,
  storyCompletionReviewApplyInputSchema,
  storyCompletionReviewPacketSchema,
} from '@shared/story-completion';

const timestamp = '2026-06-25T00:00:00.000Z';

function buildPacket(promotionCount: number) {
  return {
    version: 1 as const,
    id: 'review-1',
    status: 'pending' as const,
    projectId: 'project-1',
    sessionId: 'session-1',
    createdAt: timestamp,
    updatedAt: timestamp,
    completedAt: timestamp,
    source: { lastMessageId: null, stateSnapshotId: null, summaryId: null },
    sceneSummary: { text: 'Итог сцены.' },
    memoryPromotions: Array.from({ length: promotionCount }, (_, index) => ({
      id: `promotion-${index}`,
      content: `Память ${index}.`,
    })),
    applied: {
      memoryItemIds: [],
      storyEventIds: [],
      storyEntityIds: [],
      storyRelationIds: [],
    },
  };
}

function buildApplyInput(promotionCount: number) {
  return {
    projectId: 'project-1',
    sessionId: 'session-1',
    reviewId: 'review-1',
    memoryPromotions: Array.from({ length: promotionCount }, (_, index) => ({
      id: `promotion-${index}`,
      decision: 'approved' as const,
    })),
  };
}

describe('story completion review codex extraction issues', () => {
  it('defaults codexExtractionIssues to an empty array for already-persisted packets', () => {
    // Пакеты, сохранённые до появления этого поля, не содержат codexExtractionIssues — парсинг
    // должен трактовать это как «проблем с извлечением нет», а не падать ZodError'ом.
    const parsed = storyCompletionReviewPacketSchema.parse(buildPacket(0));

    expect(parsed.codexExtractionIssues).toEqual([]);
  });

  it('accepts explicit skipped/failed codex extraction issues', () => {
    const parsed = storyCompletionReviewPacketSchema.parse({
      ...buildPacket(0),
      codexExtractionIssues: [
        { section: 'canonFacts', status: 'skipped' },
        { section: 'relationChanges', status: 'failed' },
      ],
    });

    expect(parsed.codexExtractionIssues).toEqual([
      { section: 'canonFacts', status: 'skipped' },
      { section: 'relationChanges', status: 'failed' },
    ]);
  });
});

describe('story completion review collection limits', () => {
  it('accepts long scenes whose change plan exceeds the legacy 100-item cap', () => {
    // Сцена на ~58 ходов накопила 113 кандидатов памяти — прежний кап в 100 ронял
    // storyScenes:complete ZodError'ом ещё до показа экрана ревью.
    expect(storyCompletionReviewPacketSchema.safeParse(buildPacket(113)).success).toBe(true);
    expect(
      storyCompletionReviewPacketSchema.safeParse(buildPacket(storyCompletionCollectionMaxItems))
        .success,
    ).toBe(true);
  });

  it('still guards against runaway collections above the raised cap', () => {
    expect(
      storyCompletionReviewPacketSchema.safeParse(
        buildPacket(storyCompletionCollectionMaxItems + 1),
      ).success,
    ).toBe(false);
  });

  it('mirrors the raised cap on the review apply input', () => {
    expect(storyCompletionReviewApplyInputSchema.safeParse(buildApplyInput(113)).success).toBe(true);
    expect(
      storyCompletionReviewApplyInputSchema.safeParse(
        buildApplyInput(storyCompletionCollectionMaxItems + 1),
      ).success,
    ).toBe(false);
  });
});
