// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import {
  assertStoryRerankerSelection,
  createHttpStoryReranker,
  StoryRerankerUnavailableError,
  type StoryRerankerSelection,
} from '@main/story/story-reranker';
import type { StoryCandidate } from '@shared/story-scene-memory';

const SELECTION: StoryRerankerSelection = {
  modelId: 'reranker-1',
  endpoint: 'https://rerank.example.test/v1/rerank',
  apiKey: 'secret',
  model: 'bge-reranker-v2-m3',
};

const CANDIDATES: StoryCandidate[] = [
  { id: '1', kind: 'mem', text: 'Анна не доверяет Максу' },
  { id: '2', kind: 'thread', text: 'кто оставил записку' },
  { id: '3', kind: 'canon', text: 'дед прячет ключ от подвала' },
];

describe('story reranker fail-loud precheck', () => {
  it('throws when the reranker selection is missing or incomplete', () => {
    expect(() => assertStoryRerankerSelection(undefined)).toThrow(StoryRerankerUnavailableError);
    expect(() => assertStoryRerankerSelection({ ...SELECTION, endpoint: '' })).toThrow(
      StoryRerankerUnavailableError,
    );
    expect(() => assertStoryRerankerSelection({ ...SELECTION, model: '' })).toThrow(
      StoryRerankerUnavailableError,
    );
  });

  it('accepts a complete selection', () => {
    expect(() => assertStoryRerankerSelection(SELECTION)).not.toThrow();
  });
});

describe('http story reranker', () => {
  it('ranks candidates by reranker order and applies top-k', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            results: [
              { index: 2, relevance_score: 0.95 },
              { index: 0, relevance_score: 0.71 },
              { index: 1, relevance_score: 0.4 },
            ],
          }),
          { headers: { 'Content-Type': 'application/json' }, status: 200 },
        ),
    );
    const reranker = createHttpStoryReranker({ fetch: fetchImpl });

    const result = await reranker.rerank({
      query: 'что Анна знает про ключ',
      candidates: CANDIDATES,
      selection: SELECTION,
      topK: 2,
    });

    expect(result.selected.map((entry) => entry.candidate.id)).toEqual(['3', '1']);
    expect(result.selected[0]?.score).toBe(0.95);
    expect(result.debug).toMatchObject({
      modelId: 'reranker-1',
      candidateCount: 3,
      topK: 2,
    });
    expect(fetchImpl).toHaveBeenCalledWith(
      SELECTION.endpoint,
      expect.objectContaining({
        body: JSON.stringify({
          model: SELECTION.model,
          query: 'что Анна знает про ключ',
          documents: ['Анна не доверяет Максу', 'кто оставил записку', 'дед прячет ключ от подвала'],
        }),
        method: 'POST',
      }),
    );
  });

  it('rewrites a loopback reranker endpoint to the docker host gateway', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ results: [] }), {
          headers: { 'Content-Type': 'application/json' },
          status: 200,
        }),
    );
    const reranker = createHttpStoryReranker({
      fetch: fetchImpl,
      loopbackHost: 'host.docker.internal',
    });

    await reranker.rerank({
      query: 'q',
      candidates: CANDIDATES,
      selection: { ...SELECTION, endpoint: 'http://127.0.0.1:1234/v1/rerank' },
      topK: 2,
    });

    expect(fetchImpl).toHaveBeenCalledWith(
      'http://host.docker.internal:1234/v1/rerank',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('does not call the reranker for an empty candidate pool', async () => {
    const fetchImpl = vi.fn();
    const reranker = createHttpStoryReranker({ fetch: fetchImpl });

    const result = await reranker.rerank({
      query: 'q',
      candidates: [],
      selection: SELECTION,
      topK: 10,
    });

    expect(result.selected).toEqual([]);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('fails loud (no fallback) when the reranker endpoint errors', async () => {
    const fetchImpl = vi.fn(
      async () => new Response('boom', { status: 500 }),
    );
    const reranker = createHttpStoryReranker({ fetch: fetchImpl });

    await expect(
      reranker.rerank({ query: 'q', candidates: CANDIDATES, selection: SELECTION, topK: 5 }),
    ).rejects.toMatchObject({ code: 'provider_bad_request', status: 500 });
  });
});
