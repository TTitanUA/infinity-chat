// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  buildStorySubjectiveContextByHolder,
  formatStorySubjectiveContextBlock,
} from '@main/story/story-subjective-context';
import type { StorySubjectiveStateRow } from '@main/db/schema';
import type { StoryRuntimeEntityRef } from '@main/story/story-runtime-context';
import type { StorySubjectiveKind, StorySubjectiveValue } from '@shared/story-subjective';

const storyEntityRefs: StoryRuntimeEntityRef[] = [
  { id: 'actor-a', kindId: 'character', label: 'Ari', refSlug: 'CH_ARI_1' },
  { id: 'actor-b', kindId: 'character', label: 'Bea', refSlug: 'CH_BEA_1' },
  { id: 'actor-c', kindId: 'character', label: 'Cal', refSlug: 'CH_CAL_1' },
  { id: 'absent-d', kindId: 'character', label: 'Dina', refSlug: 'CH_DINA_1' },
];

describe('story subjective context formatting', () => {
  it('formats only the requested holder rows for present targets', () => {
    const blocks = buildStorySubjectiveContextByHolder({
      holderEntityIds: ['actor-a', 'actor-b'],
      presentEntityIds: ['actor-a', 'actor-b', 'actor-c'],
      rows: [
        stateRow({
          holderEntityId: 'actor-a',
          targetEntityId: 'actor-b',
          kind: 'sentiment',
          stateKey: 'toward-bea',
          summary: 'trusts Bea with the map',
        }),
        stateRow({
          holderEntityId: 'actor-b',
          targetEntityId: 'actor-a',
          kind: 'phantom',
          stateKey: 'ari-shadow',
          summary: 'imagines Ari is judging every pause',
        }),
      ],
      storyEntityRefs,
    });

    expect(blocks.get('actor-a')).toContain('Subjective context for this character:');
    expect(blocks.get('actor-a')).toContain('sentiment toward Bea (CH_BEA_1)');
    expect(blocks.get('actor-a')).toContain('[toward-bea, confidence 0.82, polarity +0.4, band +1]');
    expect(blocks.get('actor-a')).toContain('trusts Bea with the map');
    expect(blocks.get('actor-a')).not.toContain('imagines Ari is judging');
    expect(blocks.get('actor-b')).toContain('phantom toward Ari (CH_ARI_1)');
  });

  it('omits absent targets while allowing self-only current thoughts', () => {
    const block = formatStorySubjectiveContextBlock({
      holderEntityId: 'actor-a',
      presentEntityIds: ['actor-a', 'actor-b'],
      rows: [
        stateRow({
          holderEntityId: 'actor-a',
          targetEntityId: 'absent-d',
          kind: 'belief',
          stateKey: 'dina-plan',
          summary: 'Dina has already left the station',
        }),
        stateRow({
          holderEntityId: 'actor-a',
          targetEntityId: null,
          kind: 'currentThought',
          stateKey: 'active-thought',
          summary: 'needs to keep the conversation gentle',
        }),
      ],
      storyEntityRefs,
    });

    expect(block).toContain('Subjective context for this character:');
    expect(block).toContain('currentThought');
    expect(block).toContain('needs to keep the conversation gentle');
    expect(block).not.toContain('Dina has already left');
  });

  it('formats empty holder context as none', () => {
    expect(
      formatStorySubjectiveContextBlock({
        holderEntityId: 'actor-a',
        presentEntityIds: ['actor-a'],
        rows: [],
        storyEntityRefs,
      }),
    ).toBe('Subjective context for this character:\nnone');
  });

  it('does not expose raw value_json keys outside the shared value schema', () => {
    const block = formatStorySubjectiveContextBlock({
      holderEntityId: 'actor-a',
      presentEntityIds: ['actor-a', 'actor-b'],
      rows: [
        stateRow({
          holderEntityId: 'actor-a',
          targetEntityId: 'actor-b',
          kind: 'sentiment',
          stateKey: 'toward-bea',
          summary: 'wants Bea to feel included',
          extraValueJson: { hiddenDiagnosticKey: 'never print this raw field' },
        }),
      ],
      storyEntityRefs,
    });

    expect(block).toContain('wants Bea to feel included');
    expect(block).not.toContain('hiddenDiagnosticKey');
    expect(block).not.toContain('never print this raw field');
  });
});

function stateRow(input: {
  readonly holderEntityId: string;
  readonly targetEntityId: string | null;
  readonly kind: StorySubjectiveKind;
  readonly stateKey: string;
  readonly summary: string;
  readonly extraValueJson?: Record<string, unknown>;
}): StorySubjectiveStateRow {
  const value: StorySubjectiveValue = {
    summary: input.summary,
    evidence: ['from prior turn'],
    confidence: 0.82,
    polarity: 0.4,
    band: 1,
    details: { visible: true },
  };

  return {
    id: `${input.holderEntityId}-${input.kind}-${input.stateKey}`,
    project_id: 'project-1',
    session_id: 'session-1',
    holder_entity_id: input.holderEntityId,
    target_entity_id: input.targetEntityId,
    target_entity_identity: input.targetEntityId ?? '',
    kind: input.kind,
    state_key: input.stateKey,
    value_json: { ...value, ...(input.extraValueJson ?? {}) },
    confidence: value.confidence,
    evidence_json: value.evidence,
    source_message_id: 'message-1',
    source: 'manual',
    created_at: '2026-06-05T10:00:00.000Z',
    updated_at: '2026-06-05T10:01:00.000Z',
  };
}
