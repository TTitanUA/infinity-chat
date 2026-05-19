// @vitest-environment node

import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { createQdrantClient } from '@main/rag/qdrant-client';
import { createQdrantSemanticIndex } from '@main/rag/semantic-index';

const qdrantUrl = process.env.INFINITY_QDRANT_URL ?? 'http://127.0.0.1:17002';

describe('Qdrant semantic index', () => {
  const client = createQdrantClient({ url: qdrantUrl });
  const createdCollections = new Set<string>();

  afterEach(async () => {
    await Promise.all(
      [...createdCollections].map(async (collection) => {
        try {
          await client.deleteCollection(collection);
        } catch {
          // Temporary collection cleanup is best-effort after each test.
        }
      }),
    );
    createdCollections.clear();
  });

  it('upserts, searches with scalar filters, and deletes points', async () => {
    const collection = `semantic_index_test_${randomUUID().replaceAll('-', '_')}`;
    createdCollections.add(collection);

    await client.createCollection(collection, {
      vectors: {
        size: 4,
        distance: 'Cosine',
      },
    });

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
  });
});
