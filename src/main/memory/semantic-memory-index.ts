import type { MemoryItemRow, StoryEntityRow, StoryEventRow, SummaryRow } from '@main/db/schema';
import type { EmbeddingRuntimeMetadata } from '@main/rag/embedding-runtime';
import { embeddingRuntimePayloadFromMetadata } from '@main/rag/embedding-runtime';
import { qdrantCollections } from '@main/rag/qdrant-collections';
import type { SemanticPoint } from '@main/rag/semantic-index';

type SemanticCollection = (typeof qdrantCollections)[keyof typeof qdrantCollections];
type SemanticPayloadValue = string | number | boolean | null;

export type SemanticIndexedPoint = {
  readonly collection: SemanticCollection;
  readonly point: SemanticPoint;
};

type Payload = Record<string, SemanticPayloadValue>;

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function assertQdrantPointId(id: string): string {
  if (!uuidPattern.test(id)) {
    throw new Error('Semantic point id must be a UUID.');
  }

  return id;
}

function copyVector(vector: readonly number[]): number[] {
  return [...vector];
}

function withOptionalPayload(
  payload: Payload,
  values: Record<string, SemanticPayloadValue | undefined>,
): Payload {
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== null) {
      payload[key] = value;
    }
  }

  return payload;
}

export function toStoryEntityPoint(
  row: StoryEntityRow,
  vector: readonly number[],
): SemanticIndexedPoint {
  const pointId = assertQdrantPointId(row.id);

  return {
    collection: qdrantCollections.narrativeEntities,
    point: {
      id: pointId,
      vector: copyVector(vector),
      payload: {
        sourceType: 'story-entity',
        entityId: pointId,
        projectId: row.project_id,
        kindId: row.kind_id,
        status: row.status,
        visibility: row.visibility,
      },
    },
  };
}

export function toStoryEventPoint(
  row: StoryEventRow,
  vector: readonly number[],
): SemanticIndexedPoint {
  const pointId = assertQdrantPointId(row.id);

  return {
    collection: qdrantCollections.narrativeEvents,
    point: {
      id: pointId,
      vector: copyVector(vector),
      payload: withOptionalPayload(
        {
          sourceType: 'story-event',
          eventId: pointId,
          projectId: row.project_id,
          status: row.status,
        },
        {
          sessionId: row.session_id,
          sourceMessageId: row.source_message_id,
          sceneKey: row.scene_key,
        },
      ),
    },
  };
}

export function toMemoryItemPoint(
  row: MemoryItemRow,
  vector: readonly number[],
  runtimeMetadata?: EmbeddingRuntimeMetadata,
): SemanticIndexedPoint {
  const pointId = assertQdrantPointId(row.id);

  return {
    collection: qdrantCollections.memories,
    point: {
      id: pointId,
      vector: copyVector(vector),
      payload: withOptionalPayload(
        {
          sourceType: 'memory-item',
          memoryItemId: pointId,
          scopeType: row.scope_type,
          memoryType: row.type,
          status: row.status,
          sourceMemoryType: row.source_type,
          pinned: row.pinned,
          priority: row.priority,
          ...(runtimeMetadata === undefined
            ? {}
            : embeddingRuntimePayloadFromMetadata(runtimeMetadata)),
        },
        {
          projectId: row.project_id,
          sessionId: row.session_id,
          sourceMessageId: row.source_message_id,
          sourceFileId: row.source_file_id,
        },
      ),
    },
  };
}

export function toSummaryPoint(row: SummaryRow, vector: readonly number[]): SemanticIndexedPoint {
  const pointId = assertQdrantPointId(row.id);

  return {
    collection: qdrantCollections.conversationContext,
    point: {
      id: pointId,
      vector: copyVector(vector),
      payload: withOptionalPayload(
        {
          sourceType: 'summary',
          summaryId: pointId,
          projectId: row.project_id,
          kind: row.kind,
          status: row.status,
        },
        {
          sessionId: row.session_id,
          rangeStartMessageId: row.range_start_message_id,
          rangeEndMessageId: row.range_end_message_id,
        },
      ),
    },
  };
}
