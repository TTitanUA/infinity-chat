// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  buildStorySubjectiveProposalDraftKey,
  createPsycheSignalProposalDrafts,
  dedupeExtractorDraftsAgainstPsycheSignalDrafts,
  dedupeExtractorDraftsAgainstStorySubjectiveProposalDrafts,
  dedupeStorySubjectiveProposalDrafts,
  dedupeStorySubjectiveProposalDraftsAgainstPendingProposals,
} from '@main/story/story-psyche-signal-proposals';
import type { StorySubjectiveProposalDraft } from '@main/story/story-subjective-proposal-extractor';
import type { StoryRuntimeEntityRef } from '@main/story/story-runtime-context';
import type { StoryCharacterAgentIntent } from '@shared/story-character-agents';

const storyEntityRefs: StoryRuntimeEntityRef[] = [
  { id: 'actor-player', kindId: 'character', label: 'Player', refSlug: 'CH_PLAYER_1' },
  { id: 'actor-max', kindId: 'character', label: 'Max', refSlug: 'CH_MAX_1' },
  { id: 'entity-sign', kindId: 'item', label: 'Sign', refSlug: 'ITEM_SIGN_1' },
];

describe('createPsycheSignalProposalDrafts', () => {
  it('converts ok character intent psyche signals into agent proposal drafts', () => {
    const drafts = createPsycheSignalProposalDrafts({
      characterAgentIntents: [
        characterIntent({
          psycheSignals: [
            {
              targetEntityId: 'actor-player',
              kind: 'sentiment',
              stateKey: 'toward-player',
              summary: 'Max warms toward the player but keeps it hidden.',
              evidence: ['The player smiles without escalating.'],
              confidence: 0.81,
              polarity: 0.45,
              band: 1,
              rationale: 'Self-report from Max.',
            },
          ],
        }),
      ],
      storyEntityRefs,
      holderEntityIds: ['actor-max'],
    });

    expect(drafts).toEqual([
      {
        holderEntityId: 'actor-max',
        targetEntityId: 'actor-player',
        kind: 'sentiment',
        stateKey: 'toward-player',
        proposedValue: {
          summary: 'Max warms toward the player but keeps it hidden.',
          evidence: ['The player smiles without escalating.'],
          confidence: 0.81,
          polarity: 0.45,
          band: 1,
          details: { source: 'psycheSignal' },
        },
        rationale: 'Self-report from Max.',
        source: 'agent',
      },
    ]);
  });

  it('converts drive psyche signals before common self/default normalization', () => {
    const drafts = createPsycheSignalProposalDrafts({
      characterAgentIntents: [
        characterIntent({
          psycheSignals: [
            {
              targetEntityId: 'actor-player',
              kind: 'drive',
              stateKey: 'control-mask',
              summary: 'Max wants to keep control of the negotiation.',
              evidence: ['Max redirects the question twice.'],
              confidence: 0.74,
              polarity: 0.2,
              band: null,
              rationale: 'Persistent private motivation.',
            },
          ],
        }),
      ],
      storyEntityRefs,
      holderEntityIds: ['actor-max'],
    });

    expect(drafts).toEqual([
      expect.objectContaining({
        holderEntityId: 'actor-max',
        targetEntityId: 'actor-player',
        kind: 'drive',
        stateKey: 'control-mask',
        proposedValue: expect.objectContaining({
          summary: 'Max wants to keep control of the negotiation.',
          details: { source: 'psycheSignal' },
        }),
        source: 'agent',
      }),
    ]);
  });

  it('ignores signals with unknown holders or targets', () => {
    const drafts = createPsycheSignalProposalDrafts({
      characterAgentIntents: [
        characterIntent({
          entityId: 'actor-unknown',
          psycheSignals: [
            {
              targetEntityId: 'actor-player',
              kind: 'sentiment',
              stateKey: 'unknown-holder',
              summary: 'Unknown holder should not persist.',
              evidence: ['Unknown holder evidence.'],
              confidence: 0.5,
              polarity: 0,
              band: null,
              rationale: '',
            },
          ],
        }),
        characterIntent({
          psycheSignals: [
            {
              targetEntityId: 'actor-unknown',
              kind: 'belief',
              stateKey: 'unknown-target',
              summary: 'Unknown target should not persist.',
              evidence: ['Unknown target evidence.'],
              confidence: 0.5,
              polarity: 0,
              band: null,
              rationale: '',
            },
          ],
        }),
      ],
      storyEntityRefs,
      holderEntityIds: ['actor-max'],
    });

    expect(drafts).toEqual([]);
  });

  it('ignores malformed directed signal identities while preserving valid neighboring signals', () => {
    const drafts = createPsycheSignalProposalDrafts({
      characterAgentIntents: [
        characterIntent({
          psycheSignals: [
            validSignal({
              targetEntityId: null,
              kind: 'sentiment',
              stateKey: 'missing-target',
            }),
            validSignal({
              targetEntityId: 'actor-max',
              kind: 'desiredImage',
              stateKey: 'self-image',
            }),
            validSignal({
              targetEntityId: 'actor-max',
              kind: 'belief',
              stateKey: 'self-belief',
              summary: 'Max believes he can stay composed.',
            }),
            validSignal({
              targetEntityId: 'actor-player',
              kind: 'drive',
              stateKey: 'pre-normalized-drive',
              summary: 'Max wants to keep control of the negotiation.',
            }),
          ],
        }),
      ],
      storyEntityRefs,
      holderEntityIds: ['actor-max'],
    });

    expect(drafts).toEqual([
      expect.objectContaining({
        targetEntityId: 'actor-max',
        kind: 'belief',
        stateKey: 'self-belief',
      }),
      expect.objectContaining({
        targetEntityId: 'actor-player',
        kind: 'drive',
        stateKey: 'pre-normalized-drive',
      }),
    ]);
  });

  it('ignores errored and non-ok character intents', () => {
    const drafts = createPsycheSignalProposalDrafts({
      characterAgentIntents: [
        characterIntent({
          status: 'error',
          error: 'Provider failed.',
          psycheSignals: [validSignal({ stateKey: 'errored' })],
        }),
        characterIntent({
          status: 'skipped',
          psycheSignals: [validSignal({ stateKey: 'skipped' })],
        }),
      ],
      storyEntityRefs,
      holderEntityIds: ['actor-max'],
    });

    expect(drafts).toEqual([]);
  });

  it('uses Russian fallback rationale for empty agent self-reports', () => {
    const drafts = createPsycheSignalProposalDrafts({
      characterAgentIntents: [
        characterIntent({
          psycheSignals: [validSignal({ rationale: '' })],
        }),
      ],
      storyEntityRefs,
      holderEntityIds: ['actor-max'],
    });

    expect(drafts[0]?.rationale).toBe('Самоотчет психики персонажа.');
  });
});

