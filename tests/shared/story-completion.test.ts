import { describe, expect, it } from 'vitest';
import {
  storyCompletionCollectionMaxItems,
  storyCompletionGatheringSectionDependencies,
  storyCompletionGatheringSectionIds,
  storyCompletionGatheringSchema,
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

// Посекционный сбор завершения (экран сбора, 00plans/story-completion-gathering-plan.md):
// storyCompletionGatheringSchema — строгая схема персиста settings.story.completionGathering.
describe('story completion gathering schema', () => {
  const gatheringTimestamp = '2026-07-25T00:00:00.000Z';

  function pendingSection() {
    return { status: 'pending' as const, updatedAt: gatheringTimestamp };
  }

  function buildGathering(overrides: Record<string, unknown> = {}) {
    return {
      version: 1 as const,
      id: 'gathering-1',
      startedAt: gatheringTimestamp,
      updatedAt: gatheringTimestamp,
      sourceLastMessageId: 'assistant-1',
      resumePhase: 'playing' as const,
      turnCount: 5,
      sections: {
        'tail-checkpoint': pendingSection(),
        'scene-summary': pendingSection(),
        'canon-events': pendingSection(),
        'canon-facts': pendingSection(),
        storylines: pendingSection(),
        relations: pendingSection(),
        attributes: pendingSection(),
        beliefs: pendingSection(),
        phantoms: pendingSection(),
      },
      partials: {},
      ...overrides,
    };
  }

  it('parses a freshly started gathering with all 9 sections pending and empty partials', () => {
    const parsed = storyCompletionGatheringSchema.parse(buildGathering());

    expect(Object.keys(parsed.sections).sort()).toEqual([...storyCompletionGatheringSectionIds].sort());
    expect(Object.values(parsed.sections).every((section) => section.status === 'pending')).toBe(true);
    expect(parsed.partials).toEqual({});
  });

  it('requires all 9 sections to be present (strict) — omitting one fails', () => {
    const gathering = buildGathering();
    const { phantoms: _phantoms, ...sectionsWithoutPhantoms } = gathering.sections;

    expect(
      storyCompletionGatheringSchema.safeParse({
        ...gathering,
        sections: sectionsWithoutPhantoms,
      }).success,
    ).toBe(false);
  });

  it('rejects an unknown section id (strict sections object)', () => {
    const gathering = buildGathering();

    expect(
      storyCompletionGatheringSchema.safeParse({
        ...gathering,
        sections: { ...gathering.sections, 'unknown-section': pendingSection() },
      }).success,
    ).toBe(false);
  });

  it('rejects an unknown top-level field (strict)', () => {
    expect(
      storyCompletionGatheringSchema.safeParse({
        ...buildGathering(),
        unexpectedField: 'nope',
      }).success,
    ).toBe(false);
  });

  it('accepts every documented section status: pending/done/failed/skipped', () => {
    for (const status of ['pending', 'done', 'failed', 'skipped'] as const) {
      const gathering = buildGathering();

      expect(
        storyCompletionGatheringSchema.safeParse({
          ...gathering,
          sections: { ...gathering.sections, 'scene-summary': { status, updatedAt: gatheringTimestamp } },
        }).success,
      ).toBe(true);
    }
  });

  it("rejects a 'running' status — in-flight progress is client-only, never persisted", () => {
    const gathering = buildGathering();

    expect(
      storyCompletionGatheringSchema.safeParse({
        ...gathering,
        sections: {
          ...gathering.sections,
          'scene-summary': { status: 'running', updatedAt: gatheringTimestamp },
        },
      }).success,
    ).toBe(false);
  });

  it('accepts both resumePhase values (ready/playing) and rejects anything else', () => {
    expect(
      storyCompletionGatheringSchema.safeParse(buildGathering({ resumePhase: 'ready' })).success,
    ).toBe(true);
    expect(
      storyCompletionGatheringSchema.safeParse(buildGathering({ resumePhase: 'playing' })).success,
    ).toBe(true);
    expect(
      storyCompletionGatheringSchema.safeParse(buildGathering({ resumePhase: 'draft' })).success,
    ).toBe(false);
  });

  it('sourceLastMessageId is nullable (a gathering started from the ready phase has no prior turn)', () => {
    const result = storyCompletionGatheringSchema.safeParse(
      buildGathering({ sourceLastMessageId: null }),
    );

    expect(result.success).toBe(true);
    expect(result.success && result.data.sourceLastMessageId).toBeNull();
  });

  it('partials collections are each independently optional', () => {
    const parsed = storyCompletionGatheringSchema.parse(
      buildGathering({
        partials: {
          sceneSummary: 'Итог сцены.',
          canonEvents: [],
        },
      }),
    );

    expect(parsed.partials.sceneSummary).toBe('Итог сцены.');
    expect(parsed.partials.canonEvents).toEqual([]);
    expect(parsed.partials.canonFacts).toBeUndefined();
    expect(parsed.partials.attributeForwards).toBeUndefined();
  });

  it('rejects an unknown partials field (strict)', () => {
    expect(
      storyCompletionGatheringSchema.safeParse({
        ...buildGathering(),
        partials: { unexpectedPartial: 'nope' },
      }).success,
    ).toBe(false);
  });
});

describe('story completion gathering section dependencies', () => {
  it('tail-checkpoint has no dependencies — it is the first section', () => {
    expect(storyCompletionGatheringSectionDependencies['tail-checkpoint']).toEqual([]);
  });

  it('chains canon-facts -> canon-events -> scene-summary -> tail-checkpoint', () => {
    expect(storyCompletionGatheringSectionDependencies['canon-facts']).toEqual(['canon-events']);
    expect(storyCompletionGatheringSectionDependencies['canon-events']).toEqual(['scene-summary']);
    expect(storyCompletionGatheringSectionDependencies['scene-summary']).toEqual(['tail-checkpoint']);
  });

  it('the remaining five codex sections depend only on scene-summary', () => {
    for (const section of ['storylines', 'relations', 'attributes', 'beliefs', 'phantoms'] as const) {
      expect(storyCompletionGatheringSectionDependencies[section]).toEqual(['scene-summary']);
    }
  });

  it('has exactly one dependency entry per documented section id (and no extras)', () => {
    expect(Object.keys(storyCompletionGatheringSectionDependencies).sort()).toEqual(
      [...storyCompletionGatheringSectionIds].sort(),
    );
  });
});
