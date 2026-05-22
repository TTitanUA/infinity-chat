// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { createLocalHashEmbeddingRuntime } from '@main/rag/local-embedding-runtime';
import { createTransformersLocalEmbeddingRuntime } from '@main/rag/embedding-runtime';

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

  it('marks hash embeddings as fallback runtime metadata', async () => {
    const runtime = createLocalHashEmbeddingRuntime();
    const [vector] = await runtime.embed(['same text']);

    expect(runtime.metadata).toEqual({
      kind: 'hash-fallback',
      model: 'local-hash',
      name: 'local-hash-v1',
      version: '1',
      dimensions: 64,
      localOnly: true,
    });
    expect(runtime.isFallback).toBe(true);
    expect(vector).toHaveLength(64);
  });

  it('creates normalized vectors through a local-only Transformers feature extractor', async () => {
    const env: Record<string, unknown> = {};
    const extractor = vi.fn(async (texts: readonly string[]) => ({
      tolist: () => texts.map(() => [0.6, 0.8, 0]),
    }));
    const pipeline = vi.fn(async () => extractor);
    const runtime = createTransformersLocalEmbeddingRuntime({
      dimensions: 3,
      loadTransformers: async () => ({ env, pipeline }),
      model: 'local/test-embedder',
      localModelPath: 'F:\\models\\embeddings',
      cacheDir: 'F:\\models\\cache',
    });

    await expect(runtime.embed(['alpha', 'beta'])).resolves.toEqual([
      [0.6, 0.8, 0],
      [0.6, 0.8, 0],
    ]);
    expect(env).toMatchObject({
      allowRemoteModels: false,
      localModelPath: 'F:\\models\\embeddings',
      cacheDir: 'F:\\models\\cache',
    });
    expect(pipeline).toHaveBeenCalledWith('feature-extraction', 'local/test-embedder', {
      dtype: 'fp32',
    });
    expect(extractor).toHaveBeenCalledWith(['alpha', 'beta'], {
      pooling: 'mean',
      normalize: true,
    });
    expect(runtime.metadata).toMatchObject({
      kind: 'transformers-local',
      model: 'local/test-embedder',
      dimensions: 3,
      localOnly: true,
    });
    expect(runtime.isFallback).toBe(false);
  });
});
