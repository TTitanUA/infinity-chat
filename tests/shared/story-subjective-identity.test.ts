import { describe, expect, it } from 'vitest';
import {
  STORY_CURRENT_THOUGHT_STATE_KEY,
  STORY_DRIVE_STATE_KEY,
  STORY_SUBJECTIVE_DEFAULT_STATE_KEY,
  assertStorySubjectiveIdentity,
  normalizeStorySubjectiveIdentity,
} from '@shared/story-subjective-identity';

describe('story subjective identity invariants', () => {
  it('normalizes self-only kinds to the canonical self/default slot', () => {
    expect(STORY_CURRENT_THOUGHT_STATE_KEY).toBe(STORY_SUBJECTIVE_DEFAULT_STATE_KEY);
    expect(STORY_DRIVE_STATE_KEY).toBe(STORY_SUBJECTIVE_DEFAULT_STATE_KEY);

    expect(
      normalizeStorySubjectiveIdentity({
        holderEntityId: 'actor-max',
        targetEntityId: 'actor-player',
        kind: 'currentThought',
        stateKey: 'surface-focus',
      }),
    ).toMatchObject({
      targetEntityId: null,
      kind: 'currentThought',
      stateKey: STORY_CURRENT_THOUGHT_STATE_KEY,
    });

    expect(
      normalizeStorySubjectiveIdentity({
        holderEntityId: 'actor-max',
        targetEntityId: 'actor-player',
        kind: 'drive',
        stateKey: 'power-mask',
      }),
    ).toMatchObject({
      targetEntityId: null,
      kind: 'drive',
      stateKey: STORY_DRIVE_STATE_KEY,
    });
  });

  it('rejects directed kinds without a target', () => {
    for (const kind of ['sentiment', 'desiredImage', 'belief'] as const) {
      expect(() =>
        normalizeStorySubjectiveIdentity({
          holderEntityId: 'actor-max',
          targetEntityId: null,
          kind,
          stateKey: 'default',
        }),
      ).toThrow(/requires a target/i);
    }
  });

  it('allows phantom without a target — a proposition phantom has no target entity', () => {
    const propositionPhantom = {
      holderEntityId: 'actor-max',
      targetEntityId: null,
      kind: 'phantom' as const,
      stateKey: 'phantom:proposition:causa',
    };

    expect(normalizeStorySubjectiveIdentity(propositionPhantom)).toBe(propositionPhantom);
  });

  it('rejects self-targets for directed non-self kinds and allows self belief', () => {
    for (const kind of ['sentiment', 'phantom', 'desiredImage'] as const) {
      expect(() =>
        normalizeStorySubjectiveIdentity({
          holderEntityId: 'actor-max',
          targetEntityId: 'actor-max',
          kind,
          stateKey: 'self',
        }),
      ).toThrow(/cannot target its holder/i);
    }

    const selfBelief = {
      holderEntityId: 'actor-max',
      targetEntityId: 'actor-max',
      kind: 'belief' as const,
      stateKey: 'self-image',
    };

    expect(normalizeStorySubjectiveIdentity(selfBelief)).toBe(selfBelief);
  });

  it('asserts already-normalized self-only identities', () => {
    expect(() =>
      assertStorySubjectiveIdentity({
        holderEntityId: 'actor-max',
        targetEntityId: null,
        kind: 'currentThought',
        stateKey: STORY_CURRENT_THOUGHT_STATE_KEY,
      }),
    ).not.toThrow();

    expect(() =>
      assertStorySubjectiveIdentity({
        holderEntityId: 'actor-max',
        targetEntityId: 'actor-player',
        kind: 'currentThought',
        stateKey: STORY_CURRENT_THOUGHT_STATE_KEY,
      }),
    ).toThrow(/must use targetEntityId null/i);

    expect(() =>
      assertStorySubjectiveIdentity({
        holderEntityId: 'actor-max',
        targetEntityId: null,
        kind: 'drive',
        stateKey: 'power-mask',
      }),
    ).toThrow(/must use stateKey "default"/i);
  });
});
