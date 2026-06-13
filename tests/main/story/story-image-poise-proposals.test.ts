// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createImagePoiseProposalDrafts } from '@main/story/story-image-poise-proposals';
import type { StorySubjectiveStateRow } from '@main/db/schema';
import type { StoryRuntimeEntityRef } from '@main/story/story-runtime-context';
import type { StoryCharacterAgentIntent } from '@shared/story-character-agents';

const storyEntityRefs: StoryRuntimeEntityRef[] = [
  { id: 'actor-player', kindId: 'character', label: 'Hero', refSlug: 'CH_HERO_1' },
  { id: 'actor-max', kindId: 'character', label: 'Max', refSlug: 'CH_MAX_1' },
  { id: 'actor-ari', kindId: 'character', label: 'Ari', refSlug: 'CH_ARI_1' },
];

describe('createImagePoiseProposalDrafts', () => {
  it('converts addressed ok image attempts into audience phantom drafts about the actor', () => {
    const drafts = createImagePoiseProposalDrafts({
      characterAgentIntents: [
        characterIntent({
          imageIntent: {
            audience: 'Hero',
            targetEntityId: 'actor-player',
            about: 'self',
            aboutEntityId: null,
            desiredShift: '  indifferent to the late hour  ',
            method: '  short answer and steady eye contact  ',
          },
        }),
      ],
      storyEntityRefs,
      holderEntityIds: ['actor-max'],
      presentEntityIds: ['actor-player', 'actor-max'],
    });

    expect(drafts).toEqual([
      {
        holderEntityId: 'actor-player',
        targetEntityId: 'actor-max',
        kind: 'phantom',
        stateKey: 'image:actor-max',
        proposedValue: {
            summary:
              'Hero (CH_HERO_1) может воспринимать Max (CH_MAX_1) как indifferent to the late hour',
          evidence: ['short answer and steady eye contact'],
          confidence: 0.58,
          polarity: 0,
          band: null,
          details: {
            source: 'imagePoise',
            attemptHolderEntityId: 'actor-max',
            evidenceSignals: {
              method: true,
              publicSurfaceCount: 4,
              priorDesiredImageMatch: false,
              existingAudiencePhantom: 'none',
            },
          },
        },
        rationale: 'Видимая работа с образом может изменить фантом аудитории.',
        source: 'system',
      },
    ]);
  });

  it('keeps image poise user-facing text in Russian for Cyrillic scene labels', () => {
    const drafts = createImagePoiseProposalDrafts({
      characterAgentIntents: [
        characterIntent({
          entityId: 'actor-sister',
          displayName: 'Алина',
          imageIntent: validImageIntent({
            audience: 'Артем',
            targetEntityId: 'actor-player',
            desiredShift: 'спокойную наставницу, а не конкурента',
            method: 'говорит ровно и не повышает голос',
          }),
        }),
      ],
      storyEntityRefs: [
        {
          id: 'actor-player',
          kindId: 'character',
          label: 'Протагонист',
          name: 'Артем',
          refSlug: 'CH_PROTAGONIST_1',
        },
        {
          id: 'actor-sister',
          kindId: 'character',
          label: 'Сестра',
          name: 'Алина',
          refSlug: 'CH_SESTRA_1',
        },
      ],
      holderEntityIds: ['actor-sister'],
      presentEntityIds: ['actor-player', 'actor-sister'],
    });

    expect(drafts).toHaveLength(1);
    expect(drafts[0]?.proposedValue.summary).toBe(
      'Артем (роль: Протагонист, ref: CH_PROTAGONIST_1) может воспринимать Алина (роль: Сестра, ref: CH_SESTRA_1) как спокойную наставницу, а не конкурента',
    );
    expect(drafts[0]?.rationale).toBe(
      'Видимая работа с образом может изменить фантом аудитории.',
    );
    expect(drafts[0]?.proposedValue.summary).not.toMatch(/\bmay read\b|\bas\b/iu);
    expect(drafts[0]?.rationale).not.toMatch(/\bvisible\b|\baudience phantom\b/iu);
  });

  it('uses a known present about entity as the phantom target', () => {
    const drafts = createImagePoiseProposalDrafts({
      characterAgentIntents: [
        characterIntent({
          imageIntent: validImageIntent({
            about: 'Ari',
            aboutEntityId: 'actor-ari',
            desiredShift: 'the one who can keep the secret',
          }),
        }),
      ],
      storyEntityRefs,
      holderEntityIds: ['actor-max'],
      presentEntityIds: ['actor-player', 'actor-max', 'actor-ari'],
    });

    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({
      holderEntityId: 'actor-player',
      targetEntityId: 'actor-ari',
      kind: 'phantom',
      stateKey: 'image:actor-ari',
      proposedValue: {
        summary:
          'Hero (CH_HERO_1) может воспринимать Ari (CH_ARI_1) как the one who can keep the secret',
      },
    });
  });

  it('skips non-addressable or unsafe image attempts', () => {
    const drafts = createImagePoiseProposalDrafts({
      characterAgentIntents: [
        characterIntent({ status: 'error', imageIntent: validImageIntent() }),
        characterIntent({ status: 'skipped', imageIntent: validImageIntent() }),
        characterIntent({ entityId: 'actor-unknown', imageIntent: validImageIntent() }),
        characterIntent({ imageIntent: null }),
        characterIntent({ imageIntent: validImageIntent({ desiredShift: '   ' }) }),
        characterIntent({ imageIntent: validImageIntent({ targetEntityId: null }) }),
        characterIntent({ imageIntent: validImageIntent({ targetEntityId: 'actor-max' }) }),
        characterIntent({ imageIntent: validImageIntent({ targetEntityId: 'actor-unknown' }) }),
        characterIntent({ imageIntent: validImageIntent({ targetEntityId: 'actor-ari' }) }),
        characterIntent({ imageIntent: validImageIntent({ aboutEntityId: 'actor-unknown' }) }),
        characterIntent({ imageIntent: validImageIntent({ aboutEntityId: 'actor-ari' }) }),
        characterIntent({ imageIntent: validImageIntent({ method: '   ' }) }),
        characterIntent({
          action: ' ',
          speech: ' ',
          line: ' ',
          visibleEmotion: ' ',
          publicIntent: ' ',
          imageIntent: validImageIntent(),
        }),
      ],
      storyEntityRefs,
      holderEntityIds: ['actor-max'],
      presentEntityIds: ['actor-player', 'actor-max'],
    });

    expect(drafts).toEqual([]);
  });

  it('raises confidence when a matching desiredImage row already exists', () => {
    const drafts = createImagePoiseProposalDrafts({
      characterAgentIntents: [characterIntent()],
      storyEntityRefs,
      holderEntityIds: ['actor-max'],
      presentEntityIds: ['actor-player', 'actor-max'],
      currentSubjectiveRows: [
        stateRow({
          holderEntityId: 'actor-max',
          targetEntityId: 'actor-player',
          kind: 'desiredImage',
          summary: 'Appear indifferent.',
        }),
      ],
    });

    expect(drafts).toHaveLength(1);
    expect(drafts[0]?.proposedValue.confidence).toBe(0.64);
    expect(drafts[0]?.proposedValue.details).toMatchObject({
      evidenceSignals: {
        method: true,
        publicSurfaceCount: 4,
        priorDesiredImageMatch: true,
        existingAudiencePhantom: 'none',
      },
    });
  });

  it('suppresses duplicate drafts when a matching audience phantom is already strong enough', () => {
    const drafts = createImagePoiseProposalDrafts({
      characterAgentIntents: [characterIntent()],
      storyEntityRefs,
      holderEntityIds: ['actor-max'],
      presentEntityIds: ['actor-player', 'actor-max'],
      currentSubjectiveRows: [
        stateRow({
          holderEntityId: 'actor-max',
          targetEntityId: 'actor-player',
          kind: 'desiredImage',
          summary: 'Appear indifferent.',
        }),
        stateRow({
          holderEntityId: 'actor-player',
          targetEntityId: 'actor-max',
          kind: 'phantom',
          stateKey: 'image:actor-max',
          summary: 'Hero может воспринимать Max как Appear indifferent.',
          confidence: 0.59,
        }),
      ],
    });

    expect(drafts).toEqual([]);
  });

  it('lowers confidence for strong different audience phantoms and suppresses weak attempts', () => {
    const weakenedDrafts = createImagePoiseProposalDrafts({
      characterAgentIntents: [characterIntent()],
      storyEntityRefs,
      holderEntityIds: ['actor-max'],
      presentEntityIds: ['actor-player', 'actor-max'],
      currentSubjectiveRows: [
        stateRow({
          holderEntityId: 'actor-max',
          targetEntityId: 'actor-player',
          kind: 'desiredImage',
          summary: 'Appear indifferent.',
        }),
        stateRow({
          holderEntityId: 'actor-player',
          targetEntityId: 'actor-max',
          kind: 'phantom',
          stateKey: 'image:actor-max',
          summary: 'Hero может воспринимать Max как openly rattled.',
          confidence: 0.74,
        }),
      ],
    });

    expect(weakenedDrafts).toHaveLength(1);
    expect(weakenedDrafts[0]?.proposedValue.confidence).toBe(0.56);
    expect(weakenedDrafts[0]?.proposedValue.details).toMatchObject({
      evidenceSignals: {
        priorDesiredImageMatch: true,
        existingAudiencePhantom: 'strongDifferent',
      },
    });

    const suppressedDrafts = createImagePoiseProposalDrafts({
      characterAgentIntents: [
        characterIntent({
          action: 'leans on the doorframe',
          speech: ' ',
          line: ' ',
          visibleEmotion: ' ',
          publicIntent: ' ',
        }),
      ],
      storyEntityRefs,
      holderEntityIds: ['actor-max'],
      presentEntityIds: ['actor-player', 'actor-max'],
      currentSubjectiveRows: [
        stateRow({
          holderEntityId: 'actor-player',
          targetEntityId: 'actor-max',
          kind: 'phantom',
          stateKey: 'image:actor-max',
          summary: 'Hero может воспринимать Max как openly rattled.',
          confidence: 0.74,
        }),
      ],
    });

    expect(suppressedDrafts).toEqual([]);
  });

  it('lowers confidence for third-party about targets', () => {
    const drafts = createImagePoiseProposalDrafts({
      characterAgentIntents: [
        characterIntent({
          imageIntent: validImageIntent({
            about: 'Ari',
            aboutEntityId: 'actor-ari',
          }),
        }),
      ],
      storyEntityRefs,
      holderEntityIds: ['actor-max'],
      presentEntityIds: ['actor-player', 'actor-max', 'actor-ari'],
    });

    expect(drafts).toHaveLength(1);
    expect(drafts[0]?.proposedValue.confidence).toBe(0.53);
  });

  it('keeps details and evidence safe and phrases the summary probabilistically', () => {
    const drafts = createImagePoiseProposalDrafts({
      characterAgentIntents: [
        characterIntent({
          imageIntent: validImageIntent({
            desiredShift: 'PRIVATE_SECRET in control',
            method: 'keeps both hands visible',
          }),
        }),
      ],
      storyEntityRefs,
      holderEntityIds: ['actor-max'],
      presentEntityIds: ['actor-player', 'actor-max'],
    });

    expect(drafts).toHaveLength(1);
    expect(drafts[0]?.proposedValue.summary).toBe(
      'Hero (CH_HERO_1) может воспринимать Max (CH_MAX_1) как PRIVATE_SECRET in control',
    );
    expect(drafts[0]?.proposedValue.summary).toContain('может воспринимать');
    expect(drafts[0]?.proposedValue.summary).not.toContain('is PRIVATE_SECRET');
    expect(drafts[0]?.proposedValue.evidence).toEqual(['keeps both hands visible']);
    expect(drafts[0]?.proposedValue.details).toEqual({
      source: 'imagePoise',
      attemptHolderEntityId: 'actor-max',
      evidenceSignals: {
        method: true,
        publicSurfaceCount: 4,
        priorDesiredImageMatch: false,
        existingAudiencePhantom: 'none',
      },
    });
    expect(drafts[0]?.proposedValue.details).not.toHaveProperty('audience');
    expect(drafts[0]?.proposedValue.details).not.toHaveProperty('aboutEntityId');
    expect(drafts[0]?.proposedValue.details).not.toHaveProperty('summary');
    expect(drafts[0]?.proposedValue.details).not.toHaveProperty('feeling');
    expect(drafts[0]?.proposedValue.details).not.toHaveProperty('noticed');
    expect(drafts[0]?.proposedValue.details).not.toHaveProperty('method');
    expect(drafts[0]?.proposedValue.details).not.toHaveProperty('desiredShift');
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
    imageIntent: validImageIntent(),
    publicIntent: 'Max tries to look indifferent.',
    speech: 'You are late.',
    action: 'leans on the doorframe',
    visibleEmotion: 'controlled calm',
    publicConstraints: [],
    psycheSignals: [],
    error: null,
    ...overrides,
  };
}

function validImageIntent(
  overrides: Partial<NonNullable<StoryCharacterAgentIntent['imageIntent']>> = {},
): NonNullable<StoryCharacterAgentIntent['imageIntent']> {
  return {
    audience: 'Hero',
    targetEntityId: 'actor-player',
    about: 'self',
    aboutEntityId: null,
    desiredShift: 'Appear indifferent.',
    method: 'short answer',
    ...overrides,
  };
}

function stateRow(
  overrides: Partial<{
    readonly holderEntityId: string;
    readonly targetEntityId: string | null;
    readonly kind: StorySubjectiveStateRow['kind'];
    readonly stateKey: string;
    readonly summary: string;
    readonly confidence: number;
    readonly details: Record<string, unknown>;
  }> = {},
): StorySubjectiveStateRow {
  const holderEntityId = overrides.holderEntityId ?? 'actor-max';
  const targetEntityId = overrides.targetEntityId ?? 'actor-player';
  const kind = overrides.kind ?? 'desiredImage';
  const stateKey = overrides.stateKey ?? 'default';
  const confidence = overrides.confidence ?? 0.72;

  return {
    id: crypto.randomUUID(),
    project_id: 'project-1',
    session_id: 'session-1',
    holder_entity_id: holderEntityId,
    target_entity_id: targetEntityId,
    target_entity_identity: targetEntityId ?? '__self__',
    kind,
    state_key: stateKey,
    value_json: {
      summary: overrides.summary ?? 'Appear indifferent.',
      evidence: [],
      confidence,
      polarity: 0,
      band: null,
      details: overrides.details ?? {},
    },
    confidence,
    evidence_json: [],
    source_message_id: null,
    source: 'agent',
    created_at: '2026-06-05T10:00:00.000Z',
    updated_at: '2026-06-05T10:00:00.000Z',
  };
}
