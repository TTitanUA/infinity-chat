// @vitest-environment node

import { describe, expect, it } from 'vitest';
import type { MemoryItemRow, StoryEntityRow, StoryEventRow, SummaryRow } from '@main/db/schema';
import {
  toMemoryItemPoint,
  toStoryEntityPoint,
  toStoryEventPoint,
  toSummaryPoint,
} from '@main/memory/semantic-memory-index';
import { qdrantCollections } from '@main/rag/qdrant-collections';

const timestamp = '2026-05-19T10:00:00.000Z';

describe('semantic memory index mappers', () => {
  it('maps story entities to narrative entity points without raw attributes', () => {
    const vector = [0.1, 0.2] as const;
    const row: StoryEntityRow = {
      id: 'entity-1',
      project_id: 'project-1',
      kind_id: 'character',
      name: 'Алиса',
      summary: 'Secret summary',
      visibility: 'assistant-visible',
      status: 'active',
      attributes_json: { secret: 'hidden' },
      created_at: timestamp,
      updated_at: timestamp,
    };

    const mapped = toStoryEntityPoint(row, vector);

    expect(mapped).toEqual({
      collection: qdrantCollections.narrativeEntities,
      point: {
        id: 'entity-1',
        vector: [0.1, 0.2],
        payload: {
          sourceType: 'story-entity',
          entityId: 'entity-1',
          projectId: 'project-1',
          kindId: 'character',
          status: 'active',
          visibility: 'assistant-visible',
        },
      },
    });
    expect(mapped.point.vector).not.toBe(vector);
    expect(mapped.point.payload).not.toHaveProperty('summary');
    expect(mapped.point.payload).not.toHaveProperty('attributes_json');
  });

  it('maps story events to narrative event points with stable backrefs', () => {
    const row: StoryEventRow = {
      id: 'event-1',
      project_id: 'project-1',
      session_id: 'session-1',
      scene_key: 'gate',
      story_time: 'утро',
      status: 'canon',
      summary: 'Raw event summary',
      source_message_id: 'message-1',
      attributes_json: { spoiler: true },
      created_at: timestamp,
    };

    const mapped = toStoryEventPoint(row, [0.3, 0.4]);

    expect(mapped.collection).toBe(qdrantCollections.narrativeEvents);
    expect(mapped.point).toEqual({
      id: 'event-1',
      vector: [0.3, 0.4],
      payload: {
        sourceType: 'story-event',
        eventId: 'event-1',
        projectId: 'project-1',
        sessionId: 'session-1',
        sourceMessageId: 'message-1',
        sceneKey: 'gate',
        status: 'canon',
      },
    });
    expect(mapped.point.payload).not.toHaveProperty('summary');
    expect(mapped.point.payload).not.toHaveProperty('attributes_json');
  });

  it('maps memory items and summaries to their expected collections', () => {
    const memory: MemoryItemRow = {
      id: 'memory-1',
      scope_type: 'project',
      project_id: 'project-1',
      session_id: null,
      type: 'fact',
      status: 'active',
      priority: 3,
      content: 'Raw memory content',
      source_type: 'message',
      source_message_id: 'message-1',
      source_file_id: null,
      pinned: false,
      confidence: 0.8,
      metadata_json: { hidden: true },
      created_at: timestamp,
      updated_at: timestamp,
    };
    const summary: SummaryRow = {
      id: 'summary-1',
      project_id: 'project-1',
      session_id: 'session-1',
      kind: 'session',
      status: 'active',
      content: 'Raw summary content',
      range_start_message_id: 'message-1',
      range_end_message_id: 'message-2',
      metadata_json: { hidden: true },
      created_at: timestamp,
      updated_at: timestamp,
    };

    const memoryPoint = toMemoryItemPoint(memory, [0.5]);
    const summaryPoint = toSummaryPoint(summary, [0.6]);

    expect(memoryPoint).toEqual({
      collection: qdrantCollections.memories,
      point: {
        id: 'memory-1',
        vector: [0.5],
        payload: {
          sourceType: 'memory-item',
          memoryItemId: 'memory-1',
          projectId: 'project-1',
          scopeType: 'project',
          memoryType: 'fact',
          status: 'active',
          sourceMemoryType: 'message',
          sourceMessageId: 'message-1',
          pinned: false,
          priority: 3,
        },
      },
    });
    expect(summaryPoint).toEqual({
      collection: qdrantCollections.conversationContext,
      point: {
        id: 'summary-1',
        vector: [0.6],
        payload: {
          sourceType: 'summary',
          summaryId: 'summary-1',
          projectId: 'project-1',
          sessionId: 'session-1',
          kind: 'session',
          status: 'active',
          rangeStartMessageId: 'message-1',
          rangeEndMessageId: 'message-2',
        },
      },
    });
    expect(memoryPoint.point.payload).not.toHaveProperty('content');
    expect(memoryPoint.point.payload).not.toHaveProperty('metadata_json');
    expect(summaryPoint.point.payload).not.toHaveProperty('content');
    expect(summaryPoint.point.payload).not.toHaveProperty('metadata_json');
  });
});
