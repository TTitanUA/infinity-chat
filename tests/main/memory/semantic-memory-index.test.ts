// @vitest-environment node

import { randomUUID } from 'node:crypto';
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
    const entityId = randomUUID();
    const row: StoryEntityRow = {
      id: entityId,
      project_id: 'project-1',
      kind_id: 'character',
      label: 'Алиса',
      ref_slug: 'CH_ALISA_1',
      summary: 'Secret summary',
      // Легаси-поле БД (снос entity-visibility): StoryEntityRow ещё требует колонку (миграций
      // нет), но toStoryEntityPoint больше не копирует его в payload семантического индекса.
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
        id: entityId,
        vector: [0.1, 0.2],
        payload: {
          sourceType: 'story-entity',
          entityId,
          projectId: 'project-1',
          kindId: 'character',
          status: 'active',
        },
      },
    });
    expect(mapped.point.vector).not.toBe(vector);
    expect(mapped.point.payload).not.toHaveProperty('summary');
    expect(mapped.point.payload).not.toHaveProperty('attributes_json');
  });

  it('maps story events to narrative event points with stable backrefs', () => {
    const eventId = randomUUID();
    const row: StoryEventRow = {
      id: eventId,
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
      id: eventId,
      vector: [0.3, 0.4],
      payload: {
        sourceType: 'story-event',
        eventId,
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
    const memoryId = randomUUID();
    const summaryId = randomUUID();
    const memory: MemoryItemRow = {
      id: memoryId,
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
      id: summaryId,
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
        id: memoryId,
        vector: [0.5],
        payload: {
          sourceType: 'memory-item',
          memoryItemId: memoryId,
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
        id: summaryId,
        vector: [0.6],
        payload: {
          sourceType: 'summary',
          summaryId,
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

  it('rejects non-UUID row ids before creating Qdrant points', () => {
    const row: StoryEntityRow = {
      id: 'entity-1',
      project_id: 'project-1',
      kind_id: 'character',
      label: 'Алиса',
      ref_slug: 'CH_ALISA_1',
      summary: '',
      // Легаси-поле БД (снос entity-visibility): StoryEntityRow ещё требует колонку.
      visibility: 'private',
      status: 'active',
      attributes_json: {},
      created_at: timestamp,
      updated_at: timestamp,
    };

    expect(() => toStoryEntityPoint(row, [0.1])).toThrow(/semantic point id must be a uuid/i);
  });
});
