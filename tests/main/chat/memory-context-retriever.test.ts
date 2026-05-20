// @vitest-environment node

import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { MemoryItemRow, SummaryRow } from '@main/db/schema';
import { createMemoryContextRetriever } from '@main/chat/memory-context-retriever';
import { qdrantCollections } from '@main/rag/qdrant-collections';

const timestamp = '2026-05-20T10:00:00.000Z';

function memoryRow(overrides: Partial<MemoryItemRow> = {}): MemoryItemRow {
  return {
    id: randomUUID(),
    scope_type: 'project',
    project_id: 'project-1',
    session_id: null,
    type: 'fact',
    status: 'active',
    priority: 0,
    content: 'Память проекта.',
    source_type: 'manual',
    source_message_id: null,
    source_file_id: null,
    pinned: false,
    confidence: null,
    metadata_json: {},
    created_at: timestamp,
    updated_at: timestamp,
    ...overrides,
  };
}

function summaryRow(overrides: Partial<SummaryRow> = {}): SummaryRow {
  return {
    id: randomUUID(),
    project_id: 'project-1',
    session_id: 'session-1',
    kind: 'session',
    status: 'active',
    content: 'Пользователь обсуждает Stage 10 memory.',
    range_start_message_id: null,
    range_end_message_id: null,
    metadata_json: {},
    created_at: timestamp,
    updated_at: timestamp,
    ...overrides,
  };
}

function createDependencies(input: {
  readonly visibleMemory?: readonly MemoryItemRow[];
  readonly byIds?: readonly MemoryItemRow[];
  readonly summary?: SummaryRow | null;
  readonly searchIds?: readonly string[];
}) {
  return {
    repositories: {
      memory: {
        listProjectMemory: vi.fn(async () => [...(input.visibleMemory ?? [])]),
        listMemoryItemsByIds: vi.fn(async () => [...(input.byIds ?? [])]),
      },
      summaries: {
        getActiveSessionSummary: vi.fn(async () => input.summary ?? null),
      },
    },
    embeddingRuntime: {
      dimensions: 2,
      embed: vi.fn(async () => [[0.3, 0.7]]),
    },
    semanticIndex: {
      upsert: vi.fn(),
      deleteByIds: vi.fn(),
      search: vi.fn(async () =>
        (input.searchIds ?? []).map((id, index) => ({ id, score: 1 - index / 10 })),
      ),
    },
  };
}

