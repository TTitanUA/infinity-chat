// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  STORY_CURRENT_THOUGHT_STATE_KEY,
  STORY_DRIVE_STATE_KEY,
  normalizeStorySubjectiveProposalDrafts,
} from '@main/story/story-subjective-draft-normalization';
import type { StorySubjectiveProposalDraft } from '@main/story/story-subjective-proposal-extractor';

describe('normalizeStorySubjectiveProposalDrafts', () => {
  it('normalizes currentThought drafts to the canonical active slot', () => {
    const draft = {
      ...subjectiveDraft({
        targetEntityId: 'actor-player',
        kind: 'currentThought',
        stateKey: 'surface-focus',
        rationale: 'Keep the active worry bounded.',
      }),
      source: 'agent' as const,
    };

    expect(normalizeStorySubjectiveProposalDrafts([draft])).toEqual([
      {
        ...draft,
        targetEntityId: null,
        stateKey: STORY_CURRENT_THOUGHT_STATE_KEY,
      },
    ]);
  });

  it('normalizes drive drafts to the canonical self motivation slot', () => {
    const draft = {
      ...subjectiveDraft({
        targetEntityId: 'actor-player',
        kind: 'drive',
        stateKey: 'control-mask',
        rationale: 'Keep the private motivation bounded.',
      }),
      source: 'extractor' as const,
    };

    expect(normalizeStorySubjectiveProposalDrafts([draft])).toEqual([
      {
        ...draft,
        targetEntityId: null,
        stateKey: STORY_DRIVE_STATE_KEY,
      },
    ]);
  });

  it('preserves non-currentThought drafts unchanged by reference', () => {
    const sentiment = subjectiveDraft({
      targetEntityId: 'actor-player',
      kind: 'sentiment',
      stateKey: 'toward-player',
    });

    const normalized = normalizeStorySubjectiveProposalDrafts([sentiment]);

    expect(normalized).toEqual([sentiment]);
    expect(normalized[0]).toBe(sentiment);
  });

  it('rejects directed drafts that violate shared identity invariants', () => {
    expect(() =>
      normalizeStorySubjectiveProposalDrafts([
        subjectiveDraft({
          targetEntityId: null,
          kind: 'sentiment',
          stateKey: 'toward-nobody',
        }),
      ]),
    ).toThrow(/requires a target/i);

    expect(() =>
      normalizeStorySubjectiveProposalDrafts([
        subjectiveDraft({
          targetEntityId: 'actor-max',
          kind: 'desiredImage',
          stateKey: 'self-mask',
        }),
      ]),
    ).toThrow(/cannot target its holder/i);
  });

  it('preserves proposed value, rationale, and extended source fields', () => {
    const proposedValue = {
      summary: 'Max keeps thinking about the unopened letter.',
      evidence: ['He glances at the table twice.'],
      confidence: 0.73,
      polarity: -0.2,
      band: -1,
      details: { source: 'psycheSignal' },
    };
    const draft = {
      ...subjectiveDraft({
        targetEntityId: 'actor-max',
        kind: 'currentThought',
        stateKey: 'letter-loop',
        proposedValue,
        rationale: 'Self-report from Max.',
      }),
      source: 'manual' as const,
      deterministicTrace: 'kept',
    };

    const [normalized] = normalizeStorySubjectiveProposalDrafts([draft]);

    expect(normalized).toMatchObject({
      targetEntityId: null,
      stateKey: STORY_CURRENT_THOUGHT_STATE_KEY,
      proposedValue,
      rationale: 'Self-report from Max.',
      source: 'manual',
      deterministicTrace: 'kept',
    });
  });
});

function subjectiveDraft(
  overrides: Partial<StorySubjectiveProposalDraft> = {},
): StorySubjectiveProposalDraft {
  return {
    holderEntityId: 'actor-max',
    targetEntityId: 'actor-player',
    kind: 'sentiment',
    stateKey: 'toward-player',
    proposedValue: {
      summary: 'Max is warming toward the player.',
      evidence: ['The player smiles calmly.'],
      confidence: 0.8,
      polarity: 0.4,
      band: 1,
      details: {},
    },
    rationale: 'Extractor rationale.',
    ...overrides,
  };
}
