import type {
  StoryCompletionCodexExtractionIssue,
  StoryCompletionReviewPacket,
} from '@shared/story-completion';

type CompletionReviewDecision = StoryCompletionReviewPacket['sceneSummary']['decision'];

// Русские подписи для баннера «извлечение кодекса не выполнено» (Ф-observability): секция codex-
// экстракции → читаемое название, и статус пропуска/ошибки → короткое пояснение в скобках.
// Ф1 (00plans/story-stress-gripes-plan.md, G-E): аддитивно — секция 'canonEvents' и статус
// 'truncated' (адаптивный кап вех сцены всё равно был превышен, часть событий срезана).
// Ф4 (00plans/story-stress-gripes-plan.md, G-B): аддитивно — статус 'all-rejected' (модель вернула
// сырых канон-фактов, но ни один не выжил схема-парс/пост-дедуп факт-vs-событие/факт-vs-факт).
// Ф2a (00plans/story-h-gripes-plan.md, H-B, п.4): аддитивно — секция 'memoryReflections' и статус
// 'empty-supersede' (merge/replace-рефлексия применилась без единой отметки на замену).
const codexExtractionIssueSectionLabels: Record<
  StoryCompletionCodexExtractionIssue['section'],
  string
> = {
  canonFacts: 'Канон',
  storylineUpdates: 'Сюжетные линии',
  relationChanges: 'Связи',
  attributeChanges: 'Атрибуты',
  beliefChanges: 'Мнения',
  phantomChanges: 'Фантомы',
  canonEvents: 'События канона',
  memoryReflections: 'Рефлексии памяти',
};

const codexExtractionIssueStatusLabels: Record<
  StoryCompletionCodexExtractionIssue['status'],
  string
> = {
  skipped: 'пропущено',
  failed: 'ошибка',
  truncated: 'срезано по капу',
  'all-rejected': 'всё отброшено',
  'empty-supersede': 'без отметки на замену',
};

export function formatCodexExtractionIssues(
  issues: readonly StoryCompletionCodexExtractionIssue[],
): string {
  return issues
    .map(
      (issue) =>
        `${codexExtractionIssueSectionLabels[issue.section]} (${codexExtractionIssueStatusLabels[issue.status]})`,
    )
    .join(', ');
}

export type CompletionReviewSectionId =
  | 'scene-summary'
  | 'memory-promotions'
  | 'canon'
  | 'storylines'
  | 'durable';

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
  readonly phantomChanges?: readonly CompletionReviewDecisionItem[];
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
  canon: {
    title: 'Канон',
    description:
      'События канона и факты канона попадут в долговременный канон истории. Пусто — это нормально: канон наполняется в основном из итога сцены, а не по ходам.',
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
} satisfies Record<CompletionReviewSectionId, SectionDefinition>;

export function buildCompletionReviewSections(
  review: CompletionReviewSectionInput,
): CompletionReviewSectionSummaries {
  const canonFacts = review.canonFacts ?? [];
  const sections: CompletionReviewSectionSummary[] = [
    createSection('scene-summary', review.sceneSummary.decision === 'approved' ? 1 : 0, 1),
    createSection(
      'memory-promotions',
      countApprovedItems(review.memoryPromotions),
      review.memoryPromotions.length,
    ),
    // Merged canon tab: canon-events (passive story_events timeline) + canon-facts (rule-entities)
    // share one "Канон" tab; the counter combines both underlying data sets.
    createSection(
      'canon',
      countApprovedItems(review.canonEvents) + countApprovedItems(canonFacts),
      review.canonEvents.length + canonFacts.length,
    ),
  ];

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

  return sections;
}

export function countApprovedCompletionReviewItems(review: CompletionReviewSectionInput): number {
  return (
    (review.sceneSummary.decision === 'approved' ? 1 : 0) +
    countApprovedItems(review.memoryPromotions) +
    countApprovedItems(review.canonEvents) +
    countApprovedItems(review.canonFacts ?? []) +
    countApprovedItems(review.storylineUpdates ?? []) +
    countApprovedItems(collectDurableItems(review))
  );
}

function collectDurableItems(
  review: CompletionReviewSectionInput,
): readonly CompletionReviewDecisionItem[] {
  return [
    ...(review.relationChanges ?? []),
    ...(review.attributeChanges ?? []),
    ...(review.beliefChanges ?? []),
    ...(review.phantomChanges ?? []),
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