describe('dedupeExtractorDraftsAgainstPsycheSignalDrafts', () => {
  it('removes exact key duplicates against signal drafts and keeps unrelated extractor drafts', () => {
    const duplicateExtractorDraft = subjectiveDraft({
      stateKey: 'toward-player',
      proposedValue: {
        summary: 'Extractor duplicate should be ignored.',
        evidence: ['Extractor duplicate evidence.'],
        confidence: 0.62,
        polarity: -0.2,
        band: -1,
        details: {},
      },
    });
    const unrelatedExtractorDraft = subjectiveDraft({
      kind: 'belief',
      stateKey: 'surface-read',
      proposedValue: {
        summary: 'Max believes the player is composed.',
        evidence: ['The player smiles calmly.'],
        confidence: 0.66,
        polarity: 0.1,
        band: null,
        details: {},
      },
    });
    const signalDraft = {
      ...subjectiveDraft({
        stateKey: 'toward-player',
        proposedValue: {
          summary: 'Max is warming toward the player.',
          evidence: ['The player smiles calmly.'],
          confidence: 0.8,
          polarity: 0.4,
          band: 1,
          details: { source: 'psycheSignal' },
        },
      }),
      source: 'agent' as const,
    };

    expect(
      dedupeExtractorDraftsAgainstPsycheSignalDrafts(
        [duplicateExtractorDraft, unrelatedExtractorDraft],
        [signalDraft],
      ),
    ).toEqual([unrelatedExtractorDraft]);
  });
});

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
    ).toBe('actor-max\u0000\u0000currentThought\u0000now');
  });
});

function characterIntent(
  overrides: Partial<StoryCharacterAgentIntent> = {},
): StoryCharacterAgentIntent {
  return {
    entityId: 'actor-max',
    displayName: 'Max',
    status: 'ok',
    intent: 'Hide his nerves.',
    line: 'You are late.',
    feeling: 'nervous but controlled',
    noticed: 'the player smiles too calmly',
    imageIntent: null,
    publicIntent: 'Max tries to look indifferent.',
    speech: 'You are late.',
    action: 'leans on the doorframe',
    visibleEmotion: 'controlled calm',
    publicConstraints: [],
    psycheSignals: [validSignal()],
    error: null,
    ...overrides,
  };
}

function validSignal(
  overrides: Partial<StoryCharacterAgentIntent['psycheSignals'][number]> = {},
): StoryCharacterAgentIntent['psycheSignals'][number] {
  return {
    targetEntityId: 'actor-player',
    kind: 'sentiment',
    stateKey: 'toward-player',
    summary: 'Max is warming toward the player.',
    evidence: ['The player smiles calmly.'],
    confidence: 0.8,
    polarity: 0.4,
    band: 1,
    rationale: 'Self-report from Max.',
    ...overrides,
  };
}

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
