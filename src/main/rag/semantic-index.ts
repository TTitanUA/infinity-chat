import type { QdrantClient, Schemas } from '@qdrant/js-client-rest';

type SemanticPayloadValue = string | number | boolean | null;
type SemanticFilterValue = string | number | boolean;

export interface SemanticPoint {
  readonly id: string;
  readonly vector: readonly number[];
  readonly payload: Record<string, SemanticPayloadValue>;
}

export interface SemanticIndex {
  readonly upsert: (collection: string, points: readonly SemanticPoint[]) => Promise<void>;
  readonly search: (
    collection: string,
    input: {
      readonly vector: readonly number[];
      readonly limit: number;
      readonly filter?: Record<string, SemanticFilterValue>;
    },
  ) => Promise<readonly { readonly id: string; readonly score: number }[]>;
  readonly deleteByIds: (collection: string, ids: readonly string[]) => Promise<void>;
}

export function createQdrantSemanticIndex(client: QdrantClient): SemanticIndex {
  return {
    async upsert(collection, points) {
      if (points.length === 0) {
        return;
      }

      await client.upsert(collection, {
        wait: true,
        points: points.map((point) => ({
          id: point.id,
          vector: [...point.vector],
          payload: point.payload,
        })),
      });
    },

    async search(collection, input) {
      const filter = toQdrantFilter(input.filter);
      const results = await client.search(collection, {
        vector: [...input.vector],
        limit: input.limit,
        ...(filter === undefined ? {} : { filter }),
        with_payload: false,
        with_vector: false,
      });

      return results.map((result) => ({
        id: String(result.id),
        score: result.score,
      }));
    },

    async deleteByIds(collection, ids) {
      if (ids.length === 0) {
        return;
      }

      await client.delete(collection, {
        wait: true,
        points: [...ids],
      });
    },
  };
}

function toQdrantFilter(
  filter?: Record<string, SemanticFilterValue>,
): Schemas['Filter'] | undefined {
  if (filter === undefined || Object.keys(filter).length === 0) {
    return undefined;
  }

  return {
    must: Object.entries(filter).map(([key, value]) => ({
      key,
      match: {
        value,
      },
    })),
  };
}
