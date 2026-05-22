import type { MemoryItemRow } from '@main/db/schema';
import type { EmbeddingRuntime } from '@main/rag/embedding-runtime';
import { assertEmbeddingBatchDimensions } from '@main/rag/embedding-runtime';
import { qdrantCollections } from '@main/rag/qdrant-collections';
import type { SemanticIndex } from '@main/rag/semantic-index';
import { toMemoryItemPoint } from './semantic-memory-index';

export type { EmbeddingRuntime as MemoryEmbeddingRuntime } from '@main/rag/embedding-runtime';

export type MemorySemanticIndexer = {
  readonly upsertItem: (item: MemoryItemRow) => Promise<void>;
  readonly deleteItem: (itemId: string) => Promise<void>;
};

export type MemorySemanticIndexerDependencies = {
  readonly embeddingRuntime: EmbeddingRuntime;
  readonly semanticIndex: SemanticIndex;
};

export function createMemorySemanticIndexer(
  dependencies: MemorySemanticIndexerDependencies,
): MemorySemanticIndexer {
  return {
    async upsertItem(item) {
      if (item.status !== 'active') {
        await this.deleteItem(item.id);
        return;
      }

      const vectors = await dependencies.embeddingRuntime.embed([item.content]);
      assertEmbeddingBatchDimensions(vectors, 1, dependencies.embeddingRuntime.dimensions);
      const [vector] = vectors;

      if (vector === undefined) {
        throw new Error('Memory embedding runtime returned no vector.');
      }

      const mapped = toMemoryItemPoint(item, vector, dependencies.embeddingRuntime.metadata);

      await dependencies.semanticIndex.upsert(qdrantCollections.memories, [mapped.point]);
    },

    deleteItem(itemId) {
      return dependencies.semanticIndex.deleteByIds(qdrantCollections.memories, [itemId]);
    },
  };
}
