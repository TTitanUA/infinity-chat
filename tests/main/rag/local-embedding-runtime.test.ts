// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createLocalEmbeddingRuntime } from '@main/rag/local-embedding-runtime';

describe('local embedding runtime', () => {
  it('returns deterministic normalized vectors without provider settings', async () => {
    const runtime = createLocalEmbeddingRuntime();
    const first = await runtime.embedText('локальный RAG');
    const second = await runtime.embedText('локальный RAG');
    const magnitude = Math.sqrt(first.vector.reduce((sum, value) => sum + value * value, 0));

    expect(first.runtime).toBe('local-hash-v1');
    expect(first.dimension).toBe(64);
    expect(first.vector).toEqual(second.vector);
    expect(magnitude).toBeCloseTo(1, 5);
  });
});
