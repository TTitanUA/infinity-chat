// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  parseStorySubjectiveProposalExtraction,
  parseStorySubjectiveProposalExtractionWithStats,
  type ParseStorySubjectiveProposalExtractionInput,
} from '@main/story/story-subjective-proposal-extractor';

const baseParseInput: ParseStorySubjectiveProposalExtractionInput = {
  knownEntityIds: ['actor-player', 'actor-max', 'entity-sign'],
};

function validProposal(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    holderEntityId: 'actor-max',
    targetEntityId: 'actor-player',
    kind: 'sentiment',
    stateKey: 'toward-player',
    proposedValue: {
      summary: 'Max is wary of the player after the direct question.',
      evidence: ['Max answers shortly after the player presses him.'],
      confidence: 0.74,
      polarity: -0.35,
      band: -1,
      details: { source: 'agentic-turn' },
    },
    rationale: 'The final prose and agent intent both show guarded behavior.',
    ...overrides,
  };
}

describe('parseStorySubjectiveProposalExtraction', () => {
  it('parses fenced JSON proposals into valid drafts', () => {
    const rawText = ['```json', JSON.stringify({ proposals: [validProposal()] }), '```'].join('\n');

    const drafts = parseStorySubjectiveProposalExtraction(rawText, baseParseInput);

    expect(drafts).toEqual([
      {
        holderEntityId: 'actor-max',
        targetEntityId: 'actor-player',
        kind: 'sentiment',
        stateKey: 'toward-player',
        proposedValue: {
          summary: 'Max is wary of the player after the direct question.',
          evidence: ['Max answers shortly after the player presses him.'],
          confidence: 0.74,
          polarity: -0.35,
          band: -1,
          details: { source: 'agentic-turn' },
          aboutAttribute: null,
        },
        rationale: 'The final prose and agent intent both show guarded behavior.',
      },
    ]);
  });

  it('skips unknown subjective kinds without throwing', () => {
    const rawText = JSON.stringify({
      proposals: [
        validProposal({ kind: 'mood-ring' }),
        validProposal({ stateKey: 'valid-after-invalid' }),
      ],
    });

    expect(parseStorySubjectiveProposalExtraction(rawText, baseParseInput)).toEqual([
      expect.objectContaining({ stateKey: 'valid-after-invalid' }),
    ]);
  });

  it('skips proposals whose holder is not a known scene actor or entity', () => {
    const rawText = JSON.stringify({
      proposals: [
        validProposal({ holderEntityId: 'actor-unknown' }),
        validProposal({ stateKey: 'known-holder' }),
      ],
    });

    expect(parseStorySubjectiveProposalExtraction(rawText, baseParseInput)).toEqual([
      expect.objectContaining({ stateKey: 'known-holder' }),
    ]);
  });

  it('skips proposals whose target is not a known scene actor or entity', () => {
    const rawText = JSON.stringify({
      proposals: [
        validProposal({ targetEntityId: 'entity-unknown' }),
        validProposal({ targetEntityId: 'actor-player', stateKey: 'known-target' }),
      ],
    });

    expect(parseStorySubjectiveProposalExtraction(rawText, baseParseInput)).toEqual([
      expect.objectContaining({ targetEntityId: 'actor-player', stateKey: 'known-target' }),
    ]);
  });

  it('skips directed proposals that violate subjective identity invariants', () => {
    const rawText = JSON.stringify({
      proposals: [
        validProposal({ targetEntityId: null, kind: 'sentiment', stateKey: 'missing-target' }),
        validProposal({ targetEntityId: 'actor-max', kind: 'phantom', stateKey: 'self-phantom' }),
        validProposal({ targetEntityId: 'actor-max', kind: 'belief', stateKey: 'self-belief' }),
        validProposal({
          targetEntityId: 'actor-player',
          kind: 'drive',
          stateKey: 'pre-normalized-drive',
        }),
      ],
    });

    expect(parseStorySubjectiveProposalExtraction(rawText, baseParseInput)).toEqual([
      expect.objectContaining({ kind: 'belief', stateKey: 'self-belief' }),
      expect.objectContaining({ kind: 'drive', stateKey: 'pre-normalized-drive' }),
    ]);
  });

  it('accepts drive proposals from extractor JSON before common normalization', () => {
    const rawText = JSON.stringify({
      proposals: [
        validProposal({
          targetEntityId: 'actor-player',
          kind: 'drive',
          stateKey: 'control-mask',
          proposedValue: {
            summary: 'Max wants to keep control of the negotiation.',
            evidence: ['Max redirects the question twice.'],
            confidence: 0.68,
            polarity: 0.2,
            band: null,
            details: {},
          },
          rationale: 'Private persistent motivation inferred from repeated choices.',
        }),
      ],
    });

    expect(parseStorySubjectiveProposalExtraction(rawText, baseParseInput)).toEqual([
      expect.objectContaining({
        targetEntityId: 'actor-player',
        kind: 'drive',
        stateKey: 'control-mask',
      }),
    ]);
  });

  it('skips proposals with confidence outside the shared schema range', () => {
    const rawText = JSON.stringify({
      proposals: [
        validProposal({
          proposedValue: {
            summary: 'Too certain.',
            evidence: ['Unsupported certainty.'],
            confidence: 1.2,
            polarity: 0,
            band: null,
            details: {},
          },
        }),
        validProposal({ stateKey: 'valid-confidence' }),
      ],
    });

    expect(parseStorySubjectiveProposalExtraction(rawText, baseParseInput)).toEqual([
      expect.objectContaining({ stateKey: 'valid-confidence' }),
    ]);
  });

  it('skips proposals with private or raw provider fields nested in details', () => {
    const rawText = JSON.stringify({
      proposals: [
        validProposal({
          proposedValue: {
            summary: 'Leaky provider state.',
            evidence: ['The model tried to store raw internals.'],
            confidence: 0.5,
            polarity: 0,
            band: null,
            details: {
              rawProviderOutput: 'SECRET_EXTRACTOR_DETAIL',
            },
          },
        }),
        validProposal({ stateKey: 'valid-after-private-details' }),
      ],
    });

    expect(parseStorySubjectiveProposalExtraction(rawText, baseParseInput)).toEqual([
      expect.objectContaining({ stateKey: 'valid-after-private-details' }),
    ]);
  });

  it('returns an empty array when no valid proposals are present', () => {
    const rawText = JSON.stringify({
      proposals: [
        validProposal({ holderEntityId: 'missing-holder' }),
        validProposal({
          proposedValue: {
            summary: '',
            evidence: [],
            confidence: 0.5,
            polarity: 0,
            band: null,
            details: {},
          },
        }),
      ],
    });

    expect(parseStorySubjectiveProposalExtraction(rawText, baseParseInput)).toEqual([]);
  });

  it('recovers proposals despite stray keys and missing secondary fields', () => {
    const rawText = JSON.stringify({
      proposals: [
        // Stray key inside proposedValue used to nuke the whole proposal under .strict().
        validProposal({
          stateKey: 'stray-key',
          proposedValue: {
            summary: 'Max stays guarded.',
            evidence: ['Short answers.'],
            confidence: 0.6,
            polarity: -0.2,
            band: -1,
            details: {},
            intensity: 3,
          },
        }),
        // Missing polarity/band/details + evidence as a bare string.
        validProposal({
          stateKey: 'missing-fields',
          proposedValue: {
            summary: 'Max softens slightly.',
            evidence: 'A single warmer line.',
            confidence: 0.55,
          },
        }),
      ],
    });

    const drafts = parseStorySubjectiveProposalExtraction(rawText, baseParseInput);

    expect(drafts).toEqual([
      expect.objectContaining({
        stateKey: 'stray-key',
        proposedValue: {
          summary: 'Max stays guarded.',
          evidence: ['Short answers.'],
          confidence: 0.6,
          polarity: -0.2,
          band: -1,
          details: {},
          aboutAttribute: null,
        },
      }),
      expect.objectContaining({
        stateKey: 'missing-fields',
        proposedValue: {
          summary: 'Max softens slightly.',
          evidence: ['A single warmer line.'],
          confidence: 0.55,
          polarity: 0,
          band: null,
          details: {},
          aboutAttribute: null,
        },
      }),
    ]);
  });

  it('reports per-stage drop reasons in parse stats', () => {
    const rawText = JSON.stringify({
      proposals: [
        validProposal({ stateKey: 'kept' }),
        validProposal({ holderEntityId: 'actor-unknown', stateKey: 'unknown-holder' }),
        validProposal({ targetEntityId: null, kind: 'sentiment', stateKey: 'self-sentiment' }),
        validProposal({
          stateKey: 'bad-confidence',
          proposedValue: {
            summary: 'Too sure.',
            evidence: ['x'],
            confidence: 1.4,
            polarity: 0,
            band: null,
            details: {},
          },
        }),
      ],
    });

    const { drafts, stats } = parseStorySubjectiveProposalExtractionWithStats(
      rawText,
      baseParseInput,
    );

    expect(drafts).toHaveLength(1);
    expect(stats).toEqual({
      rawCandidates: 4,
      kept: 1,
      droppedSchema: 1,
      droppedUnknownEntity: 1,
      droppedIdentity: 1,
      droppedAttributeKey: 0,
    });
  });

  it('normalizes a known aboutAttribute and drops an unknown one to null', () => {
    const rawText = JSON.stringify({
      proposals: [
        validProposal({
          kind: 'belief',
          stateKey: 'about-age',
          proposedValue: {
            summary: 'Max looks older than he claims.',
            confidence: 0.6,
            aboutAttribute: 'Age',
          },
        }),
        validProposal({
          kind: 'belief',
          stateKey: 'about-mood',
          proposedValue: {
            summary: 'Max seems tense.',
            confidence: 0.6,
            aboutAttribute: 'выдуманный_ключ',
          },
        }),
      ],
    });

    const { drafts, stats } = parseStorySubjectiveProposalExtractionWithStats(rawText, {
      ...baseParseInput,
      knownAttributeKeys: ['age', 'role', 'appearance'],
    });

    expect(drafts).toHaveLength(2);
    // Known key normalized to its canonical casing.
    expect(drafts[0]?.proposedValue.aboutAttribute).toBe('age');
    // Unknown key dropped to null — the belief itself survives.
    expect(drafts[1]?.proposedValue.aboutAttribute).toBeNull();
    expect(stats.kept).toBe(2);
    expect(stats.droppedAttributeKey).toBe(1);
  });

  it('keeps aboutAttribute untouched when no known keys are supplied (lenient)', () => {
    const rawText = JSON.stringify({
      proposals: [
        validProposal({
          kind: 'belief',
          stateKey: 'about-x',
          proposedValue: { summary: 'A belief.', confidence: 0.6, aboutAttribute: 'anything_goes' },
        }),
      ],
    });

    const { drafts, stats } = parseStorySubjectiveProposalExtractionWithStats(
      rawText,
      baseParseInput,
    );

    expect(drafts[0]?.proposedValue.aboutAttribute).toBe('anything_goes');
    expect(stats.droppedAttributeKey).toBe(0);
  });
});
