// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createQdrantClient } from '@main/rag/qdrant-client';
import { ensureInfinityCollections, qdrantCollections } from '@main/rag/qdrant-collections';

describe('Qdrant collections', () => {
  it('creates required semantic memory collections', async () => {
    const client = createQdrantClient({
      url: process.env.INFINITY_QDRANT_URL ?? 'http://127.0.0.1:17002',
    });
    const requiredCollectionNames = Object.values(qdrantCollections);
    const beforeCollections = await client.getCollections();
    const namesBeforeTest = new Set(
      beforeCollections.collections.map((collection) => collection.name),
    );

    try {
      await ensureInfinityCollections(client, { vectorSize: 64 });

      const collections = await client.getCollections();
      const names = collections.collections.map((collection) => collection.name);

      expect(names).toEqual(expect.arrayContaining(requiredCollectionNames));
    } finally {
      const afterCollections = await client.getCollections();
      const namesAfterTest = new Set(
        afterCollections.collections.map((collection) => collection.name),
      );
      const collectionsToDelete = requiredCollectionNames.filter(
        (name) => !namesBeforeTest.has(name) && namesAfterTest.has(name),
      );

      await Promise.all(
        collectionsToDelete.map(async (collection) => {
          await client.deleteCollection(collection);
        }),
      );
    }
  });
});
