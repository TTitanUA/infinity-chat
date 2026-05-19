// @vitest-environment node

import { randomUUID } from 'node:crypto';
import type { QdrantClient } from '@qdrant/js-client-rest';
import { describe, expect, it, vi } from 'vitest';
import { createQdrantClient } from '@main/rag/qdrant-client';
import { createQdrantSemanticIndex } from '@main/rag/semantic-index';

const qdrantUrl = process.env.INFINITY_QDRANT_URL ?? 'http://127.0.0.1:17002';

describe('Qdrant semantic index', () => {
  const client = createQdrantClient({ url: qdrantUrl });

  it('treats empty upsert and delete requests as no-ops', async () => {
    const fakeClient = {
      upsert: vi.fn(),
      delete: vi.fn(),
    } as unknown as QdrantClient;
    const index = createQdrantSemanticIndex(fakeClient);

    await expect(index.upsert('unused_collection', [])).resolves.toBeUndefined();
    await expect(index.deleteByIds('unused_collection', [])).resolves.toBeUndefined();

    expect(fakeClient.upsert).not.toHaveBeenCalled();
    expect(fakeClient.delete).not.toHaveBeenCalled();
  });

  it('upserts, searches with scalar filters, and deletes points', async () => {
    const collection = `semantic_index_test_${randomUUID().replaceAll('-', '_')}`;
    let collectionCreated = false;

    try {
      await client.createCollection(collection, {
        vectors: {
          size: 4,
          distance: 'Cosine',
        },
      });
      collectionCreated = true;

      const index = createQdrantSemanticIndex(client);
      const matchingFirstId = randomUUID();
      const matchingSecondId = randomUUID();
      const differentProjectId = randomUUID();

      await index.upsert(collection, [
        {
          id: matchingSecondId,
          vector: [0.8, 0.2, 0, 0],
          payload: {
            projectId: 'project-a',
            sourceType: 'file',
          },
        },
        {
          id: matchingFirstId,
          vector: [1, 0, 0, 0],
          payload: {
            projectId: 'project-a',
            sourceType: 'file',
          },
        },
        {
          id: differentProjectId,
          vector: [1, 0, 0, 0],
          payload: {
            projectId: 'project-b',
            sourceType: 'file',
          },
        },
      ]);

      const filteredResults = await index.search(collection, {
        vector: [1, 0, 0, 0],
        limit: 10,
        filter: {
          projectId: 'project-a',
          sourceType: 'file',
        },
      });

      expect(filteredResults.map((result) => result.id)).toEqual([
        matchingFirstId,
        matchingSecondId,
      ]);
      expect(filteredResults[0]?.score).toBeGreaterThanOrEqual(filteredResults[1]?.score ?? 0);

      await index.deleteByIds(collection, [matchingFirstId]);

      const remainingResults = await index.search(collection, {
        vector: [1, 0, 0, 0],
        limit: 10,
        filter: {
          projectId: 'project-a',
          sourceType: 'file',
        },
      });

      expect(remainingResults.map((result) => result.id)).toEqual([matchingSecondId]);
    } finally {
      if (collectionCreated) {
        await client.deleteCollection(collection);
      }
    }
  });
});
