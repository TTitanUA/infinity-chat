// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createImagePoiseProposalDrafts } from '@main/story/story-image-poise-proposals';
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
          summary: 'Hero may read Max as indifferent to the late hour',
          evidence: ['short answer and steady eye contact'],
          confidence: 0.55,
          polarity: 0,
          band: null,
          details: {
            source: 'imagePoise',
            attemptHolderEntityId: 'actor-max',
            method: 'short answer and steady eye contact',
            desiredShift: 'indifferent to the late hour',
          },
        },
        rationale: 'Visible image management may shape an audience phantom.',
        source: 'system',
      },
    ]);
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
        summary: 'Hero may read Ari as the one who can keep the secret',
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
      ],
      storyEntityRefs,
      holderEntityIds: ['actor-max'],
      presentEntityIds: ['actor-player', 'actor-max'],
    });

    expect(drafts).toEqual([]);
  });

  it('keeps details and evidence safe and phrases the summary probabilistically', () => {
    const drafts = createImagePoiseProposalDrafts({
      characterAgentIntents: [
        characterIntent({
          imageIntent: validImageIntent({
            desiredShift: 'PRIVATE_SECRET in control',
            method: '   ',
          }),
        }),
      ],
      storyEntityRefs,
      holderEntityIds: ['actor-max'],
      presentEntityIds: ['actor-player', 'actor-max'],
    });

    expect(drafts).toHaveLength(1);
    expect(drafts[0]?.proposedValue.summary).toBe(
      'Hero may read Max as PRIVATE_SECRET in control',
    );
    expect(drafts[0]?.proposedValue.summary).toContain('may read');
    expect(drafts[0]?.proposedValue.summary).not.toContain('is PRIVATE_SECRET');
    expect(drafts[0]?.proposedValue.evidence).toEqual([]);
    expect(drafts[0]?.proposedValue.details).toEqual({
      source: 'imagePoise',
      attemptHolderEntityId: 'actor-max',
      method: '',
      desiredShift: 'PRIVATE_SECRET in control',
    });
    expect(drafts[0]?.proposedValue.details).not.toHaveProperty('audience');
    expect(drafts[0]?.proposedValue.details).not.toHaveProperty('aboutEntityId');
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
