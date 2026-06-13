// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createImageIntentProposalDrafts } from '@main/story/story-image-intent-proposals';
import type { StoryRuntimeEntityRef } from '@main/story/story-runtime-context';
import type { StoryCharacterAgentIntent } from '@shared/story-character-agents';

const storyEntityRefs: StoryRuntimeEntityRef[] = [
  { id: 'actor-player', kindId: 'character', label: 'Hero', refSlug: 'CH_HERO_1' },
  { id: 'actor-max', kindId: 'character', label: 'Max', refSlug: 'CH_MAX_1' },
  { id: 'actor-ari', kindId: 'character', label: 'Ari', refSlug: 'CH_ARI_1' },
];

describe('createImageIntentProposalDrafts', () => {
  it('converts addressed ok image intents into desiredImage proposal drafts', () => {
    const drafts = createImageIntentProposalDrafts({
      characterAgentIntents: [
        characterIntent({
          imageIntent: {
            audience: 'Hero',
            targetEntityId: 'actor-player',
            about: 'Ari',
            aboutEntityId: 'actor-ari',
            desiredShift: '  Appear calm enough that Hero stops pressing.  ',
            method: '  short answer and steady eye contact  ',
          },
        }),
      ],
      storyEntityRefs,
      holderEntityIds: ['actor-max'],
      presentEntityIds: ['actor-player', 'actor-max', 'actor-ari'],
    });

    expect(drafts).toEqual([
      {
        holderEntityId: 'actor-max',
        targetEntityId: 'actor-player',
        kind: 'desiredImage',
        stateKey: 'default',
        proposedValue: {
          summary: 'Appear calm enough that Hero stops pressing.',
          evidence: ['short answer and steady eye contact'],
          confidence: 0.65,
          polarity: 0,
          band: null,
          details: {
            source: 'imageIntent',
            audience: 'Hero',
            about: 'Ari',
            method: 'short answer and steady eye contact',
            aboutEntityId: 'actor-ari',
          },
        },
        rationale: 'Намерение образа NPC направлено на присутствующую в сцене сущность.',
        source: 'agent',
      },
    ]);
  });

  it('omits empty method evidence and keeps null about entity ids in safe details', () => {
    const drafts = createImageIntentProposalDrafts({
      characterAgentIntents: [
        characterIntent({
          imageIntent: {
            audience: 'Hero',
            targetEntityId: 'actor-player',
            about: 'self',
            aboutEntityId: null,
            desiredShift: 'Appear indifferent.',
            method: '   ',
          },
        }),
      ],
      storyEntityRefs,
      holderEntityIds: ['actor-max'],
      presentEntityIds: ['actor-player', 'actor-max'],
    });

    expect(drafts).toHaveLength(1);
    expect(drafts[0]?.proposedValue.evidence).toEqual([]);
    expect(drafts[0]?.proposedValue.details).toEqual({
      source: 'imageIntent',
      audience: 'Hero',
      about: 'self',
      method: '',
      aboutEntityId: null,
    });
  });

  it('normalizes invalid or absent about entity ids to null without dropping the proposal', () => {
    const drafts = createImageIntentProposalDrafts({
      characterAgentIntents: [
        characterIntent({
          imageIntent: validImageIntent({
            about: 'Ari',
            aboutEntityId: 'actor-ari',
            desiredShift: 'Appear unconcerned about Ari.',
          }),
        }),
        characterIntent({
          imageIntent: validImageIntent({
            about: 'unknown witness',
            aboutEntityId: 'actor-unknown',
            desiredShift: 'Appear unconcerned about the witness.',
          }),
        }),
      ],
      storyEntityRefs,
      holderEntityIds: ['actor-max'],
      presentEntityIds: ['actor-player', 'actor-max'],
    });

    expect(drafts).toHaveLength(2);
    expect(drafts.map((draft) => draft.proposedValue.details)).toEqual([
      {
        source: 'imageIntent',
        audience: 'Hero',
        about: 'Ari',
        method: 'short answer',
        aboutEntityId: null,
      },
      {
        source: 'imageIntent',
        audience: 'Hero',
        about: 'unknown witness',
        method: 'short answer',
        aboutEntityId: null,
      },
    ]);
  });

  it('skips non-addressable or unsafe image intents', () => {
    const drafts = createImageIntentProposalDrafts({
      characterAgentIntents: [
        characterIntent({ status: 'error', imageIntent: validImageIntent() }),
        characterIntent({ status: 'skipped', imageIntent: validImageIntent() }),
        characterIntent({ entityId: 'actor-unknown', imageIntent: validImageIntent() }),
        characterIntent({ imageIntent: null }),
        characterIntent({
          imageIntent: validImageIntent({ desiredShift: '   ' }),
        }),
        characterIntent({
          imageIntent: validImageIntent({ targetEntityId: null }),
        }),
        characterIntent({
          imageIntent: validImageIntent({ targetEntityId: 'actor-unknown' }),
        }),
        characterIntent({
          imageIntent: validImageIntent({ targetEntityId: 'actor-ari' }),
        }),
        characterIntent({
          imageIntent: validImageIntent({ targetEntityId: 'actor-max' }),
        }),
      ],
      storyEntityRefs,
      holderEntityIds: ['actor-max'],
      presentEntityIds: ['actor-player', 'actor-max'],
    });

    expect(drafts).toEqual([]);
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