describe('createMemoryContextRetriever', () => {
  it('returns empty context without repository or Qdrant calls when disabled', async () => {
    const deps = createDependencies({});
    const retriever = createMemoryContextRetriever(deps);

    const context = await retriever.retrieve({
      projectId: 'project-1',
      sessionId: 'session-1',
      query: 'Что помнить?',
      enabled: false,
    });

    expect(context).toEqual({
      pinnedItems: [],
      relevantItems: [],
      summary: null,
      messages: [],
    });
    expect(deps.repositories.memory.listProjectMemory).not.toHaveBeenCalled();
    expect(deps.semanticIndex.search).not.toHaveBeenCalled();
  });

  it('builds pinned memory, relevant memory, and active summary messages in order', async () => {
    const pinned = memoryRow({
      id: randomUUID(),
      pinned: true,
      content: 'Пользователь любит короткие ответы.',
    });
    const relevant = memoryRow({
      id: randomUUID(),
      content: 'Проект называется Infinity Chat.',
    });
    const summary = summaryRow();
    const deps = createDependencies({
      visibleMemory: [pinned, relevant],
      byIds: [relevant],
      searchIds: [relevant.id],
      summary,
    });
    const retriever = createMemoryContextRetriever(deps);

    const context = await retriever.retrieve({
      projectId: 'project-1',
      sessionId: 'session-1',
      query: 'Как отвечать?',
      enabled: true,
    });

    expect(deps.repositories.memory.listProjectMemory).toHaveBeenCalledWith({
      projectId: 'project-1',
      sessionId: 'session-1',
    });
    expect(deps.embeddingRuntime.embed).toHaveBeenCalledWith(['Как отвечать?']);
    expect(deps.semanticIndex.search).toHaveBeenCalledWith(qdrantCollections.memories, {
      vector: [0.3, 0.7],
      limit: expect.any(Number),
      filter: { projectId: 'project-1', status: 'active' },
    });
    expect(deps.repositories.memory.listMemoryItemsByIds).toHaveBeenCalledWith([relevant.id]);
    expect(deps.repositories.summaries.getActiveSessionSummary).toHaveBeenCalledWith('session-1');
    expect(context.pinnedItems).toEqual([pinned]);
    expect(context.relevantItems).toEqual([relevant]);
    expect(context.summary).toBe(summary);
    expect(context.messages.map((message) => message.content)).toEqual([
      expect.stringContaining('Закрепленная память Infinity Chat.'),
      expect.stringContaining('Релевантная память Infinity Chat.'),
      expect.stringContaining('Активное summary текущей сессии.'),
    ]);
    expect(context.messages[0]?.content).toContain(
      'Если запись конфликтует с последними сообщениями, явно уточни у пользователя.',
    );
  });

  it('fetches canonical rows after Qdrant and filters inactive, invisible, and pinned duplicates', async () => {
    const pinned = memoryRow({ pinned: true, content: 'Pinned duplicate.' });
    const relevant = memoryRow({ content: 'Visible relevant.' });
    const deleted = memoryRow({ status: 'deleted', content: 'Deleted.' });
    const otherProject = memoryRow({ project_id: 'project-2', content: 'Other project.' });
    const otherSession = memoryRow({
      scope_type: 'session',
      session_id: 'session-2',
      content: 'Other session.',
    });
    const deps = createDependencies({
      visibleMemory: [pinned, relevant],
      byIds: [pinned, deleted, otherProject, otherSession, relevant],
      searchIds: [pinned.id, deleted.id, otherProject.id, otherSession.id, relevant.id],
    });
    const retriever = createMemoryContextRetriever(deps);

    const context = await retriever.retrieve({
      projectId: 'project-1',
      sessionId: 'session-1',
      query: 'Infinity',
      enabled: true,
    });

    expect(context.relevantItems).toEqual([relevant]);
    expect(context.messages).toHaveLength(2);
    expect(context.messages[1]?.content).toContain('Visible relevant.');
    expect(context.messages[1]?.content).not.toContain('Deleted.');
    expect(context.messages[1]?.content).not.toContain('Other project.');
    expect(context.messages[1]?.content).not.toContain('Other session.');
    expect(context.messages[1]?.content).not.toContain('Pinned duplicate.');
  });

  it('caps pinned memory to 12, relevant memory to 6, and relevant content to about 6000 chars', async () => {
    const pinned = Array.from({ length: 14 }, (_, index) =>
      memoryRow({ pinned: true, priority: index, content: `Pinned ${index}` }),
    );
    const relevant = Array.from({ length: 8 }, (_, index) =>
      memoryRow({ content: `${index}: ${'x'.repeat(1500)}` }),
    );
    const deps = createDependencies({
      visibleMemory: [...pinned, ...relevant],
      byIds: relevant,
      searchIds: relevant.map((item) => item.id),
    });
    const retriever = createMemoryContextRetriever(deps);

    const context = await retriever.retrieve({
      projectId: 'project-1',
      sessionId: 'session-1',
      query: 'много памяти',
      enabled: true,
    });

    expect(context.pinnedItems).toHaveLength(12);
    expect(context.relevantItems.length).toBeLessThanOrEqual(6);
    const relevantMessage = context.messages.find((message) =>
      message.content.startsWith('Релевантная память Infinity Chat.'),
    );
    expect(relevantMessage?.content.length).toBeLessThanOrEqual(6400);
  });
});
