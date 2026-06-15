import type { StoryCompletionReviewPacket } from '@shared/story-completion';

export type CompletionReviewReadOnlyEntry = {
  readonly id: string;
  readonly primary: string;
  readonly secondary: string | null;
  readonly meta: readonly string[];
};

export type CompletionReviewReadOnlySection = {
  readonly id: 'memory' | 'canon-events' | 'canon-facts' | 'storylines' | 'patch-notes';
  readonly title: string;
  readonly entries: readonly CompletionReviewReadOnlyEntry[];
};

export type CompletionReviewReadOnlyView = {
  readonly sceneSummary: string;
  readonly sceneSummaryApplied: boolean;
  readonly appliedAt: string | null;
  readonly sections: readonly CompletionReviewReadOnlySection[];
};

/**
 * Derives a read-only view of an applied completion review: the final scene
 * summary plus the durable items that the player approved. Rejected, skipped
 * and reject-action entries are dropped because they never reached the codex or
 * memory. Empty sections are omitted so the view stays focused on what landed.
 */
export function buildCompletionReviewReadOnlyView(
  review: StoryCompletionReviewPacket,
): CompletionReviewReadOnlyView {
  const sections: CompletionReviewReadOnlySection[] = [];

  const memoryEntries: CompletionReviewReadOnlyEntry[] = [
    ...review.memoryReflections
      .filter((item) => item.decision === 'approved' && item.action !== 'reject')
      .map((item) => ({
        id: item.id,
        primary: item.result.content,
        secondary: item.subject.label,
        meta: [] as readonly string[],
      })),
    ...review.memoryPromotions
      .filter((item) => item.decision === 'approved')
      .map((item) => ({
        id: item.id,
        primary: item.content,
        secondary: item.subject.label,
        meta: [] as readonly string[],
      })),
  ];

  if (memoryEntries.length > 0) {
    sections.push({ id: 'memory', title: 'Память', entries: memoryEntries });
  }

  const canonEventEntries: CompletionReviewReadOnlyEntry[] = review.canonEvents
    .filter((item) => item.decision === 'approved')
    .map((item) => ({
      id: item.id,
      primary: item.summary,
      secondary: joinDetails([item.storyTime ?? null, item.sceneKey ?? null]),
      meta: [] as readonly string[],
    }));

  if (canonEventEntries.length > 0) {
    sections.push({ id: 'canon-events', title: 'Канон', entries: canonEventEntries });
  }

  const canonFactEntries: CompletionReviewReadOnlyEntry[] = review.canonFacts
    .filter((item) => item.decision === 'approved' && item.action !== 'skip')
    .map((item) => ({
      id: item.id,
      primary: item.result.name || item.result.label,
      secondary: item.result.fact || item.result.summary || null,
      meta: item.result.status ? [item.result.status] : [],
    }));

  if (canonFactEntries.length > 0) {
    sections.push({ id: 'canon-facts', title: 'Факты канона', entries: canonFactEntries });
  }

  const storylineEntries: CompletionReviewReadOnlyEntry[] = review.storylineUpdates
    .filter((item) => item.decision === 'approved' && item.action !== 'skip')
    .map((item) => ({
      id: item.id,
      primary: item.result.name || item.result.label,
      secondary: item.result.summary || item.result.dramatic_question || null,
      meta: item.result.state ? [item.result.state] : [],
    }));

  if (storylineEntries.length > 0) {
    sections.push({ id: 'storylines', title: 'Сюжетные линии', entries: storylineEntries });
  }

  const patchNoteEntries: CompletionReviewReadOnlyEntry[] = review.patchNotes
    .filter((item) => item.decision === 'approved')
    .map((item) => ({
      id: item.id,
      primary: item.summary,
      secondary: null,
      meta: [] as readonly string[],
    }));

  if (patchNoteEntries.length > 0) {
    sections.push({ id: 'patch-notes', title: 'Patch notes', entries: patchNoteEntries });
  }

  return {
    sceneSummary: review.sceneSummary.text,
    sceneSummaryApplied: review.sceneSummary.appliedStoryEventId !== undefined,
    appliedAt: review.appliedAt ?? null,
    sections,
  };
}

function joinDetails(values: readonly (string | null)[]): string | null {
  const parts = values.map((value) => value?.trim()).filter((value): value is string => Boolean(value));

  return parts.length > 0 ? parts.join(' · ') : null;
}
