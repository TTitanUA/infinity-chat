import type { QdrantClient } from '@qdrant/js-client-rest';

export const qdrantCollections = {
  knowledgeChunks: 'knowledge_chunks',
  memories: 'memories',
  narrativeEntities: 'narrative_entities',
  narrativeEvents: 'narrative_events',
  conversationContext: 'conversation_context',
} as const;

export async function ensureInfinityCollections(
  client: QdrantClient,
  input: { readonly vectorSize: number },
): Promise<void> {
  const existing = await client.getCollections();
  const names = new Set(existing.collections.map((collection) => collection.name));

  for (const name of Object.values(qdrantCollections)) {
    if (!names.has(name)) {
      await client.createCollection(name, {
        vectors: {
          size: input.vectorSize,
          distance: 'Cosine',
        },
      });
    }
  }
}
