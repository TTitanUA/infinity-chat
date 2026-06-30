import { describe, expect, it } from 'vitest';
import type { StoryCandidate } from '@shared/story-scene-memory';
import { dedupeStoryTopKCandidates } from '@main/story/story-candidate-dedup';

function candidate(id: string, text: string): StoryCandidate {
  return { id, kind: 'mem', text };
}

describe('dedupeStoryTopKCandidates', () => {
  it('keeps the first of exact-duplicate lines (only punctuation differs)', () => {
    const result = dedupeStoryTopKCandidates([
      candidate('a', 'Анна закрыла дверь.'),
      candidate('b', 'Анна закрыла дверь'),
    ]);

    expect(result.map((entry) => entry.id)).toEqual(['a']);
  });

  it('drops a paraphrase of an already-kept fact (root similarity ≥ 0.86)', () => {
    const result = dedupeStoryTopKCandidates([
      candidate('a', 'Анна устала на работе'),
      candidate('b', 'Анна устала от работы'),
    ]);

    expect(result.map((entry) => entry.id)).toEqual(['a']);
  });

  it('keeps semantically distinct candidates', () => {
    const result = dedupeStoryTopKCandidates([
      candidate('a', 'Анна устала на работе'),
      candidate('b', 'Борис уехал в город'),
    ]);

    expect(result.map((entry) => entry.id)).toEqual(['a', 'b']);
  });

  it('preserves rerank order and keeps the higher-ranked survivor', () => {
    const result = dedupeStoryTopKCandidates([
      candidate('high', 'Анна боится высоты после маяка'),
      candidate('mid', 'Борис уехал в город'),
      candidate('dup', 'Анна боится высоты после маяка.'),
    ]);

    expect(result.map((entry) => entry.id)).toEqual(['high', 'mid']);
  });

  it('returns an empty list unchanged', () => {
    expect(dedupeStoryTopKCandidates([])).toEqual([]);
  });
});
