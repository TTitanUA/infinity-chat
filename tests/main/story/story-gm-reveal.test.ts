// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  buildStoryRevealBeliefValue,
  STORY_REVEAL_STATE_KEY_PREFIX,
  storyRevealStateKey,
} from '@main/story/story-gm-reveal';
import { storySubjectiveValueSchema } from '@shared/story-subjective';

describe('story GM reveal', () => {
  it('derives a stable per-attribute belief state key', () => {
    expect(storyRevealStateKey('true_identity')).toBe(`${STORY_REVEAL_STATE_KEY_PREFIX}:true_identity`);
    // Re-revealing the same attribute targets the same key (so it updates, not duplicates).
    expect(storyRevealStateKey('  age  ')).toBe(storyRevealStateKey('age'));
  });

  it('builds a schema-valid belief value pinned to the attribute, high confidence', () => {
    const value = buildStoryRevealBeliefValue({ value: '  Анне 40 лет  ', attributeKey: 'age' });

    expect(() => storySubjectiveValueSchema.parse(value)).not.toThrow();
    expect(value.summary).toBe('Анне 40 лет');
    expect(value.aboutAttribute).toBe('age');
    expect(value.confidence).toBeGreaterThanOrEqual(0.9);
    // Reveal carries an explicit GM provenance line so it reads as authored, not extracted.
    expect(value.evidence.length).toBeGreaterThan(0);
  });
});
