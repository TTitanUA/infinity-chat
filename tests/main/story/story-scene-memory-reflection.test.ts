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
    // Ф2a (00plans/story-h-gripes-plan.md, H-B, п.3): пара «текущий факт → похожая, но другая по
    // сути формулировка» держится на 3+ общих СПЕЦИФИЧНЫХ (не cue/generic) корнях
    // (hasStrongRelatedEvidence), не на одном лишь общем слове «план» — см. соседний тест ниже,
    // где именно такая слабая пара («фонтан→вокзал», раньше проходила через убранную ветку
    // «cue+2 корня») теперь честно создаёт новую запись, а не сливается.
    const reflections = buildStorySceneMemoryReflections({
      existingMemory: [
        memoryItemRow({
          id: 'memory-old-plan',
          content: 'Алина решила спрятать письма деда в старом сундуке на чердаке дома.',
          metadata_json: { subject: alinaSubject },
        }),
      ],
      memoryPromotions: [
        memoryPromotion({
          id: 'promotion-new-plan',
          content:
            'Алина передумала: теперь она решила спрятать письма деда не в сундуке на чердаке, а под половицей в своей комнате.',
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
      // Ф2a (H-B, п.4): билдер теперь производит supersededMemoryItemIds из selectedForSupersede
      // сразу (превью для ревью-UI), а не оставляет его безусловно [].
      supersededMemoryItemIds: ['memory-old-plan'],
    });
    expect(reflections[0]?.result.content).toContain('сундуке');
    expect(reflections[0]?.result.content).toContain('половицей');
  });

  it('does not merge a plan promotion into existing memory that shares only the generic word "план"', () => {
    // Ф2a (H-B, п.1+п.3): «фонтан→вокзал» — раньше склеивалось через ветку «cue+2 корня»
    // (shouldGroupPromotions/hasStrongRelatedEvidence) на общем cue-слове «план», хотя по сути это
    // РАЗНЫЕ детали (место и время). После того как «план» убран из evolutionCueRoots и убрана
    // ветка «cue+2 корня», единственный общий СПЕЦИФИЧНЫЙ корень («фонтан») не дотягивает до
    // hasStrongRelatedEvidence (нужно 2 topic-корня + sim>=0.30 либо 3 topic-корня) — честный
    // create вместо ложного merge, который бы стёр «фонтан» из старой памяти безвозвратно.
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
      relation: 'new',
      action: 'create',
      candidatePromotionIds: ['promotion-new-plan'],
      existingMemory: [],
      supersededMemoryItemIds: [],
    });
  });

  it('does not relate a ferry-schedule fact to an unrelated land-grab fact sharing only "причал"/"земл" (H-B п.3)', () => {
    // Ф2a (00plans/story-h-gripes-plan.md, H-B, п.3): живая пара из аудита прогона 2 — «паром по
    // пятницам» (мирознаемый факт о расписании) ложно связался с «Мыс-Инвест намерена занять
    // земли» через ветку «2 topic-корня БЕЗ floor похожести» (общие корни «причал»+«земл», тексты
    // в остальном о совершенно разном). После planка (2 topic-корня + sim>=0.30 либо 3 корня) пара
    // больше не проходит — честный create, старый факт о пароме не подменяется застройкой.
    const reflections = buildStorySceneMemoryReflections({
      existingMemory: [
        memoryItemRow({
          id: 'memory-ferry',
          content: 'У причала на мысе по пятницам ходит паром до города.',
          metadata_json: { subject: worldSubject() },
        }),
      ],
      memoryPromotions: [
        memoryPromotion({
          id: 'promotion-land-grab',
          content: '«Мыс-Инвест» намерена занять прибрежные земли рядом с причалом под застройку.',
          subject: worldSubject(),
        }),
      ],
    });

    expect(reflections).toHaveLength(1);
    expect(reflections[0]).toMatchObject({
      relation: 'new',
      action: 'create',
      candidatePromotionIds: ['promotion-land-grab'],
      existingMemory: [],
      supersededMemoryItemIds: [],
    });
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
    // Ф2a (00plans/story-h-gripes-plan.md, H-B, п.2): consolidateMemoryPromotions теперь схлопывает
    // не-primary кандидата ТОЛЬКО когда он попарно near-duplicate (0.86) с primary — держим разницу
    // между вариантами МИНИМАЛЬНОЙ (одно слово), иначе кандидаты честно разъедутся по отдельным
    // рефлексиям (см. соседний тест ниже с полноценным дополнительным условием).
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
          content: 'Алина теперь доверяет Артему после честного разговора в поезде.',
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
        content: 'Алина теперь доверяет Артему после честного разговора в поезде.',
        priority: 3,
      }),
    });
  });

  it('does not group promotions that share only one cue word and one incidental topic root (H-B п.1)', () => {
    // Ф2a (00plans/story-h-gripes-plan.md, H-B, п.1): живая пара из аудита прогона 2 —
    // «проявка фотоплёнки» и «шторм/карты» склеились через 4-е OR-условие shouldGroupPromotions
    // (cue с обеих сторон + 1 общий topic-корень, БЕЗ проверки containment). Здесь обе фразы делят
    // cue-слово «реш-» и один случайный topic-корень «берег» (оба у берега, по разным причинам) —
    // при низком containment (2 общих корня из 7-8 в каждом тексте, ~0.29 < 0.6) группировка не
    // должна сработать.
    const reflections = buildStorySceneMemoryReflections({
      existingMemory: [],
      memoryPromotions: [
        memoryPromotion({
          id: 'promotion-film',
          content: 'Марта решила проявить фотоплёнку в темной комнате у берега до заката.',
          subject: alinaSubject,
        }),
        memoryPromotion({
          id: 'promotion-storm',
          content: 'Рыбаки решили укрыть лодки у берега перед штормом и сверились с картами.',
          priority: 2,
          subject: alinaSubject,
        }),
      ],
    });

    expect(reflections).toHaveLength(2);
    const allCandidateIds = reflections.flatMap((reflection) => reflection.candidatePromotionIds);
    expect([...allCandidateIds].sort()).toEqual(['promotion-film', 'promotion-storm']);
  });

  it('does not consolidate promotions sharing a group but not near-duplicate wording (H-B п.2 invariant)', () => {
    // Ф2a (H-B, п.2): аудит прогона 2 — слияние ДВУХ РАЗНЫХ кандидатов потеряло контент («проявка
    // фотоплёнки» пропала, приклеившись к «шторм/карты» под primary-wins). Инвариант: контент
    // кандидата не исчезает без near-dup доказательства — если группа сформировалась (общие корни
    // «причал»+«снести»+«маяка», sharedRoots>=3, containment>=0.75), но кандидаты НЕ near-duplicate
    // по полному тексту (0.86), оба остаются как отдельные create-рефлексии — контент НИ ОДНОГО не
    // теряется.
    const reflections = buildStorySceneMemoryReflections({
      existingMemory: [],
      memoryPromotions: [
        memoryPromotion({
          id: 'promotion-pier-demolish',
          content: 'Осип решил снести старый причал у маяка и продать доски соседям.',
          subject: alinaSubject,
        }),
        memoryPromotion({
          id: 'promotion-pier-repair',
          content: 'Осип передумал сносить причал у маяка и вместо этого начал его чинить.',
          priority: 2,
          subject: alinaSubject,
        }),
      ],
    });

    expect(reflections).toHaveLength(2);
    const allCandidateIds = reflections.flatMap((reflection) => reflection.candidatePromotionIds);
    expect([...allCandidateIds].sort()).toEqual(['promotion-pier-demolish', 'promotion-pier-repair']);
    expect(reflections.map((reflection) => reflection.result.content).sort()).toEqual(
      [
        'Осип передумал сносить причал у маяка и вместо этого начал его чинить.',
        'Осип решил снести старый причал у маяка и продать доски соседям.',
      ].sort(),
    );
  });

  it('consolidates near-duplicate same-topic plan promotions in the same review packet', () => {
    // Ф2a (H-B, п.1+п.2): было «Алина планирует встретиться у фонтана» + «Алина изменила план:
    // вместо фонтана на вокзал» — ДВЕ РАЗНЫЕ детали (место и время), склеенные через общее слово
    // «план» (см. тест «does not merge a plan promotion…» выше). Такая пара теперь честно не
    // группируется (shouldGroupPromotions) — а если бы и сгруппировалась, splitLossyPromotionGroup
    // всё равно не дал бы contentу потеряться (см. «does not consolidate promotions sharing a
    // group…» выше). Consolidation внутри ОДНОГО пакета теперь демонстрируется на действительно
    // near-duplicate паре (различие в одном слове), а не на смысловой «эволюции».
    const reflections = buildStorySceneMemoryReflections({
      existingMemory: [],
      memoryPromotions: [
        memoryPromotion({
          id: 'promotion-plan-original',
          content: 'Осип решил снести старый причал у маяка до конца недели.',
          subject: alinaSubject,
        }),
        memoryPromotion({
          id: 'promotion-plan-changed',
          content: 'Осип решил снести старый причал у маяка до конца этой недели.',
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
        content: 'Осип решил снести старый причал у маяка до конца этой недели.',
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
          content: 'Осип решил снести старый причал у маяка до конца недели.',
          subject: alinaSubject,
        }),
        memoryPromotion({
          id: 'promotion-plan-changed',
          content: 'Осип решил снести старый причал у маяка до конца этой недели.',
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
          content: 'Осип решил снести старый причал у маяка до конца этой недели.',
          priority: 2,
          subject: alinaSubject,
        }),
        memoryPromotion({
          id: 'promotion-plan-original',
          content: 'Осип решил снести старый причал у маяка до конца недели.',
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
          content: 'Алина решила поговорить с Артемом о поездке после ужина в саду.',
          metadata_json: { subject: alinaSubject },
        }),
      ],
      memoryPromotions: [
        memoryPromotion({
          id: 'promotion-alina',
          content:
            'Алина передумала: теперь решила поговорить с Артемом о поездке не после ужина, а на кухне до заката.',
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

// Ф3 (G-C): пост-проход дедупа рефлексий. Баг: 33 рефлексии из 36 промоушенов на завершении 30-ходовой
// сцены, среди них 6-7 почти идентичных group-scoped записей — group-subjectKey строился от label, а
// label зависит от ПОРЯДКА УПОМИНАНИЯ, поэтому «Анна и Борис…» и «Борис с Анной…» никогда не
// встречались в одной MemoryPromotionGroup. Тесты ниже бьют оба фикса: канонический subjectKey по
// составу держателей (закрывает причину для одинакового СОСТАВА участников) и страховочный пост-проход
// dedupeStoryMemoryReflections (закрывает случаи, где состав держателей ПЕРЕСЕКАЕТСЯ, но не совпадает —
// у таких промоушенов разный subjectKey и они физически не могут встретиться в одной группе).
describe('story scene memory reflection deduplication (Ф3 G-C)', () => {
  it('collapses paraphrases of one group thought with different mention order and holder composition into one reflection', () => {
    const reflections = buildStorySceneMemoryReflections({
      existingMemory: [],
      memoryPromotions: [
        memoryPromotion({
          id: 'promotion-trio-order-a',
          content: 'Трое договорились выйти к маяку на рассвете.',
          subject: groupSubject({
            label: 'Анна, Борис и Вера',
            memberEntityIds: ['character-anna', 'character-boris', 'character-vera'],
          }),
        }),
        memoryPromotion({
          id: 'promotion-trio-order-b',
          content: 'К маяку на рассвете трое договорились выйти.',
          subject: groupSubject({
            label: 'Борис, Вера и Анна',
            memberEntityIds: ['character-boris', 'character-vera', 'character-anna'],
          }),
        }),
        memoryPromotion({
          id: 'promotion-trio-subset',
          content: 'На рассвете трое договорились выйти к маяку.',
          subject: groupSubject({
            label: 'Анна и Борис',
            memberEntityIds: ['character-anna', 'character-boris'],
          }),
        }),
      ],
    });

    expect(reflections).toHaveLength(1);
    expect([...reflections[0]!.candidatePromotionIds].sort()).toEqual([
      'promotion-trio-order-a',
      'promotion-trio-order-b',
      'promotion-trio-subset',
    ]);
    expect([...reflections[0]!.subject.memberEntityIds].sort()).toEqual([
      'character-anna',
      'character-boris',
      'character-vera',
    ]);
  });

  it('does not collapse different group facts even when the holder set is identical', () => {
    const sharedSubject = groupSubject();

    const reflections = buildStorySceneMemoryReflections({
      existingMemory: [],
      memoryPromotions: [
        memoryPromotion({
          id: 'promotion-trio-meeting',
          content: 'Трое договорились встретиться у маяка на рассвете.',
          subject: sharedSubject,
        }),
        memoryPromotion({
          id: 'promotion-trio-boat',
          content: 'Трое обсудили, как спрятать лодку от патруля.',
          subject: sharedSubject,
        }),
      ],
    });

    expect(reflections).toHaveLength(2);
    expect(reflections.flatMap((reflection) => reflection.candidatePromotionIds).sort()).toEqual([
      'promotion-trio-boat',
      'promotion-trio-meeting',
    ]);
  });

  it('does not collapse a world-scoped reflection into a character-scoped one even with identical text', () => {
    const reflections = buildStorySceneMemoryReflections({
      existingMemory: [],
      memoryPromotions: [
        memoryPromotion({
          id: 'promotion-world-lighthouse',
          content: 'Маяк на мысу погас на рассвете.',
          subject: worldSubject(),
        }),
        memoryPromotion({
          id: 'promotion-alina-lighthouse',
          content: 'Маяк на мысу погас на рассвете.',
          subject: alinaSubject,
        }),
      ],
    });

    expect(reflections).toHaveLength(2);
  });

  it('does not collapse a world-scoped reflection into a group-scoped one even with identical text (Ф2a H-B риск-тест FM1)', () => {
    // Ф2a (00plans/story-h-gripes-plan.md, H-B, риск): более агрессивный дедуп (п.1-3 ужесточили
    // ложные merge, но dedupeStoryMemoryReflections по-прежнему юнит memberEntityIds выживших дублей)
    // не должен расширить reach через world↔character/group границу — mirознаемое НЕ имеет холдеров,
    // держатели world и group физически не пересекаются (storyMemoryReflectionHoldersOverlap), даже
    // при полностью идентичном тексте с обеих сторон.
    const reflections = buildStorySceneMemoryReflections({
      existingMemory: [],
      memoryPromotions: [
        memoryPromotion({
          id: 'promotion-world-lighthouse-2',
          content: 'Маяк на мысу погас на рассвете, встревожив рыбаков в порту.',
          subject: worldSubject(),
        }),
        memoryPromotion({
          id: 'promotion-group-lighthouse',
          content: 'Маяк на мысу погас на рассвете, встревожив рыбаков в порту.',
          subject: groupSubject(),
        }),
      ],
    });

    expect(reflections).toHaveLength(2);
    const allCandidateIds = reflections.flatMap((reflection) => reflection.candidatePromotionIds);
    expect([...allCandidateIds].sort()).toEqual([
      'promotion-group-lighthouse',
      'promotion-world-lighthouse-2',
    ]);
    expect(reflections.map((reflection) => reflection.subject.kind).sort()).toEqual(['group', 'world']);
  });

  it('collapses two world-scoped reflections with different subject labels but the same near-duplicate fact', () => {
    const reflections = buildStorySceneMemoryReflections({
      existingMemory: [],
      memoryPromotions: [
        memoryPromotion({
          id: 'promotion-world-label-a',
          content: 'Маяк на мысу погас на рассвете.',
          subject: worldSubject({ label: 'мир' }),
        }),
        memoryPromotion({
          id: 'promotion-world-label-b',
          content: 'На рассвете маяк на мысу погас.',
          subject: worldSubject({ label: 'Мир (сцена)' }),
        }),
      ],
    });

    expect(reflections).toHaveLength(1);
    expect([...reflections[0]!.candidatePromotionIds].sort()).toEqual([
      'promotion-world-label-a',
      'promotion-world-label-b',
    ]);
  });

  it('never collapses to zero reflections when memoryPromotions is non-empty', () => {
    const reflections = buildStorySceneMemoryReflections({
      existingMemory: [],
      memoryPromotions: [
        memoryPromotion({
          id: 'promotion-trio-a',
          content: 'Трое договорились выйти к маяку на рассвете.',
          subject: groupSubject({
            memberEntityIds: ['character-anna', 'character-boris', 'character-vera'],
          }),
        }),
        memoryPromotion({
          id: 'promotion-trio-b',
          content: 'К маяку на рассвете трое договорились выйти.',
          subject: groupSubject({
            label: 'Вера, Анна и Борис',
            memberEntityIds: ['character-vera', 'character-anna', 'character-boris'],
          }),
        }),
        memoryPromotion({
          id: 'promotion-trio-c',
          content: 'Выйти к маяку на рассвете трое договорились.',
          subject: groupSubject({
            label: 'Борис и Вера',
            memberEntityIds: ['character-boris', 'character-vera'],
          }),
        }),
        memoryPromotion({
          id: 'promotion-trio-d',
          content: 'На рассвете к маяку трое договорились выйти.',
          subject: groupSubject({
            label: 'Анна и Вера',
            memberEntityIds: ['character-anna', 'character-vera'],
          }),
        }),
      ],
    });

    expect(reflections.length).toBeGreaterThanOrEqual(1);
    const totalCandidateIds = reflections.flatMap((reflection) => reflection.candidatePromotionIds);
    expect([...new Set(totalCandidateIds)].sort()).toEqual([
      'promotion-trio-a',
      'promotion-trio-b',
      'promotion-trio-c',
      'promotion-trio-d',
    ]);
  });
});

function groupSubject(
  overrides: Partial<StoryCompletionMemorySubject> = {},
): StoryCompletionMemorySubject {
  return {
    kind: 'group',
    entityId: null,
    label: 'Анна, Борис и Вера',
    refSlug: null,
    memberEntityIds: ['character-anna', 'character-boris', 'character-vera'],
    ...overrides,
  };
}

function worldSubject(overrides: Partial<StoryCompletionMemorySubject> = {}): StoryCompletionMemorySubject {
  return {
    kind: 'world',
    entityId: null,
    label: 'мир',
    refSlug: null,
    memberEntityIds: [],
    ...overrides,
  };
}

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
