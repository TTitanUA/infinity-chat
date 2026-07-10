import { describe, expect, it } from 'vitest';
import {
  storyCompletionCollectionMaxItems,
  storyCompletionPhantomChangeResultSchema,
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

  // Ф1 (00plans/story-stress-gripes-plan.md, G-E): аддитивное расширение — новая section 'canonEvents',
  // новый status 'truncated' и опциональный droppedCount для видимости среза адаптивного капа.
  it('Ф1: accepts a truncated canonEvents issue with droppedCount', () => {
    const parsed = storyCompletionReviewPacketSchema.parse({
      ...buildPacket(0),
      codexExtractionIssues: [{ section: 'canonEvents', status: 'truncated', droppedCount: 3 }],
    });

    expect(parsed.codexExtractionIssues).toEqual([
      { section: 'canonEvents', status: 'truncated', droppedCount: 3 },
    ]);
  });

  it('Ф1: droppedCount stays optional — old-shaped issues without it still parse', () => {
    const parsed = storyCompletionReviewPacketSchema.parse({
      ...buildPacket(0),
      codexExtractionIssues: [{ section: 'canonEvents', status: 'truncated' }],
    });

    expect(parsed.codexExtractionIssues).toEqual([{ section: 'canonEvents', status: 'truncated' }]);
  });

  // Ф4 (00plans/story-stress-gripes-plan.md, G-B): аддитивное расширение — новый status 'all-rejected'
  // для canonFacts (сырых кандидатов было >0, но ни один не выжил схема-парс/пост-дедуп). Back-compat:
  // старый пакет с прежними section/status-значениями (первый it выше) парсится как раньше.
  it('Ф4: accepts an all-rejected canonFacts issue', () => {
    const parsed = storyCompletionReviewPacketSchema.parse({
      ...buildPacket(0),
      codexExtractionIssues: [{ section: 'canonFacts', status: 'all-rejected' }],
    });

    expect(parsed.codexExtractionIssues).toEqual([{ section: 'canonFacts', status: 'all-rejected' }]);
  });
});

describe('story completion review — снос patch notes (Fix 12, data-safety)', () => {
  it('снимает легаси-ключ patchNotes у старых сохранённых ревью, не падая strict-парсом', () => {
    // Завершённые до Fix 12 сцены хранят completionReview.patchNotes:[] в settings.story. Пакет-схема
    // .strict(), поэтому без data-safe снятия ключа парс старого ревью упал бы ZodError'ом
    // «Unrecognized key patchNotes» на загрузке (sessions:get / complete). Preprocess должен снять ключ.
    const legacy = {
      ...buildPacket(1),
      patchNotes: [{ id: 'patch-note-1', summary: 'Лор: записка написана заранее.', decision: 'approved' }],
    };

    const result = storyCompletionReviewPacketSchema.safeParse(legacy);

    expect(result.success).toBe(true);
    expect(result.success && 'patchNotes' in result.data).toBe(false);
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

describe('story completion phantom change result — proposition phantoms', () => {
  it('parses a proposition phantom with no target/attributeKey and defaults subjectKind', () => {
    // Убеждение о ПРИЧИНЕ/ФАКТЕ события — не о персонаже-цели и не об атрибуте.
    const parsed = storyCompletionPhantomChangeResultSchema.parse({
      holderEntityId: 'character-timur',
      holderLabel: 'Тимур',
      subjectKind: 'proposition',
      summary: 'Тимур верит, что причина крушения — бракованная линза.',
    });

    expect(parsed).toMatchObject({
      subjectKind: 'proposition',
      targetEntityId: null,
      targetLabel: '',
      attributeKey: '',
      truthValue: '',
    });
  });

  it('still parses an old attribute-shaped result and defaults subjectKind to attribute', () => {
    // Пакет, сохранённый до появления subjectKind, — должен парситься как раньше.
    const parsed = storyCompletionPhantomChangeResultSchema.parse({
      holderEntityId: 'character-anna',
      holderLabel: 'Анна',
      targetEntityId: 'character-ben',
      targetLabel: 'Бен',
      attributeKey: 'возраст',
      summary: 'Анна думает, что Бену под пятьдесят.',
    });

    expect(parsed).toMatchObject({
      subjectKind: 'attribute',
      targetEntityId: 'character-ben',
      targetLabel: 'Бен',
      attributeKey: 'возраст',
    });
  });

  it('rejects a proposition-shaped result missing the required holder fields', () => {
    expect(
      storyCompletionPhantomChangeResultSchema.safeParse({
        subjectKind: 'proposition',
        summary: 'Без держателя это не фантом.',
      }).success,
    ).toBe(false);
  });
});
