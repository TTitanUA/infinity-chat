import { describe, expect, it } from 'vitest';
import {
  STORY_SUBJECTIVE_PROPOSAL_GENERATED_CAP,
  applyStorySubjectiveProposalQualityPolicy,
} from '@main/story/story-subjective-proposal-quality-policy';
import type { StorySubjectiveProposalDraft } from '@main/story/story-subjective-proposal-extractor';
import type { StorySubjectiveKind, StorySubjectiveSource } from '@shared/story-subjective';

type Draft = StorySubjectiveProposalDraft & {
  readonly source?: StorySubjectiveSource;
};

function draft(
  overrides: {
    readonly source?: StorySubjectiveSource;
    readonly kind?: StorySubjectiveKind;
    readonly stateKey?: string;
    readonly summary?: string;
    readonly evidence?: string[];
    readonly confidence?: number;
    readonly details?: Record<string, unknown>;
  } = {},
): Draft {
  return {
    holderEntityId: 'hero',
    targetEntityId: overrides.kind === 'currentThought' ? null : 'max',
    kind: overrides.kind ?? 'sentiment',
    stateKey: overrides.stateKey ?? 'default',
    proposedValue: {
      summary: overrides.summary ?? 'Hero trusts Max a little more after the promise.',
      evidence: overrides.evidence ?? ['Max kept the promise in front of Hero.'],
      confidence: overrides.confidence ?? 0.72,
      polarity: 0.3,
      band: null,
      details: overrides.details ?? {},
    },
    rationale: 'Test draft.',
    ...(overrides.source === undefined ? {} : { source: overrides.source }),
  };
}

describe('story subjective proposal quality policy', () => {
  it('keeps low-confidence manual drafts', () => {
    const manual = draft({
      source: 'manual',
      summary: 'changed',
      evidence: [],
      confidence: 0.1,
    });

    const result = applyStorySubjectiveProposalQualityPolicy([manual]);

    expect(result.drafts).toEqual([manual]);
    expect(result.quality).toMatchObject({
      input: 1,
      kept: 1,
      suppressed: { confidence: 0, weak: 0, cap: 0 },
      bySource: { manual: 1, agent: 0, extractor: 0, system: 0 },
      byKind: { sentiment: 1 },
    });
  });

  it('keeps low-confidence agent psyche signal drafts', () => {
    const signal = draft({
      source: 'agent',
      summary: 'changed',
      evidence: [],
      confidence: 0.1,
      details: { source: 'psycheSignal' },
    });

    expect(applyStorySubjectiveProposalQualityPolicy([signal]).drafts).toEqual([signal]);
  });

  it('suppresses low-confidence extractor drafts as confidence', () => {
    const lowConfidence = draft({ source: 'extractor', confidence: 0.59 });

    const result = applyStorySubjectiveProposalQualityPolicy([lowConfidence]);

    expect(result.drafts).toEqual([]);
    expect(result.quality.suppressed).toEqual({ confidence: 1, weak: 0, cap: 0 });
  });

  it('suppresses non-protected generated drafts with empty evidence or weak summaries as weak', () => {
    const emptyEvidence = draft({
      source: 'system',
      evidence: [],
      confidence: 0.8,
      details: { source: 'imagePoise' },
    });
    const genericSummary = draft({
      source: 'extractor',
      summary: 'Something changed.',
      evidence: ['The scene implies a shift.'],
      confidence: 0.8,
    });

    const result = applyStorySubjectiveProposalQualityPolicy([emptyEvidence, genericSummary]);

    expect(result.drafts).toEqual([]);
    expect(result.quality.suppressed).toEqual({ confidence: 0, weak: 2, cap: 0 });
  });

  it.each(['cleared', 'expired', 'suppressed'] as const)(
    'lets extractor inactive currentThought %s markers pass at confidence 0.5',
    (currentThoughtLifecycle) => {
      const inactiveMarker = draft({
        source: 'extractor',
        kind: 'currentThought',
        stateKey: 'default',
        summary: `Current thought lifecycle marker: ${currentThoughtLifecycle}.`,
        evidence: [],
        confidence: 0.5,
        details: { currentThoughtLifecycle },
      });

      expect(applyStorySubjectiveProposalQualityPolicy([inactiveMarker]).drafts).toEqual([
        inactiveMarker,
      ]);
    },
  );

  it('keeps refocused currentThought markers on the normal active quality gate', () => {
    const refocusedMarker = draft({
      source: 'extractor',
      kind: 'currentThought',
      stateKey: 'default',
      summary: 'Hero refocuses on the locked door.',
      evidence: [],
      confidence: 0.5,
      details: { currentThoughtLifecycle: 'refocused' },
    });

    expect(applyStorySubjectiveProposalQualityPolicy([refocusedMarker]).drafts).toEqual([]);
  });

  it('caps generated overflow in stable order without counting protected drafts', () => {
    const generated = Array.from(
      { length: STORY_SUBJECTIVE_PROPOSAL_GENERATED_CAP + 2 },
      (_, index) =>
        draft({
          source: 'extractor',
          stateKey: `generated-${index}`,
          summary: `Hero forms a specific belief number ${index} about Max's promise.`,
          confidence: 0.8,
        }),
    );
    const protectedManual = draft({
      source: 'manual',
      stateKey: 'manual-after-cap',
      summary: 'changed',
      evidence: [],
      confidence: 0.1,
    });

    const result = applyStorySubjectiveProposalQualityPolicy([...generated, protectedManual]);

    expect(result.drafts).toEqual([
      ...generated.slice(0, STORY_SUBJECTIVE_PROPOSAL_GENERATED_CAP),
      protectedManual,
    ]);
    expect(result.quality.kept).toBe(STORY_SUBJECTIVE_PROPOSAL_GENERATED_CAP + 1);
    expect(result.quality.suppressed).toEqual({ confidence: 0, weak: 0, cap: 2 });
  });

  it('returns compact quality counts by input source and kind', () => {
    const result = applyStorySubjectiveProposalQualityPolicy([
      draft({ source: 'manual', kind: 'currentThought' }),
      draft({ source: 'agent', details: { source: 'psycheSignal' }, kind: 'belief' }),
      draft({ source: 'extractor', kind: 'sentiment', confidence: 0.4 }),
      draft({ source: 'system', kind: 'phantom', details: { source: 'imagePoise' } }),
    ]);

    expect(result.quality).toEqual({
      input: 4,
      kept: 3,
      suppressed: { confidence: 1, weak: 0, cap: 0 },
      bySource: { manual: 1, agent: 1, extractor: 1, system: 1 },
      byKind: { currentThought: 1, belief: 1, sentiment: 1, phantom: 1 },
    });
    expect(JSON.stringify(result.quality)).not.toContain('Hero trusts Max');
  });
});
