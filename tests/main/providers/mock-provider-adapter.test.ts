// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createMockProviderAdapter } from '@main/providers/mock-provider-adapter';

describe('mock provider adapter', () => {
  it('lists deterministic mock models', async () => {
    const adapter = createMockProviderAdapter();

    await expect(adapter.listModels({ providerId: 'provider-1', settings: {} })).resolves.toEqual([
      {
        name: 'mock-chat',
        modelType: 'chat',
        contextWindow: 8192,
        supportsStreaming: true,
        supportsVision: false,
        supportsEmbeddings: false,
      },
      {
        name: 'mock-embeddings',
        modelType: 'embedding',
        contextWindow: null,
        supportsStreaming: false,
        supportsVision: false,
        supportsEmbeddings: true,
      },
      {
        name: 'mock-vision',
        modelType: 'vision',
        contextWindow: 8192,
        supportsStreaming: false,
        supportsVision: true,
        supportsEmbeddings: false,
      },
      {
        name: 'mock-reranker',
        modelType: 'reranker',
        contextWindow: 4096,
        supportsStreaming: false,
        supportsVision: false,
        supportsEmbeddings: false,
      },
    ]);
  });

  it('streams a deterministic response in content deltas', async () => {
    const adapter = createMockProviderAdapter({ chunkSize: 6 });
    const chunks: string[] = [];

    for await (const event of adapter.streamChat({
      providerId: 'provider-1',
      model: 'mock-chat',
      messages: [{ role: 'user', content: 'Привет' }],
      settings: {},
      signal: new AbortController().signal,
    })) {
      if (event.type === 'delta') {
        chunks.push(event.delta);
      }
    }

    expect(chunks.join('')).toBe('Mock ответ: Привет');
  });
});
