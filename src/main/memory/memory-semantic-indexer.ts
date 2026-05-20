import type { MemoryItemRow } from '@main/db/schema';
import { qdrantCollections } from '@main/rag/qdrant-collections';
import type { SemanticIndex } from '@main/rag/semantic-index';
import { toMemoryItemPoint } from './semantic-memory-index';

export type MemoryEmbeddingRuntime = {
  readonly dimensions: number;
  readonly embed: (texts: readonly string[]) => Promise<readonly (readonly number[])[]>;
};

export type MemorySemanticIndexer = {
  readonly upsertItem: (item: MemoryItemRow) => Promise<void>;
  readonly deleteItem: (itemId: string) => Promise<void>;
};

export type MemorySemanticIndexerDependencies = {
  readonly embeddingRuntime: MemoryEmbeddingRuntime;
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

      const [vector] = await dependencies.embeddingRuntime.embed([item.content]);

      if (vector === undefined) {
        throw new Error('Memory embedding runtime returned no vector.');
      }

      const mapped = toMemoryItemPoint(item, vector);

      await dependencies.semanticIndex.upsert(qdrantCollections.memories, [mapped.point]);
    },

    deleteItem(itemId) {
      return dependencies.semanticIndex.deleteByIds(qdrantCollections.memories, [itemId]);
    },
  };
}
