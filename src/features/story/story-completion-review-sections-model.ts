import type { StoryCompletionReviewPacket } from '@shared/story-completion';

type CompletionReviewDecision = StoryCompletionReviewPacket['sceneSummary']['decision'];

export type CompletionReviewSectionId =
  | 'scene-summary'
  | 'memory-promotions'
  | 'canon-events'
  | 'canon-facts'
  | 'storylines'
  | 'durable'
  | 'patch-notes';

export type CompletionReviewSectionSummary = {
  readonly id: CompletionReviewSectionId;
  readonly title: string;
  readonly approvedCount: number;
  readonly totalCount: number;
  readonly description: string;
  readonly counterLabel: string;
};

export type CompletionReviewSectionSummaries = readonly CompletionReviewSectionSummary[];

export type CompletionReviewSectionInput = {
  readonly sceneSummary: {
    readonly decision: CompletionReviewDecision;
  };
  readonly memoryPromotions: readonly CompletionReviewDecisionItem[];
  readonly canonEvents: readonly CompletionReviewDecisionItem[];
  readonly canonFacts?: readonly CompletionReviewDecisionItem[];
  readonly storylineUpdates?: readonly CompletionReviewDecisionItem[];
  readonly relationChanges?: readonly CompletionReviewDecisionItem[];
  readonly attributeChanges?: readonly CompletionReviewDecisionItem[];
  readonly beliefChanges?: readonly CompletionReviewDecisionItem[];
  readonly patchNotes: readonly CompletionReviewDecisionItem[];
};

type SectionDefinition = {
  readonly title: string;
  readonly description: string;
};

type CompletionReviewDecisionItem = {
  readonly decision: CompletionReviewDecision;
};

const sectionDefinitions = {
  'scene-summary': {
    title: 'Итог сцены',
    description: 'Краткий итог сцены сохранится как опора для продолжения истории.',
  },
  'memory-promotions': {
    title: 'Память',
    description: 'Одобренные пункты станут долговременной памятью проекта.',
  },
  'canon-events': {
    title: 'Канон',
    description: 'Одобренные события попадут в долговременный канон истории.',
  },
  'canon-facts': {
    title: 'Факты канона',
    description: 'Одобренные факты создадут или обновят записи канона в кодексе истории.',
  },
  storylines: {
    title: 'Сюжетные линии',
    description: 'Одобренные линии создадут или обновят записи сюжетных линий в кодексе истории.',
  },
  durable: {
    title: 'Живой мир',
    description:
      'Одобренные изменения атрибутов, связей и мнений персонажей запишутся в durable-данные мира.',
  },
  'patch-notes': {
    title: 'Patch notes',
    description: 'Patch notes не становятся каноном, но сохраняют объяснение правок.',
  },
} satisfies Record<CompletionReviewSectionId, SectionDefinition>;

export function buildCompletionReviewSections(
  review: CompletionReviewSectionInput,
): CompletionReviewSectionSummaries {
  const sections: CompletionReviewSectionSummary[] = [
    createSection('scene-summary', review.sceneSummary.decision === 'approved' ? 1 : 0, 1),
    createSection(
      'memory-promotions',
      countApprovedItems(review.memoryPromotions),
      review.memoryPromotions.length,
    ),
    createSection(
      'canon-events',
      countApprovedItems(review.canonEvents),
      review.canonEvents.length,
    ),
  ];

  if (review.canonFacts !== undefined) {
    sections.push(
      createSection('canon-facts', countApprovedItems(review.canonFacts), review.canonFacts.length),
    );
  }

  if (review.storylineUpdates !== undefined) {
    sections.push(
      createSection(
        'storylines',
        countApprovedItems(review.storylineUpdates),
        review.storylineUpdates.length,
      ),
    );
  }

  const durableItems = collectDurableItems(review);

  if (durableItems.length > 0) {
    sections.push(createSection('durable', countApprovedItems(durableItems), durableItems.length));
  }

  sections.push(
    createSection('patch-notes', countApprovedItems(review.patchNotes), review.patchNotes.length),
  );

  return sections;
}

export function countApprovedCompletionReviewItems(review: CompletionReviewSectionInput): number {
  return (
    (review.sceneSummary.decision === 'approved' ? 1 : 0) +
    countApprovedItems(review.memoryPromotions) +
    countApprovedItems(review.canonEvents) +
    countApprovedItems(review.canonFacts ?? []) +
    countApprovedItems(review.storylineUpdates ?? []) +
    countApprovedItems(collectDurableItems(review)) +
    countApprovedItems(review.patchNotes)
  );
}

function collectDurableItems(
  review: CompletionReviewSectionInput,
): readonly CompletionReviewDecisionItem[] {
  return [
    ...(review.relationChanges ?? []),
    ...(review.attributeChanges ?? []),
    ...(review.beliefChanges ?? []),
  ];
}

function createSection(
  id: CompletionReviewSectionId,
  approvedCount: number,
  totalCount: number,
): CompletionReviewSectionSummary {
  const definition = sectionDefinitions[id];

  return {
    id,
    title: definition.title,
    approvedCount,
    totalCount,
    description: definition.description,
    counterLabel: `${definition.title}: ${approvedCount}/${totalCount} выбрано`,
  };
}

function countApprovedItems(items: readonly CompletionReviewDecisionItem[]): number {
  return items.filter((item) => item.decision === 'approved').length;
}
