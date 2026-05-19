// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createLocalHashEmbeddingRuntime } from '@main/rag/local-embedding-runtime';

describe('local hash embedding runtime', () => {
  it('creates deterministic normalized vectors without provider access', async () => {
    const runtime = createLocalHashEmbeddingRuntime();
    const first = await runtime.embed(['same text']);
    const second = await runtime.embed(['same text']);

    expect(runtime).toMatchObject({
      name: 'local-hash-v1',
      version: '1',
      dimensions: 64,
    });
    expect(first).toEqual(second);
    expect(first[0]).toHaveLength(64);
    expect(first[0]?.some((value) => value !== 0)).toBe(true);
  });
});
