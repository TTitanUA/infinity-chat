// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { createHttpMemoryReranker } from '@main/chat/http-memory-reranker';

describe('HTTP memory reranker', () => {
  it('posts to the configured full endpoint and maps index-based scores back to candidate ids', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            results: [
              { index: 1, relevance_score: 0.97 },
              { index: 0, relevance_score: 0.51 },
            ],
          }),
          {
            headers: { 'Content-Type': 'application/json' },
            status: 200,
          },
        ),
    );
    const reranker = createHttpMemoryReranker({ fetch: fetchImpl });

    await expect(
      reranker.rerankMemory({
        query: 'что помнит проект',
        reranker: {
          modelId: 'reranker-row-1',
          providerModelId: 'legacy-provider-model-id',
          contextWindow: 4096,
          endpoint: 'https://rerank.example.test/v1/rerank',
          apiKey: 'secret-rerank-key',
          model: 'bge-reranker-v2-m3',
        },
        candidates: [
          {
            id: 'memory-a',
            score: 0.4,
            content: 'first memory',
            scopeType: 'project',
            type: 'fact',
            sourceType: 'manual',
            priority: 0,
            confidence: null,
            metadataJson: {},
          },
          {
            id: 'memory-b',
            score: 0.6,
            content: 'second memory',
            scopeType: 'project',
            type: 'fact',
            sourceType: 'manual',
            priority: 0,
            confidence: null,
            metadataJson: {},
          },
        ],
      }),
    ).resolves.toEqual([
      { id: 'memory-b', score: 0.97 },
      { id: 'memory-a', score: 0.51 },
    ]);

    expect(fetchImpl).toHaveBeenCalledWith(
      'https://rerank.example.test/v1/rerank',
      expect.objectContaining({
        body: JSON.stringify({
          model: 'bge-reranker-v2-m3',
          query: 'что помнит проект',
          documents: ['first memory', 'second memory'],
        }),
        headers: {
          Authorization: 'Bearer secret-rerank-key',
          'Content-Type': 'application/json',
        },
        method: 'POST',
      }),
    );
  });

  it('omits authorization without an API key and skips malformed result entries', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            data: [
              { index: '0', relevance_score: 1 },
              { index: 2, relevance_score: 0.9 },
              { index: 0, relevance_score: '0.8' },
              { id: 'memory-b', score: 0.71 },
              null,
            ],
          }),
          {
            headers: { 'Content-Type': 'application/json' },
            status: 200,
          },
        ),
    );
    const reranker = createHttpMemoryReranker({ fetch: fetchImpl });

    await expect(
      reranker.rerankMemory({
        query: 'query',
        reranker: {
          modelId: 'reranker-row-1',
          providerModelId: 'provider-model-id',
          contextWindow: 4096,
          endpoint: 'https://rerank.example.test/v1/rerank',
          apiKey: '',
          model: 'bge-reranker-v2-m3',
        },
        candidates: [
          {
            id: 'memory-a',
            score: 0.4,
            content: 'first memory',
            scopeType: 'project',
            type: 'fact',
            sourceType: 'manual',
            priority: 0,
            confidence: null,
            metadataJson: {},
          },
          {
            id: 'memory-b',
            score: 0.6,
            content: 'second memory',
            scopeType: 'project',
            type: 'fact',
            sourceType: 'manual',
            priority: 0,
            confidence: null,
            metadataJson: {},
          },
        ],
      }),
    ).resolves.toEqual([{ id: 'memory-a' }, { id: 'memory-b', score: 0.71 }]);

    expect(fetchImpl).toHaveBeenCalledWith(
      'https://rerank.example.test/v1/rerank',
      expect.objectContaining({
        headers: {
          'Content-Type': 'application/json',
        },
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
    const reranker = createHttpMemoryReranker({
      fetch: fetchImpl,
      loopbackHost: 'host.docker.internal',
    });

    await reranker.rerankMemory({
      query: 'query',
      reranker: {
        modelId: 'reranker-row-1',
        providerModelId: 'provider-model-id',
        contextWindow: 4096,
        endpoint: 'http://localhost:1234/v1/rerank',
        apiKey: '',
        model: 'bge-reranker-v2-m3',
      },
      candidates: [],
    });

    expect(fetchImpl).toHaveBeenCalledWith(
      'http://host.docker.internal:1234/v1/rerank',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('reports provider auth errors from non-successful reranker responses', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: 'bad key' }), {
          headers: { 'Content-Type': 'application/json' },
          status: 401,
        }),
    );
    const reranker = createHttpMemoryReranker({ fetch: fetchImpl });

    await expect(
      reranker.rerankMemory({
        query: 'query',
        reranker: {
          modelId: 'reranker-row-1',
          providerModelId: 'provider-model-id',
          contextWindow: 4096,
          endpoint: 'https://rerank.example.test/v1/rerank',
          apiKey: 'wrong-key',
          model: 'bge-reranker-v2-m3',
        },
        candidates: [],
      }),
    ).rejects.toMatchObject({
      code: 'provider_auth',
      status: 401,
    });
  });
});
