import { describe, expect, it, vi } from 'vitest';
import {
  buildStoryNpcRerankQuery,
  rerankStoryCandidatesForNpcs,
} from '@main/story/story-npc-retrieval';
import type { StoryReranker, StoryRerankerSelection } from '@main/story/story-reranker';
import type { StoryCandidate } from '@shared/story-scene-memory';

const SELECTION: StoryRerankerSelection = {
  modelId: 'r',
  endpoint: 'https://x',
  model: 'bge',
};

const POOL: StoryCandidate[] = [
  { id: '1', kind: 'mem', text: 'a' },
  { id: '2', kind: 'canon', text: 'b' },
];

describe('buildStoryNpcRerankQuery', () => {
  it('joins present signals and skips empty parts', () => {
    expect(
      buildStoryNpcRerankQuery({
        agenda: 'вернуть доверие',
        currentThought: 'он лжёт',
        drive: null,
        beatHint: 'к ссоре',
        visibleAction: 'я вхожу',
        addressees: ['Макс'],
      }),
    ).toBe('вернуть доверие. он лжёт. к ссоре. я вхожу. с кем: Макс');
  });

  it('produces a compact query when most signals are absent', () => {
    expect(
      buildStoryNpcRerankQuery({
        agenda: '',
        currentThought: null,
        drive: null,
        beatHint: null,
        visibleAction: 'я молчу',
        addressees: [],
      }),
    ).toBe('я молчу');
  });
});

describe('rerankStoryCandidatesForNpcs', () => {
  it('reranks the shared pool once per NPC with its own query', async () => {
    const rerank = vi.fn(async (input: { query: string; topK: number }) => ({
      selected: [{ candidate: POOL[0] as StoryCandidate }],
      debug: {
        modelId: 'r',
        query: input.query,
        candidateCount: POOL.length,
        topK: input.topK,
        ranked: [],
      },
    }));
    const reranker: StoryReranker = { rerank };

    const result = await rerankStoryCandidatesForNpcs({
      reranker,
      selection: SELECTION,
      pool: POOL,
      requests: [
        { entityId: 'anna', query: 'q-anna' },
        { entityId: 'max', query: 'q-max' },
      ],
      topK: 5,
    });

    expect([...result.keys()].sort()).toEqual(['anna', 'max']);
    expect(result.get('anna')?.debug.query).toBe('q-anna');
    expect(result.get('max')?.debug.query).toBe('q-max');
    expect(rerank).toHaveBeenCalledTimes(2);
  });
});
