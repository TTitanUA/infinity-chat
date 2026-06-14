// @vitest-environment node

import { describe, expect, it } from 'vitest';
import type { MemoryItemRow } from '@main/db/schema';
import { buildStorySceneMemoryReflections } from '@main/story/story-scene-memory-reflection';
import type {
  StoryCompletionMemoryPromotion,
  StoryCompletionMemorySubject,
} from '@shared/story-completion';

const timestamp = '2026-05-24T10:00:00.000Z';

const alinaSubject: StoryCompletionMemorySubject = {
  kind: 'character',
  entityId: 'character-alina',
  label: 'Алина',
  refSlug: 'CH_ALINA_1',
};

const artemSubject: StoryCompletionMemorySubject = {
  kind: 'character',
  entityId: 'character-artem',
  label: 'Артем',
  refSlug: 'CH_ARTEM_1',
};

const artemAndAlinaSubject: StoryCompletionMemorySubject = {
  kind: 'group',
  entityId: null,
  label: 'Артем и Алина',
  refSlug: null,
};

describe('story scene memory reflection builder', () => {
  it('creates one evolution merge reflection for an old Alina plan and a changed Alina plan', () => {
    const reflections = buildStorySceneMemoryReflections({
      existingMemory: [
        memoryItemRow({
          id: 'memory-old-plan',
          content: 'Алина планирует встретиться с Артемом у фонтана вечером.',
          metadata_json: { subject: alinaSubject },
        }),
      ],
      memoryPromotions: [
        memoryPromotion({
          id: 'promotion-new-plan',
          content: 'Алина изменила план: вместо фонтана она поедет на вокзал утром.',
          subject: alinaSubject,
        }),
      ],
    });

    expect(reflections).toHaveLength(1);
    expect(reflections[0]).toMatchObject({
      subject: alinaSubject,
      relation: 'evolution',
      action: 'merge',
      candidatePromotionIds: ['promotion-new-plan'],
      existingMemory: [
        expect.objectContaining({
          id: 'memory-old-plan',
          selectedForSupersede: true,
        }),
      ],
    });
    expect(reflections[0]?.result.content).toContain('фонтана');
    expect(reflections[0]?.result.content).toContain('вокзал');
  });

  it('rejects a near-identical candidate as a duplicate', () => {
    const reflections = buildStorySceneMemoryReflections({
      existingMemory: [
        memoryItemRow({
          id: 'memory-key',
          content: 'Алина хранит ключ в синей коробке.',
          metadata_json: { storyMemorySubject: alinaSubject },
        }),
      ],
      memoryPromotions: [
        memoryPromotion({
          id: 'promotion-key-repeat',
          content: 'Алина хранит ключ в синей коробке.',
          subject: alinaSubject,
        }),
      ],
    });

    expect(reflections).toHaveLength(1);
    expect(reflections[0]).toMatchObject({
      relation: 'duplicate',
      action: 'reject',
      candidatePromotionIds: ['promotion-key-repeat'],
      existingMemory: [
        expect.objectContaining({
          id: 'memory-key',
          selectedForSupersede: false,
        }),
      ],
    });
  });

  it('creates a new reflection when there is no related existing memory', () => {
    const reflections = buildStorySceneMemoryReflections({
      existingMemory: [],
      memoryPromotions: [
        memoryPromotion({
          id: 'promotion-new',
          content: 'Алина теперь проверяет расписание поездов перед каждым отъездом.',
          subject: alinaSubject,
        }),
      ],
    });

    expect(reflections).toHaveLength(1);
    expect(reflections[0]).toMatchObject({
      subject: alinaSubject,
      relation: 'new',
      action: 'create',
      existingMemory: [],
      candidatePromotionIds: ['promotion-new'],
      result: expect.objectContaining({
        content: 'Алина теперь проверяет расписание поездов перед каждым отъездом.',
      }),
    });
  });

  it('consolidates duplicate same-subject promotions in the same review packet', () => {
    const reflections = buildStorySceneMemoryReflections({
      existingMemory: [],
      memoryPromotions: [
        memoryPromotion({
          id: 'promotion-trust-short',
          content: 'Алина теперь доверяет Артему после разговора в поезде.',
          subject: alinaSubject,
        }),
        memoryPromotion({
          id: 'promotion-trust-specific',
          content:
            'Алина теперь доверяет Артему после разговора в поезде, но просит подтверждать обещания делом.',
          priority: 3,
          subject: alinaSubject,
        }),
      ],
    });

    expect(reflections).toHaveLength(1);
    expect(reflections[0]).toMatchObject({
      subject: alinaSubject,
      relation: 'new',
      action: 'create',
      existingMemory: [],
      candidatePromotionIds: ['promotion-trust-short', 'promotion-trust-specific'],
      result: expect.objectContaining({
        content:
          'Алина теперь доверяет Артему после разговора в поезде, но просит подтверждать обещания делом.',
        priority: 3,
      }),
    });
  });

  it('consolidates evolving same-topic plan promotions in the same review packet', () => {
    const reflections = buildStorySceneMemoryReflections({
      existingMemory: [],
      memoryPromotions: [
        memoryPromotion({
          id: 'promotion-plan-original',
          content: 'Алина планирует встретиться с Артемом у фонтана вечером.',
          subject: alinaSubject,
        }),
        memoryPromotion({
          id: 'promotion-plan-changed',
          content: 'Алина изменила план: вместо фонтана она поедет на вокзал утром.',
          priority: 2,
          subject: alinaSubject,
        }),
      ],
    });

    expect(reflections).toHaveLength(1);
    expect(reflections[0]).toMatchObject({
      subject: alinaSubject,
      relation: 'new',
      action: 'create',
      existingMemory: [],
      candidatePromotionIds: ['promotion-plan-original', 'promotion-plan-changed'],
      result: expect.objectContaining({
        content: 'Алина изменила план: вместо фонтана она поедет на вокзал утром.',
        priority: 2,
      }),
    });
  });

  it('does not consolidate unrelated buy-plan promotions in the same review packet', () => {
    const reflections = buildStorySceneMemoryReflections({
      existingMemory: [],
      memoryPromotions: [
        memoryPromotion({
          id: 'promotion-buy-dress',
          content: 'Алина планирует купить платье.',
          subject: alinaSubject,
        }),
        memoryPromotion({
          id: 'promotion-buy-ticket',
          content: 'Алина планирует купить билет.',
          subject: alinaSubject,
        }),
      ],
    });

    expect(reflections).toHaveLength(2);
    expect(reflections).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          relation: 'new',
          action: 'create',
          existingMemory: [],
          candidatePromotionIds: ['promotion-buy-dress'],
        }),
        expect.objectContaining({
          relation: 'new',
          action: 'create',
          existingMemory: [],
          candidatePromotionIds: ['promotion-buy-ticket'],
        }),
      ]),
    );
  });

  it('does not match unrelated existing buy-plan memory for supersession', () => {
    const reflections = buildStorySceneMemoryReflections({
      existingMemory: [
        memoryItemRow({
          id: 'memory-buy-dress',
          content: 'Алина планирует купить платье.',
          metadata_json: { subject: alinaSubject },
        }),
      ],
      memoryPromotions: [
        memoryPromotion({
          id: 'promotion-buy-ticket',
          content: 'Алина планирует купить билет.',
          subject: alinaSubject,
        }),
      ],
    });

    expect(reflections).toHaveLength(1);
    expect(reflections[0]).toMatchObject({
      relation: 'new',
      action: 'create',
      existingMemory: [],
      candidatePromotionIds: ['promotion-buy-ticket'],
    });
  });

  it('keeps the reflection id stable when grouped candidate order changes', () => {
    const originalOrder = buildStorySceneMemoryReflections({
      existingMemory: [],
      memoryPromotions: [
        memoryPromotion({
          id: 'promotion-plan-original',
          content: 'Алина планирует встретиться с Артемом у фонтана вечером.',
          subject: alinaSubject,
        }),
        memoryPromotion({
          id: 'promotion-plan-changed',
          content: 'Алина изменила план: вместо фонтана она поедет на вокзал утром.',
          priority: 2,
          subject: alinaSubject,
        }),
      ],
    });
    const reversedOrder = buildStorySceneMemoryReflections({
      existingMemory: [],
      memoryPromotions: [
        memoryPromotion({
          id: 'promotion-plan-changed',
          content: 'Алина изменила план: вместо фонтана она поедет на вокзал утром.',
          priority: 2,
          subject: alinaSubject,
        }),
        memoryPromotion({
          id: 'promotion-plan-original',
          content: 'Алина планирует встретиться с Артемом у фонтана вечером.',
          subject: alinaSubject,
        }),
      ],
    });

    expect(originalOrder).toHaveLength(1);
    expect(reversedOrder).toHaveLength(1);
    expect(originalOrder[0]?.id).toBe(reversedOrder[0]?.id);
  });

  it('keeps same-subject promotions on different topics as separate reflections', () => {
    const reflections = buildStorySceneMemoryReflections({
      existingMemory: [],
      memoryPromotions: [
        memoryPromotion({
          id: 'promotion-alina-key',
          content: 'Алина хранит ключ в синей коробке.',
          subject: alinaSubject,
        }),
        memoryPromotion({
          id: 'promotion-alina-train',
          content: 'Алина проверяет расписание поездов перед каждым отъездом.',
          subject: alinaSubject,
        }),
      ],
    });

    expect(reflections).toHaveLength(2);
    expect(reflections).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          candidatePromotionIds: ['promotion-alina-key'],
        }),
        expect.objectContaining({
          candidatePromotionIds: ['promotion-alina-train'],
        }),
      ]),
    );
  });

  it('ignores existing memory superseded with a string metadata flag', () => {
    const reflections = buildStorySceneMemoryReflections({
      existingMemory: [
        memoryItemRow({
          id: 'memory-superseded-plan',
          content: 'Алина планирует встретиться с Артемом у фонтана вечером.',
          metadata_json: { subject: alinaSubject, superseded: 'true' },
        }),
      ],
      memoryPromotions: [
        memoryPromotion({
          id: 'promotion-new-plan',
          content: 'Алина изменила план: вместо фонтана она поедет на вокзал утром.',
          subject: alinaSubject,
        }),
      ],
    });

    expect(reflections).toEqual([
      expect.objectContaining({
        relation: 'new',
        action: 'create',
        existingMemory: [],
      }),
    ]);
  });

  it('does not merge same-subject memories based on one shared meaningful root', () => {
    const reflections = buildStorySceneMemoryReflections({
      existingMemory: [
        memoryItemRow({
          id: 'memory-alina-suitcase',
          content: 'Алина хранит ключ в чемодане.',
          metadata_json: { subject: alinaSubject },
        }),
      ],
      memoryPromotions: [
        memoryPromotion({
          id: 'promotion-alina-suitcase',
          content: 'Алина купила чемодан на вокзале утром.',
          subject: alinaSubject,
        }),
      ],
    });

    expect(reflections).toHaveLength(1);
    expect(reflections[0]).toMatchObject({
      subject: alinaSubject,
      relation: 'new',
      action: 'create',
      candidatePromotionIds: ['promotion-alina-suitcase'],
      existingMemory: [],
    });
  });

  it('does not merge same-subject memories based on one shared cue root only', () => {
    const reflections = buildStorySceneMemoryReflections({
      existingMemory: [
        memoryItemRow({
          id: 'memory-alina-dress-plan',
          content: 'Алина планирует купить красное платье в субботу.',
          metadata_json: { subject: alinaSubject },
        }),
      ],
      memoryPromotions: [
        memoryPromotion({
          id: 'promotion-alina-workshop-plan',
          content: 'Алина планирует открыть мастерскую у реки.',
          subject: alinaSubject,
        }),
      ],
    });

    expect(reflections).toHaveLength(1);
    expect(reflections[0]).toMatchObject({
      subject: alinaSubject,
      relation: 'new',
      action: 'create',
      candidatePromotionIds: ['promotion-alina-workshop-plan'],
      existingMemory: [],
    });
  });

  it('does not merge short same-subject memories when similarity is only subject plus one cue root', () => {
    const reflections = buildStorySceneMemoryReflections({
      existingMemory: [
        memoryItemRow({
          id: 'memory-alina-trip-plan',
          content: 'Алина планирует поездку.',
          metadata_json: { subject: alinaSubject },
        }),
      ],
      memoryPromotions: [
        memoryPromotion({
          id: 'promotion-alina-dinner-plan',
          content: 'Алина планирует ужин.',
          subject: alinaSubject,
        }),
      ],
    });

    expect(reflections).toHaveLength(1);
    expect(reflections[0]).toMatchObject({
      subject: alinaSubject,
      relation: 'new',
      action: 'create',
      candidatePromotionIds: ['promotion-alina-dinner-plan'],
      existingMemory: [],
    });
  });

  it('does not group promotions for two different character subjects together', () => {
    const reflections = buildStorySceneMemoryReflections({
      existingMemory: [
        memoryItemRow({
          id: 'memory-alina-plan',
          content: 'Алина планирует поговорить с Артемом после ужина.',
          metadata_json: { subject: alinaSubject },
        }),
      ],
      memoryPromotions: [
        memoryPromotion({
          id: 'promotion-alina',
          content: 'Алина уточнила план: разговор с Артемом начнется на кухне.',
          subject: alinaSubject,
        }),
        memoryPromotion({
          id: 'promotion-artem',
          content: 'Артем решил перенести тренировку на утро.',
          subject: artemSubject,
        }),
      ],
    });

    expect(reflections).toHaveLength(2);
    expect(reflections).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          subject: alinaSubject,
          candidatePromotionIds: ['promotion-alina'],
          existingMemory: [expect.objectContaining({ id: 'memory-alina-plan' })],
        }),
        expect.objectContaining({
          subject: artemSubject,
          relation: 'new',
          action: 'create',
          candidatePromotionIds: ['promotion-artem'],
          existingMemory: [],
        }),
      ]),
    );
  });

  it.each([
    {
      content: 'артем и алина договорились ехать на вокзал вместе.',
      promotion: memoryPromotion({
        id: 'promotion-lowercase-alina',
        content: 'Алина теперь поедет на вокзал утром.',
        subject: alinaSubject,
      }),
      subject: alinaSubject,
    },
    {
      content: 'аРтем и аЛина договорились ехать на вокзал вместе.',
      promotion: memoryPromotion({
        id: 'promotion-mixedcase-artem',
        content: 'Артем теперь поедет на вокзал утром.',
        subject: artemSubject,
      }),
      subject: artemSubject,
    },
  ])(
    'does not attach metadata-less coordinated group text "$content" to a solo subject',
    ({ content, promotion, subject }) => {
      const reflections = buildStorySceneMemoryReflections({
        existingMemory: [
          memoryItemRow({
            id: 'memory-lowercase-group-without-metadata',
            content,
            metadata_json: {},
          }),
        ],
        memoryPromotions: [promotion],
      });

      expect(reflections).toHaveLength(1);
      expect(reflections[0]).toMatchObject({
        subject,
        relation: 'new',
        action: 'create',
        candidatePromotionIds: [promotion.id],
        existingMemory: [],
      });
    },
  );

  it('keeps group subject memory separate from a single-character subject', () => {
    const reflections = buildStorySceneMemoryReflections({
      existingMemory: [
        memoryItemRow({
          id: 'memory-alina-alone',
          content: 'Алина планирует проверить билеты перед поездкой.',
          metadata_json: { subject: alinaSubject },
        }),
      ],
      memoryPromotions: [
        memoryPromotion({
          id: 'promotion-group',
          content: 'Артем и Алина договорились ехать на вокзал вместе.',
          subject: artemAndAlinaSubject,
        }),
      ],
    });

    expect(reflections).toHaveLength(1);
    expect(reflections[0]).toMatchObject({
      subject: artemAndAlinaSubject,
      relation: 'new',
      action: 'create',
      candidatePromotionIds: ['promotion-group'],
      existingMemory: [],
    });
  });

  it('does not attach metadata-less group-looking existing memory to a single character subject', () => {
    const reflections = buildStorySceneMemoryReflections({
      existingMemory: [
        memoryItemRow({
          id: 'memory-group-without-metadata',
          content: 'Артем и Алина договорились ехать на вокзал вместе.',
          metadata_json: {},
        }),
      ],
      memoryPromotions: [
        memoryPromotion({
          id: 'promotion-alina-solo',
          content: 'Алина теперь поедет на вокзал утром.',
          subject: alinaSubject,
        }),
      ],
    });

    expect(reflections).toHaveLength(1);
    expect(reflections[0]).toMatchObject({
      subject: alinaSubject,
      relation: 'new',
      action: 'create',
      candidatePromotionIds: ['promotion-alina-solo'],
      existingMemory: [],
    });
    expect(reflections[0]?.existingMemory).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'memory-group-without-metadata',
        }),
      ]),
    );
  });
});

function memoryPromotion(
  overrides: Partial<StoryCompletionMemoryPromotion> = {},
): StoryCompletionMemoryPromotion {
  return {
    id: 'promotion-1',
    source: 'manual',
    content: 'Алина помнит обещание.',
    type: 'project-state',
    priority: 1,
    pinned: false,
    confidence: 0.8,
    subject: alinaSubject,
    decision: 'approved',
    ...overrides,
  };
}

function memoryItemRow(overrides: Partial<MemoryItemRow> = {}): MemoryItemRow {
  return {
    id: 'memory-1',
    scope_type: 'project',
    project_id: 'story-project-1',
    session_id: null,
    type: 'project-state',
    status: 'active',
    priority: 1,
    content: 'Алина помнит обещание.',
    source_type: 'manual',
    source_message_id: null,
    source_file_id: null,
    pinned: false,
    confidence: 0.8,
    metadata_json: {},
    created_at: timestamp,
    updated_at: timestamp,
    ...overrides,
  };
}
