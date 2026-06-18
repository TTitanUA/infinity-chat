// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  STORY_AUTHORED_SENTIMENT_STATE_KEY,
  buildStoryAuthoredSentimentValue,
} from '@main/story/story-authored-perspective';

describe('buildStoryAuthoredSentimentValue', () => {
  it('uses a stable baseline state key shared with the renderer', () => {
    expect(STORY_AUTHORED_SENTIMENT_STATE_KEY).toBe('baseline');
  });

  it('trims the summary and tags it as authored', () => {
    const value = buildStoryAuthoredSentimentValue({
      summary: '  Опекает младшего брата.  ',
      band: 2,
    });

    expect(value.summary).toBe('Опекает младшего брата.');
    expect(value.evidence).toEqual(['Задано автором']);
    expect(value.confidence).toBe(0.9);
    expect(value.details).toEqual({});
    expect(value.aboutAttribute).toBeNull();
  });

  it('derives polarity from the warmth band and clamps to [-1, 1]', () => {
    expect(buildStoryAuthoredSentimentValue({ summary: 'x', band: 3 }).polarity).toBe(1);
    expect(buildStoryAuthoredSentimentValue({ summary: 'x', band: -3 }).polarity).toBe(-1);
    expect(buildStoryAuthoredSentimentValue({ summary: 'x', band: 1 }).polarity).toBeCloseTo(1 / 3);
  });

  it('falls back to neutral polarity when no band is set', () => {
    const value = buildStoryAuthoredSentimentValue({ summary: 'x', band: null });

    expect(value.band).toBeNull();
    expect(value.polarity).toBe(0);
  });

  it('produces a value that satisfies the shared subjective value schema', async () => {
    const { storySubjectiveValueSchema } = await import('@shared/story-subjective');

    expect(() =>
      storySubjectiveValueSchema.parse(
        buildStoryAuthoredSentimentValue({ summary: 'Доверяет.', band: 1 }),
      ),
    ).not.toThrow();
  });
});
