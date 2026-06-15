import {
  storyCompletionReviewPacketSchema,
  type StoryCompletionReviewPacket,
} from '@shared/story-completion';
import { buildCompletionReviewReadOnlyView } from '@features/story/story-completion-review-readonly-model';
import { describe, expect, it } from 'vitest';

const timestamp = '2026-05-24T10:00:00.000Z';

describe('buildCompletionReviewReadOnlyView', () => {
  it('keeps the final summary and only approved durable items', () => {
    const view = buildCompletionReviewReadOnlyView(appliedReview());

    expect(view.sceneSummary).toBe('Анна и герой договорились встретиться позже.');
    expect(view.sceneSummaryApplied).toBe(true);
    expect(view.appliedAt).toBe(timestamp);
    expect(view.sections.map((section) => section.id)).toEqual([
      'memory',
      'canon-events',
      'canon-facts',
      'storylines',
      'patch-notes',
    ]);

    const memory = view.sections.find((section) => section.id === 'memory');
    expect(memory?.entries.map((entry) => entry.primary)).toEqual([
      'Анна осторожно доверяет герою.',
    ]);

    const facts = view.sections.find((section) => section.id === 'canon-facts');
    expect(facts?.entries[0]).toMatchObject({
      primary: 'Тайник под крыльцом',
      secondary: 'Под крыльцом спрятан старый ключ.',
      meta: ['секрет'],
    });
  });

  it('drops rejected and skipped items and omits empty sections', () => {
    const view = buildCompletionReviewReadOnlyView(
      appliedReview({
        memoryReflections: [],
        memoryPromotions: [],
        canonFacts: [],
        storylineUpdates: [],
        patchNotes: [
          {
            id: 'patch-1',
            summary: 'Отклонённый patch note.',
            decision: 'rejected',
          },
        ],
      }),
    );

    expect(view.sections.map((section) => section.id)).toEqual(['canon-events']);
  });

  it('marks the summary as unsaved when it was not applied', () => {
    const view = buildCompletionReviewReadOnlyView(
      appliedReview({
        sceneSummary: {
          text: 'Итог без сохранения.',
          decision: 'rejected',
        },
      }),
    );

    expect(view.sceneSummaryApplied).toBe(false);
  });
});

function appliedReview(
  overrides: Partial<StoryCompletionReviewPacket> = {},
): StoryCompletionReviewPacket {
  return storyCompletionReviewPacketSchema.parse({
    version: 1,
    id: 'review-1',
    status: 'applied',
    appliedAt: timestamp,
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
      appliedStoryEventId: 'event-summary-1',
    },
    memoryPromotions: [],
    memoryReflections: [
      {
        id: 'reflection-1',
        subject: { kind: 'character', entityId: 'anna', label: 'Анна', refSlug: 'CH_ANNA_1' },
        topic: 'Доверие',
        relation: 'new',
        action: 'create',
        existingMemory: [],
        candidatePromotionIds: [],
        result: { content: 'Анна осторожно доверяет герою.', type: 'note', priority: 0 },
        decision: 'approved',
        appliedMemoryItemId: 'memory-1',
      },
      {
        id: 'reflection-2',
        subject: { kind: 'world', entityId: null, label: 'мир', refSlug: null },
        topic: 'Отклонено',
        relation: 'new',
        action: 'reject',
        existingMemory: [],
        candidatePromotionIds: [],
        result: { content: 'Эта рефлексия отклонена.', type: 'note', priority: 0 },
        decision: 'approved',
      },
    ],
    canonEvents: [
      {
        id: 'canon-1',
        sourceEventId: 'event-1',
        summary: 'Анна оставила записку у двери.',
        storyTime: 'утро',
        sceneKey: 'Кухня',
        entityLinks: [],
        decision: 'approved',
        appliedStoryEventId: 'event-canon-1',
      },
    ],
    canonFacts: [
      {
        id: 'canon-fact-1',
        relation: 'new',
        action: 'create',
        existingEntity: null,
        result: {
          name: 'Тайник под крыльцом',
          label: 'Тайник под крыльцом',
          summary: '',
          fact: 'Под крыльцом спрятан старый ключ.',
          status: 'секрет',
          scope: '',
          source: '',
          implications: '',
          contradictions: '',
        },
        decision: 'approved',
        appliedEntityId: 'entity-fact-1',
      },
      {
        id: 'canon-fact-2',
        relation: 'duplicate',
        action: 'skip',
        existingEntity: null,
        result: {
          name: 'Пропущенный факт',
          label: 'Пропущенный факт',
          summary: '',
          fact: 'Этот факт пропущен.',
          status: 'принято',
          scope: '',
          source: '',
          implications: '',
          contradictions: '',
        },
        decision: 'approved',
      },
    ],
    storylineUpdates: [
      {
        id: 'storyline-1',
        relation: 'new',
        action: 'create',
        existingEntity: null,
        result: {
          name: 'Возвращение долга',
          label: 'Возвращение долга',
          summary: 'Герой обещал вернуть долг до зимы.',
          dramatic_question: '',
          engine: '',
          stakes: '',
          entry_point: '',
          beats: '',
          resolution_options: '',
          related_entities: '',
          state: 'active',
        },
        decision: 'approved',
        appliedEntityId: 'entity-storyline-1',
      },
    ],
    patchNotes: [
      {
        id: 'patch-1',
        summary: 'Лор: записка была написана заранее.',
        decision: 'approved',
      },
    ],
    applied: {
      memoryItemIds: ['memory-1'],
      storyEventIds: ['event-summary-1', 'event-canon-1'],
      storyEntityIds: ['entity-fact-1', 'entity-storyline-1'],
    },
    ...overrides,
  });
}
