// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  buildStorySubjectiveProposalDraftKey,
  dedupeExtractorDraftsAgainstStorySubjectiveProposalDrafts,
  dedupeStorySubjectiveProposalDrafts,
  dedupeStorySubjectiveProposalDraftsAgainstPendingProposals,
} from '@main/story/story-psyche-signal-proposals';
import type { StorySubjectiveProposalDraft } from '@main/story/story-subjective-proposal-extractor';

// The draft key joins fields with a NUL separator; build it via fromCharCode to avoid embedding a
// raw NUL byte in this source file.
const KEY_SEP = String.fromCharCode(0);

describe('generalized subjective proposal draft dedupe helpers', () => {
  it('dedupes deterministic drafts by exact key while keeping the earliest draft', () => {
    const first = {
      ...subjectiveDraft({
        kind: 'desiredImage',
        stateKey: 'default',
        proposedValue: {
          summary: 'Signal draft wins.',
          evidence: ['signal'],
          confidence: 0.8,
          polarity: 0,
          band: null,
          details: { source: 'psycheSignal' },
        },
      }),
      source: 'agent' as const,
    };
    const duplicate = {
      ...subjectiveDraft({
        kind: 'desiredImage',
        stateKey: 'default',
        proposedValue: {
          summary: 'Image intent duplicate loses.',
          evidence: ['imageIntent'],
          confidence: 0.65,
          polarity: 0,
          band: null,
          details: { source: 'imageIntent' },
        },
      }),
      source: 'agent' as const,
    };
    const unrelated = {
      ...subjectiveDraft({ kind: 'belief', stateKey: 'surface-read' }),
      source: 'extractor' as const,
    };

    expect(dedupeStorySubjectiveProposalDrafts([first, duplicate, unrelated])).toEqual([
      first,
      unrelated,
    ]);
  });

  it('dedupes extractor drafts against arbitrary deterministic drafts', () => {
    const coveredDraft = subjectiveDraft({ kind: 'desiredImage', stateKey: 'default' });
    const duplicateExtractorDraft = subjectiveDraft({
      kind: 'desiredImage',
      stateKey: 'default',
    });
    const unrelatedExtractorDraft = subjectiveDraft({
      kind: 'currentThought',
      targetEntityId: null,
      stateKey: 'surface-focus',
    });

    expect(
      dedupeExtractorDraftsAgainstStorySubjectiveProposalDrafts(
        [duplicateExtractorDraft, unrelatedExtractorDraft],
        [coveredDraft],
      ),
    ).toEqual([unrelatedExtractorDraft]);
  });

  it('keeps a new pending-slot revision when its proposed value changed', () => {
    const changedDraft = subjectiveDraft({
      kind: 'phantom',
      stateKey: 'image:actor-max',
      proposedValue: {
        summary: 'Max now looks calmer to the player.',
        evidence: ['Max lowers his voice.'],
        confidence: 0.72,
        polarity: 0.2,
        band: null,
        details: { source: 'imagePoise' },
      },
    });
    const unrelatedDraft = subjectiveDraft({
      kind: 'belief',
      stateKey: 'surface-read',
    });

    expect(
      dedupeStorySubjectiveProposalDraftsAgainstPendingProposals(
        [changedDraft, unrelatedDraft],
        [
          {
            holder_entity_id: 'actor-max',
            target_entity_id: 'actor-player',
            kind: 'phantom',
            state_key: 'image:actor-max',
            proposed_value_json: {
              summary: 'Max looks tense to the player.',
              evidence: ['Max avoids eye contact.'],
              confidence: 0.7,
              polarity: -0.2,
              band: null,
              details: { source: 'imagePoise' },
            },
          } as PendingSubjectiveProposalForTest,
        ],
      ),
    ).toEqual([changedDraft, unrelatedDraft]);
  });

  it('dedupes exact new drafts against already pending review proposals', () => {
    const duplicateDraft = subjectiveDraft({
      kind: 'phantom',
      stateKey: 'image:actor-max',
      proposedValue: {
        summary: 'Max looks tense to the player.',
        evidence: ['Max avoids eye contact.'],
        confidence: 0.7,
        polarity: -0.2,
        band: null,
        details: { source: 'imagePoise' },
      },
    });
    const unrelatedDraft = subjectiveDraft({
      kind: 'belief',
      stateKey: 'surface-read',
    });

    expect(
      dedupeStorySubjectiveProposalDraftsAgainstPendingProposals(
        [duplicateDraft, unrelatedDraft],
        [
          {
            holder_entity_id: 'actor-max',
            target_entity_id: 'actor-player',
            kind: 'phantom',
            state_key: 'image:actor-max',
            proposed_value_json: duplicateDraft.proposedValue,
          } as PendingSubjectiveProposalForTest,
        ],
      ),
    ).toEqual([unrelatedDraft]);
  });
});

describe('buildStorySubjectiveProposalDraftKey', () => {
  it('builds the exact holder target kind state key contract', () => {
    expect(
      buildStorySubjectiveProposalDraftKey(
        subjectiveDraft({ targetEntityId: null, kind: 'currentThought', stateKey: 'now' }),
      ),
    ).toBe(['actor-max', '', 'currentThought', 'now'].join(KEY_SEP));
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

type PendingSubjectiveProposalForTest = {
  readonly holder_entity_id: string;
  readonly target_entity_id: string | null;
  readonly kind: StorySubjectiveProposalDraft['kind'];
  readonly state_key: string;
  readonly proposed_value_json: unknown;
};
