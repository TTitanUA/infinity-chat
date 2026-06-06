import type { StorySubjectiveProposalDraft } from './story-subjective-proposal-extractor';
import {
  CURRENT_THOUGHT_INACTIVE_LIFECYCLE_VALUES,
  readCurrentThoughtLifecycle,
} from './story-current-thought-lifecycle';
import {
  storySubjectiveSourceValues,
  type StorySubjectiveKind,
  type StorySubjectiveSource,
} from '@shared/story-subjective';

export const STORY_SUBJECTIVE_PROPOSAL_GENERATED_CAP = 12;
export const STORY_SUBJECTIVE_PROPOSAL_EXTRACTOR_CONFIDENCE_MIN = 0.6;
export const STORY_SUBJECTIVE_PROPOSAL_CURRENT_THOUGHT_CLEAR_CONFIDENCE_MIN = 0.5;
export const STORY_SUBJECTIVE_PROPOSAL_IMAGE_INTENT_CONFIDENCE_MIN = 0.6;
export const STORY_SUBJECTIVE_PROPOSAL_IMAGE_POISE_CONFIDENCE_MIN = 0.52;

const currentThoughtInactiveLifecycleValueSet = new Set<string>(
  CURRENT_THOUGHT_INACTIVE_LIFECYCLE_VALUES,
);

export type StorySubjectiveProposalQualitySummary = {
  readonly input: number;
  readonly kept: number;
  readonly suppressed: {
    readonly confidence: number;
    readonly weak: number;
    readonly cap: number;
  };
  readonly bySource: Readonly<Record<StorySubjectiveSource, number>>;
  readonly byKind: Partial<Record<StorySubjectiveKind, number>>;
};

type DraftWithOptionalSource = StorySubjectiveProposalDraft & {
  readonly source?: unknown;
};

type MutableStorySubjectiveProposalQualitySummary = {
  input: number;
  kept: number;
  suppressed: {
    confidence: number;
    weak: number;
    cap: number;
  };
  bySource: Record<StorySubjectiveSource, number>;
  byKind: Partial<Record<StorySubjectiveKind, number>>;
};

export function applyStorySubjectiveProposalQualityPolicy(
  drafts: readonly StorySubjectiveProposalDraft[],
): {
  readonly drafts: StorySubjectiveProposalDraft[];
  readonly quality: StorySubjectiveProposalQualitySummary;
} {
  const quality = createMutableStorySubjectiveProposalQualitySummary(drafts.length);
  let keptGeneratedCount = 0;
  const keptDrafts: StorySubjectiveProposalDraft[] = [];

  for (const draft of drafts) {
    const source = readDraftSource(draft);
    quality.bySource[source] += 1;
    quality.byKind[draft.kind] = (quality.byKind[draft.kind] ?? 0) + 1;

    if (isProtectedDraft(draft, source)) {
      keptDrafts.push(draft);
      continue;
    }

    if (draft.proposedValue.confidence < resolveConfidenceMinimum(draft, source)) {
      quality.suppressed.confidence += 1;
      continue;
    }

    if (isWeakGeneratedDraft(draft)) {
      quality.suppressed.weak += 1;
      continue;
    }

    if (keptGeneratedCount >= STORY_SUBJECTIVE_PROPOSAL_GENERATED_CAP) {
      quality.suppressed.cap += 1;
      continue;
    }

    keptGeneratedCount += 1;
    keptDrafts.push(draft);
  }

  return {
    drafts: keptDrafts,
    quality: {
      ...quality,
      kept: keptDrafts.length,
    },
  };
}

export function createEmptyStorySubjectiveProposalQualitySummary(
  input = 0,
): StorySubjectiveProposalQualitySummary {
  return createMutableStorySubjectiveProposalQualitySummary(input);
}

function createMutableStorySubjectiveProposalQualitySummary(
  input = 0,
): MutableStorySubjectiveProposalQualitySummary {
  return {
    input,
    kept: 0,
    suppressed: {
      confidence: 0,
      weak: 0,
      cap: 0,
    },
    bySource: {
      manual: 0,
      agent: 0,
      extractor: 0,
      system: 0,
    },
    byKind: {},
  };
}

function readDraftSource(draft: StorySubjectiveProposalDraft): StorySubjectiveSource {
  const source = (draft as DraftWithOptionalSource).source;

  if (
    typeof source === 'string' &&
    storySubjectiveSourceValues.includes(source as StorySubjectiveSource)
  ) {
    return source as StorySubjectiveSource;
  }

  return 'extractor';
}

function isProtectedDraft(
  draft: StorySubjectiveProposalDraft,
  source: StorySubjectiveSource,
): boolean {
  return source === 'manual' || (source === 'agent' && readDetailsSource(draft) === 'psycheSignal');
}

function resolveConfidenceMinimum(
  draft: StorySubjectiveProposalDraft,
  source: StorySubjectiveSource,
): number {
  if (isCurrentThoughtInactiveLifecycleDraft(draft)) {
    return STORY_SUBJECTIVE_PROPOSAL_CURRENT_THOUGHT_CLEAR_CONFIDENCE_MIN;
  }

  const detailsSource = readDetailsSource(draft);

  if (source === 'extractor') {
    return STORY_SUBJECTIVE_PROPOSAL_EXTRACTOR_CONFIDENCE_MIN;
  }

  if (detailsSource === 'imageIntent') {
    return STORY_SUBJECTIVE_PROPOSAL_IMAGE_INTENT_CONFIDENCE_MIN;
  }

  if (detailsSource === 'imagePoise') {
    return STORY_SUBJECTIVE_PROPOSAL_IMAGE_POISE_CONFIDENCE_MIN;
  }

  return STORY_SUBJECTIVE_PROPOSAL_EXTRACTOR_CONFIDENCE_MIN;
}

function isWeakGeneratedDraft(draft: StorySubjectiveProposalDraft): boolean {
  if (isCurrentThoughtInactiveLifecycleDraft(draft)) {
    return false;
  }

  return draft.proposedValue.evidence.length === 0 || hasWeakSummary(draft.proposedValue.summary);
}

function isCurrentThoughtInactiveLifecycleDraft(draft: StorySubjectiveProposalDraft): boolean {
  if (draft.kind !== 'currentThought') {
    return false;
  }

  const lifecycle = readCurrentThoughtLifecycle(draft.proposedValue);

  return lifecycle !== null && currentThoughtInactiveLifecycleValueSet.has(lifecycle);
}

function readDetailsSource(draft: StorySubjectiveProposalDraft): string | null {
  const source = draft.proposedValue.details.source;

  return typeof source === 'string' ? source : null;
}

function hasWeakSummary(summary: string): boolean {
  const normalized = normalizeSummary(summary);

  return (
    normalized.length < 12 ||
    WEAK_SUMMARY_VALUES.has(normalized) ||
    /^something (changed|shifted|happened)$/u.test(normalized) ||
    /^(unknown|unclear|generic|unspecified) (change|shift|feeling|thought)$/u.test(normalized)
  );
}

function normalizeSummary(summary: string): string {
  return summary
    .trim()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .toLocaleLowerCase();
}

const WEAK_SUMMARY_VALUES = new Set([
  'changed',
  'updated',
  'shifted',
  'same',
  'none',
  'n/a',
  'unknown',
  'unclear',
  'something changed',
  'something shifted',
  'something happened',
  'feels something',
  'thinks something',
]);
