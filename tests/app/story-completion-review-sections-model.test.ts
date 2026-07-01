import {
  type StoryCompletionAttributeChange,
  type StoryCompletionBeliefChange,
  type StoryCompletionCanonFact,
  type StoryCompletionMemoryPromotion,
  type StoryCompletionPhantomChange,
  type StoryCompletionRelationChange,
  type StoryCompletionReviewPacket,
  type StoryCompletionStorylineUpdate,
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
      'canon',
      'storylines',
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
        id: 'canon',
        title: 'Канон',
        approvedCount: 1,
        totalCount: 1,
        description:
          'События канона и факты канона попадут в долговременный канон истории. Пусто — это нормально: канон наполняется в основном из итога сцены, а не по ходам.',
        counterLabel: 'Канон: 1/1 выбрано',
      },
      {
        id: 'storylines',
        title: 'Сюжетные линии',
        approvedCount: 0,
        totalCount: 0,
        description:
          'Одобренные линии создадут или обновят записи сюжетных линий в кодексе истории.',
        counterLabel: 'Сюжетные линии: 0/0 выбрано',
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

  it('folds canon-facts into the combined canon section counter', () => {
    const review = reviewPacket({
      canonFacts: [
        canonFact({ id: 'canon-fact-1', decision: 'approved' }),
        canonFact({ id: 'canon-fact-2', decision: 'rejected' }),
      ],
      storylineUpdates: [storyline({ id: 'storyline-1', decision: 'approved' })],
    });

    const sections = buildCompletionReviewSections(review);
    const canonSection = sections.find((section) => section.id === 'canon');
    const storylinesSection = sections.find((section) => section.id === 'storylines');

    // 1 approved canon-event + 1 approved canon-fact of 2; total 1 event + 2 facts = 3.
    expect(canonSection).toMatchObject({
      title: 'Канон',
      approvedCount: 2,
      totalCount: 3,
      counterLabel: 'Канон: 2/3 выбрано',
    });
    expect(sections.some((section) => section.id === 'canon-facts')).toBe(false);
    expect(storylinesSection).toMatchObject({
      approvedCount: 1,
      totalCount: 1,
      counterLabel: 'Сюжетные линии: 1/1 выбрано',
    });
    expect(countApprovedCompletionReviewItems(review)).toBe(5);
  });

  it('keeps a single canon section even when canon-facts are absent', () => {
    const sections = buildCompletionReviewSections({
      sceneSummary: { decision: 'approved' },
      memoryPromotions: [],
      canonEvents: [],
      patchNotes: [],
    });

    expect(sections.map((section) => section.id)).toEqual([
      'scene-summary',
      'memory-promotions',
      'canon',
      'patch-notes',
    ]);
    expect(sections.find((section) => section.id === 'canon')).toMatchObject({
      approvedCount: 0,
      totalCount: 0,
      counterLabel: 'Канон: 0/0 выбрано',
    });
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

  it('counts phantoms in the durable section total alongside the other three channels', () => {
    const review = reviewPacket({
      relationChanges: [relationChange({ id: 'rel-1', decision: 'rejected' })],
      attributeChanges: [
        attributeChange({ id: 'attr-1' }),
        attributeChange({ id: 'attr-2' }),
      ],
      beliefChanges: [beliefChange({ id: 'belief-1' })],
      phantomChanges: [
        phantomChange({ id: 'phantom-1' }),
        phantomChange({ id: 'phantom-2', decision: 'rejected' }),
      ],
    });

    const durableSection = buildCompletionReviewSections(review).find(
      (section) => section.id === 'durable',
    );

    // 1 relation + 2 attributes + 1 belief + 2 phantoms = 6 total; approved = 2 attr + 1 belief + 1 phantom = 4.
    expect(durableSection).toMatchObject({
      title: 'Живой мир',
      approvedCount: 4,
      totalCount: 6,
      counterLabel: 'Живой мир: 4/6 выбрано',
    });
    // Base packet: 1 scene summary + 1 memory + 1 canon-event approved, plus the 4 durable above.
    expect(countApprovedCompletionReviewItems(review)).toBe(7);
  });

  it('still shows the durable section for a phantom-only review', () => {
    const review = reviewPacket({
      phantomChanges: [phantomChange({ id: 'phantom-only-1' })],
    });

    const sections = buildCompletionReviewSections(review);
    const durableSection = sections.find((section) => section.id === 'durable');

    expect(durableSection).toMatchObject({
      approvedCount: 1,
      totalCount: 1,
      counterLabel: 'Живой мир: 1/1 выбрано',
    });
  });

  it('counts a proposition phantom in the durable/phantom section same as an attribute phantom', () => {
    const review = reviewPacket({
      phantomChanges: [
        phantomChange({ id: 'phantom-attr-1' }),
        propositionPhantomChange({ id: 'phantom-prop-1' }),
        propositionPhantomChange({ id: 'phantom-prop-2', decision: 'rejected' }),
      ],
    });

    const durableSection = buildCompletionReviewSections(review).find(
      (section) => section.id === 'durable',
    );

    // 1 attribute phantom + 2 proposition phantoms (1 approved, 1 rejected) = 3 total, 2 approved.
    expect(durableSection).toMatchObject({
      approvedCount: 2,
      totalCount: 3,
      counterLabel: 'Живой мир: 2/3 выбрано',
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

function canonFact(overrides: Partial<StoryCompletionCanonFact> = {}): StoryCompletionCanonFact {
  return {
    id: 'canon-fact-1',
    relation: 'new',
    action: 'create',
    existingEntity: null,
    result: {
      name: 'Тайник под крыльцом',
      label: 'Тайник под крыльцом',
      summary: '',
      fact: 'Под крыльцом спрятан старый ключ.',
      status: 'принято',
      scope: '',
      source: '',
      implications: '',
      contradictions: '',
    },
    decision: 'approved',
    ...overrides,
  };
}

function storyline(
  overrides: Partial<StoryCompletionStorylineUpdate> = {},
): StoryCompletionStorylineUpdate {
  return {
    id: 'storyline-1',
    relation: 'new',
    action: 'create',
    existingEntity: null,
    result: {
      name: 'Возвращение долга',
      label: 'Возвращение долга',
      summary: '',
      dramatic_question: '',
      engine: '',
      stakes: '',
      entry_point: '',
      beats: '',
      resolution_options: '',
      related_entities: '',
      state: '',
    },
    decision: 'approved',
    ...overrides,
  };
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

function relationChange(
  overrides: { id: string; decision?: 'approved' | 'rejected' },
): StoryCompletionRelationChange {
  return {
    id: overrides.id,
    relation: 'new',
    action: 'create',
    existingRelation: null,
    result: {
      sourceEntityId: 'anna',
      targetEntityId: 'ben',
      sourceLabel: 'Анна',
      targetLabel: 'Бен',
      relationType: 'союзник',
      reachJson: { all: true, holders: [] },
      note: '',
    },
    decision: overrides.decision ?? 'approved',
  };
}

function attributeChange(
  overrides: { id: string; decision?: 'approved' | 'rejected' },
): StoryCompletionAttributeChange {
  return {
    id: overrides.id,
    action: 'update',
    existingAttributeValue: 'спокойная',
    result: {
      entityId: 'anna',
      entityLabel: 'Анна',
      attributeKey: 'mood',
      value: 'встревоженная',
      visibility: 'public',
      note: '',
    },
    decision: overrides.decision ?? 'approved',
  };
}

function beliefChange(
  overrides: { id: string; decision?: 'approved' | 'rejected' },
): StoryCompletionBeliefChange {
  return {
    id: overrides.id,
    action: 'create',
    result: {
      holderEntityId: 'ben',
      holderLabel: 'Бен',
      targetEntityId: 'anna',
      targetLabel: 'Анна',
      kind: 'sentiment',
      stateKey: 'доверие',
      summary: 'Бен доверяет Анне.',
      confidence: 0.7,
      note: '',
    },
    decision: overrides.decision ?? 'approved',
  };
}

function phantomChange(
  overrides: { id: string; decision?: 'approved' | 'rejected' },
): StoryCompletionPhantomChange {
  return {
    id: overrides.id,
    action: 'create',
    result: {
      holderEntityId: 'anna',
      holderLabel: 'Анна',
      targetEntityId: 'ben',
      targetLabel: 'Бен',
      attributeKey: 'роль',
      attributeLabel: '',
      summary: 'Анна уверена, что Бен — простой матрос.',
      confidence: 0.7,
      note: '',
      truthValue: 'капитан',
    },
    decision: overrides.decision ?? 'approved',
  };
}

function propositionPhantomChange(
  overrides: { id: string; decision?: 'approved' | 'rejected' },
): StoryCompletionPhantomChange {
  return {
    id: overrides.id,
    action: 'create',
    result: {
      holderEntityId: 'timur',
      holderLabel: 'Тимур',
      subjectKind: 'proposition',
      targetEntityId: null,
      targetLabel: '',
      attributeKey: '',
      attributeLabel: '',
      summary: 'Тимур верит, что причина крушения — бракованная линза.',
      confidence: 0.6,
      note: '',
      truthValue: '',
    },
    decision: overrides.decision ?? 'approved',
  };
}
