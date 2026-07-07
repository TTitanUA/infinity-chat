import { describe, expect, it } from 'vitest';
import {
  storyCharacterAgentImageIntentSchema,
  storyCharacterAgentIntentSchema,
} from '@shared/story-character-intent';

describe('story character intent shared schemas', () => {
  it('parses typed image intent entity ids and defaults them to null', () => {
    expect(
      storyCharacterAgentImageIntentSchema.parse({
        audience: 'Hero',
        targetEntityId: 'actor-hero',
        about: 'self',
        aboutEntityId: null,
        desiredShift: 'Appear calm.',
        method: 'Short answer.',
      }),
    ).toEqual({
      audience: 'Hero',
      targetEntityId: 'actor-hero',
      about: 'self',
      aboutEntityId: null,
      desiredShift: 'Appear calm.',
      method: 'Short answer.',
    });

    expect(
      storyCharacterAgentImageIntentSchema.parse({
        desiredShift: 'Appear calm.',
      }),
    ).toMatchObject({
      audience: '',
      targetEntityId: null,
      about: 'self',
      aboutEntityId: null,
      desiredShift: 'Appear calm.',
      method: '',
    });
  });

  it('rejects unknown fields in image intent payloads', () => {
    expect(
      storyCharacterAgentImageIntentSchema.safeParse({
        audience: 'Hero',
        targetEntityId: 'actor-hero',
        about: 'self',
        aboutEntityId: null,
        desiredShift: 'Appear calm.',
        method: 'Short answer.',
        privateReasoning: 'Should not be accepted.',
      }).success,
    ).toBe(false);
  });

  it('parses bounded psyche self-report signals', () => {
    const parsed = storyCharacterAgentIntentSchema.parse({
      entityId: 'actor-max',
      displayName: 'Max',
      intent: 'Max keeps his mask stable.',
      publicIntent: 'Max looks calm.',
      psycheSignals: [
        {
          targetEntityId: 'actor-hero',
          kind: 'sentiment',
          stateKey: 'warmth',
          summary: 'Max becomes a little less hostile toward Hero.',
          evidence: ['Hero returned the key instead of pocketing it.'],
          confidence: 0.72,
          polarity: 0.3,
          band: 1,
          rationale: 'This is Max reporting his own shift, not narrator inference.',
        },
      ],
    });

    expect(parsed.psycheSignals).toEqual([
      expect.objectContaining({
        targetEntityId: 'actor-hero',
        kind: 'sentiment',
        stateKey: 'warmth',
        summary: 'Max becomes a little less hostile toward Hero.',
        confidence: 0.72,
      }),
    ]);
  });

  it('accepts drive psyche self-report signals', () => {
    const parsed = storyCharacterAgentIntentSchema.parse({
      entityId: 'actor-max',
      displayName: 'Max',
      intent: 'Max restrains his first impulse.',
      publicIntent: 'Max stays measured.',
      psycheSignals: [
        {
          targetEntityId: 'actor-hero',
          kind: 'drive',
          stateKey: 'control-mask',
          summary: 'Max wants to keep control of the negotiation.',
          evidence: ['He keeps redirecting the conversation.'],
          confidence: 0.74,
          polarity: 0.2,
          band: null,
          rationale: 'Persistent private motivation from the agent self-report.',
        },
      ],
    });

    expect(parsed.psycheSignals).toEqual([
      expect.objectContaining({
        targetEntityId: 'actor-hero',
        kind: 'drive',
        stateKey: 'control-mask',
        summary: 'Max wants to keep control of the negotiation.',
      }),
    ]);
  });

  it('rejects unbounded psyche signal payloads', () => {
    expect(
      storyCharacterAgentIntentSchema.safeParse({
        entityId: 'actor-max',
        displayName: 'Max',
        psycheSignals: [
          {
            targetEntityId: 'actor-hero',
            kind: 'mood',
            summary: 'Mood is not a persisted subjective kind.',
          },
        ],
      }).success,
    ).toBe(false);
  });
});
