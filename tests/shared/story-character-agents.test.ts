import { describe, expect, it } from 'vitest';
import { storyCharacterAgentIntentSchema } from '@shared/story-character-agents';

describe('story character agent shared schemas', () => {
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

  it('rejects unbounded psyche signal payloads', () => {
    expect(
      storyCharacterAgentIntentSchema.safeParse({
        entityId: 'actor-max',
        displayName: 'Max',
        psycheSignals: [
          {
            targetEntityId: 'actor-hero',
            kind: 'drive',
            summary: 'Drive is not a Stage 6.1 persisted kind.',
          },
        ],
      }).success,
    ).toBe(false);
  });
});
