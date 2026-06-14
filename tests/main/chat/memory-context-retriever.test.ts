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
  readonly searchByFilter?: (input: {
    readonly filter?: Record<string, string | number | boolean>;
  }) => readonly string[];
}) {
  return {
    repositories: {
      memory: {
        listProjectMemory: vi.fn(async () => [...(input.visibleMemory ?? [])]),
        listMemoryItemsByIds: vi.fn(async (ids: readonly string[]) => {
          const byId = new Map((input.byIds ?? []).map((item) => [item.id, item]));

          return ids.flatMap((id) => {
            const item = byId.get(id);

            return item === undefined ? [] : [item];
          });
        }),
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
      search: vi.fn(
        async (
          _collection,
          searchInput: {
            readonly limit: number;
            readonly filter?: Record<string, string | number | boolean>;
          },
        ) =>
          (input.searchByFilter?.({ filter: searchInput.filter }) ?? input.searchIds ?? [])
            .slice(0, searchInput.limit)
            .map((id, index) => ({ id, score: 1 - index / 10 })),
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
      pinnedMessage: null,
      relevantMessage: null,
      summaryMessage: null,
      messages: [],
      debug: {
        budget: {
          pinnedMemoryTokens: expect.any(Number),
          relevantMemoryTokens: expect.any(Number),
          summaryTokens: expect.any(Number),
          maxPinnedItems: 12,
          maxRelevantItems: 6,
        },
        selected: [],
        dropped: [],
        reranker: { configured: false, applied: false },
      },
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
      filter: { scopeType: 'project', projectId: 'project-1', status: 'active' },
    });
    expect(deps.repositories.memory.listMemoryItemsByIds).toHaveBeenCalledWith([relevant.id]);
    expect(deps.repositories.summaries.getActiveSessionSummary).toHaveBeenCalledWith('session-1');
    expect(context.pinnedItems).toEqual([pinned]);
    expect(context.relevantItems).toEqual([relevant]);
    expect(context.summary).toBe(summary);
    expect(context.pinnedItems.map((item) => item.id)).toEqual([pinned.id]);
    expect(context.relevantItems.map((item) => item.id)).toEqual([relevant.id]);
    expect(context.messages.map((message) => message.content)).toEqual([
      expect.stringContaining('Закрепленная память Infinity Chat.'),
      expect.stringContaining('Релевантная память Infinity Chat.'),
      expect.stringContaining('Активное summary текущей сессии.'),
    ]);
    expect(context.pinnedMessage?.content).toContain('Пользователь любит короткие ответы.');
    expect(context.relevantMessage?.content).toContain('Проект называется Infinity Chat.');
    expect(context.summaryMessage?.content).toContain(
      'Используй его как сжатый контекст старой части диалога.',
    );
    expect(context.summaryMessage?.content).toContain('Пользователь обсуждает Stage 10 memory.');
    expect(context.summaryMessage?.content).toContain(
      '\n\nПользователь обсуждает Stage 10 memory.',
    );
    expect(context.messages[0]?.content).toContain(
      'Если запись конфликтует с последними сообщениями, явно уточни у пользователя.',
    );
  });

  it('includes global user memory from semantic retrieval when user scope is enabled', async () => {
    const userRelevant = memoryRow({
      scope_type: 'user',
      project_id: null,
      session_id: null,
      content: 'Глобальная пользовательская память.',
    });
    const projectRelevant = memoryRow({
      scope_type: 'project',
      project_id: 'project-1',
      session_id: null,
      content: 'Проектная память.',
    });
    const deps = createDependencies({
      visibleMemory: [userRelevant, projectRelevant],
      byIds: [userRelevant, projectRelevant],
      searchByFilter: ({ filter }) => {
        if (filter?.scopeType === 'user' && filter.status === 'active') {
          return [userRelevant.id];
        }

        if (
          filter?.scopeType === 'project' &&
          filter.projectId === 'project-1' &&
          filter.status === 'active'
        ) {
          return [projectRelevant.id];
        }

        return [];
      },
    });
    const retriever = createMemoryContextRetriever(deps);

    const context = await retriever.retrieve({
      projectId: 'project-1',
      sessionId: 'session-1',
      query: 'Что релевантно?',
      enabled: true,
    });

    expect(deps.semanticIndex.search).toHaveBeenCalledWith(qdrantCollections.memories, {
      vector: [0.3, 0.7],
      limit: expect.any(Number),
      filter: { scopeType: 'user', status: 'active' },
    });
    expect(deps.semanticIndex.search).toHaveBeenCalledWith(qdrantCollections.memories, {
      vector: [0.3, 0.7],
      limit: expect.any(Number),
      filter: { scopeType: 'project', projectId: 'project-1', status: 'active' },
    });
    expect(context.relevantItems.map((item) => item.id)).toEqual([
      userRelevant.id,
      projectRelevant.id,
    ]);
  });

  it('does not search or include global user memory when project filters disable user scope', async () => {
    const userRelevant = memoryRow({
      scope_type: 'user',
      project_id: null,
      session_id: null,
      content: 'Глобальная пользовательская память выключена.',
    });
    const projectRelevant = memoryRow({
      scope_type: 'project',
      project_id: 'project-1',
      session_id: null,
      content: 'Проектная память включена.',
    });
    const deps = createDependencies({
      visibleMemory: [userRelevant, projectRelevant],
      byIds: [userRelevant, projectRelevant],
      searchByFilter: ({ filter }) => {
        if (filter?.scopeType === 'user' && filter.status === 'active') {
          return [userRelevant.id];
        }

        if (
          filter?.scopeType === 'project' &&
          filter.projectId === 'project-1' &&
          filter.status === 'active'
        ) {
          return [projectRelevant.id];
        }

        return [];
      },
    });
    const retriever = createMemoryContextRetriever(deps);

    const context = await retriever.retrieve({
      projectId: 'project-1',
      sessionId: 'session-1',
      query: 'Что релевантно?',
      enabled: true,
      filters: {
        scopes: ['project'],
        types: ['fact'],
        selectedMemoryIds: [],
      },
    });

    expect(deps.semanticIndex.search).not.toHaveBeenCalledWith(qdrantCollections.memories, {
      vector: [0.3, 0.7],
      limit: expect.any(Number),
      filter: { scopeType: 'user', status: 'active' },
    });
    expect(deps.semanticIndex.search).toHaveBeenCalledWith(qdrantCollections.memories, {
      vector: [0.3, 0.7],
      limit: expect.any(Number),
      filter: { scopeType: 'project', projectId: 'project-1', status: 'active' },
    });
    expect(context.relevantItems.map((item) => item.id)).toEqual([projectRelevant.id]);
  });

  it('excludes file memory when no file ids are referenced, including pinned file memory', async () => {
    const pinnedFile = memoryRow({
      id: 'memory-pinned-file',
      scope_type: 'file',
      project_id: 'project-1',
      session_id: null,
      source_file_id: 'file-1',
      pinned: true,
      content: 'Закрепленная память из файла не должна попасть без ссылки.',
    });
    const fileRelevant = memoryRow({
      id: 'memory-relevant-file',
      scope_type: 'file',
      project_id: 'project-1',
      session_id: null,
      source_file_id: 'file-2',
      content: 'Семантическая память из файла не должна попасть без ссылки.',
    });
    const projectRelevant = memoryRow({
      id: 'memory-project-relevant',
      content: 'Проектная память остается доступной.',
    });
    const deps = createDependencies({
      visibleMemory: [pinnedFile, fileRelevant, projectRelevant],
      byIds: [fileRelevant, projectRelevant],
      searchByFilter: ({ filter }) => {
        if (
          filter?.scopeType === 'project' &&
          filter.projectId === 'project-1' &&
          filter.status === 'active'
        ) {
          return [projectRelevant.id];
        }

        return [];
      },
    });
    const retriever = createMemoryContextRetriever(deps);

    const context = await retriever.retrieve({
      projectId: 'project-1',
      sessionId: 'session-1',
      query: 'Что учитывать?',
      enabled: true,
    });

    expect(context.pinnedItems).toEqual([]);
    expect(context.relevantItems.map((item) => item.id)).toEqual([projectRelevant.id]);
    expect(context.messages.map((message) => message.content).join('\n')).toContain(
      projectRelevant.content,
    );
    expect(context.messages.map((message) => message.content).join('\n')).not.toContain(
      pinnedFile.content,
    );
    expect(context.messages.map((message) => message.content).join('\n')).not.toContain(
      fileRelevant.content,
    );
    expect(context.debug.dropped.map((entry) => entry.id)).not.toContain(fileRelevant.id);
  });

  it('includes file memory only when its source file id is explicitly referenced', async () => {
    const projectFileRelevant = memoryRow({
      id: 'memory-project-file',
      scope_type: 'file',
      project_id: 'project-1',
      session_id: null,
      source_file_id: 'file-1',
      content: 'Память из файла проекта.',
    });
    const legacyFileRelevant = memoryRow({
      id: 'memory-legacy-file',
      scope_type: 'file',
      project_id: null,
      session_id: null,
      source_file_id: 'file-1',
      content: 'Память из legacy file scope.',
    });
    const deps = createDependencies({
      visibleMemory: [projectFileRelevant, legacyFileRelevant],
      byIds: [projectFileRelevant, legacyFileRelevant],
      searchByFilter: ({ filter }) => {
        if (
          filter?.scopeType === 'file' &&
          filter.projectId === 'project-1' &&
          filter.sourceFileId === 'file-1' &&
          filter.status === 'active'
        ) {
          return [projectFileRelevant.id];
        }

        if (
          filter?.scopeType === 'file' &&
          filter.projectId === undefined &&
          filter.sourceFileId === 'file-1' &&
          filter.status === 'active'
        ) {
          return [legacyFileRelevant.id];
        }

        return [];
      },
    });
    const retriever = createMemoryContextRetriever(deps);

    const context = await retriever.retrieve({
      projectId: 'project-1',
      sessionId: 'session-1',
      query: 'Что было в файле?',
      enabled: true,
      referencedFileIds: ['file-1'],
    });

    expect(deps.semanticIndex.search).toHaveBeenCalledWith(qdrantCollections.memories, {
      vector: [0.3, 0.7],
      limit: expect.any(Number),
      filter: {
        scopeType: 'file',
        projectId: 'project-1',
        sourceFileId: 'file-1',
        status: 'active',
      },
    });
    expect(deps.semanticIndex.search).toHaveBeenCalledWith(qdrantCollections.memories, {
      vector: [0.3, 0.7],
      limit: expect.any(Number),
      filter: { scopeType: 'file', sourceFileId: 'file-1', status: 'active' },
    });
    expect(deps.semanticIndex.search).not.toHaveBeenCalledWith(qdrantCollections.memories, {
      vector: [0.3, 0.7],
      limit: expect.any(Number),
      filter: { projectId: 'project-1', status: 'active' },
    });
    expect(context.relevantItems.map((item) => item.id)).toEqual([
      projectFileRelevant.id,
      legacyFileRelevant.id,
    ]);
  });

  it('includes legacy file memory from semantic retrieval when its source file id is referenced', async () => {
    const legacyFileRelevant = memoryRow({
      scope_type: 'file',
      project_id: null,
      session_id: null,
      source_file_id: 'file-1',
      content: 'Память из legacy file scope.',
    });
    const deps = createDependencies({
      visibleMemory: [legacyFileRelevant],
      byIds: [legacyFileRelevant],
      searchByFilter: ({ filter }) => {
        if (
          filter?.scopeType === 'file' &&
          filter.projectId === undefined &&
          filter.sourceFileId === 'file-1' &&
          filter.status === 'active'
        ) {
          return [legacyFileRelevant.id];
        }

        return [];
      },
    });
    const retriever = createMemoryContextRetriever(deps);

    const context = await retriever.retrieve({
      projectId: 'project-1',
      sessionId: 'session-1',
      query: 'Что было в файле?',
      enabled: true,
      referencedFileIds: ['file-1'],
    });

    expect(deps.semanticIndex.search).toHaveBeenCalledWith(qdrantCollections.memories, {
      vector: [0.3, 0.7],
      limit: expect.any(Number),
      filter: {
        scopeType: 'file',
        projectId: 'project-1',
        sourceFileId: 'file-1',
        status: 'active',
      },
    });
    expect(deps.semanticIndex.search).toHaveBeenCalledWith(qdrantCollections.memories, {
      vector: [0.3, 0.7],
      limit: expect.any(Number),
      filter: { scopeType: 'file', sourceFileId: 'file-1', status: 'active' },
    });
    expect(context.relevantItems.map((item) => item.id)).toEqual([legacyFileRelevant.id]);
    expect(context.relevantMessage?.content).toContain(legacyFileRelevant.content);
  });

  it('finds visible legacy file memory by referenced source file id without broad file fallback', async () => {
    const legacyFileRelevant = memoryRow({
      scope_type: 'file',
      project_id: null,
      session_id: null,
      source_file_id: 'file-1',
      content: 'Видимая legacy file память.',
    });
    const unrelatedFileRows = Array.from({ length: 40 }, (_, index) =>
      memoryRow({
        scope_type: 'file',
        project_id: null,
        session_id: null,
        source_file_id: `other-file-${index}`,
        content: `Чужая file память ${index}.`,
      }),
    );
    const deps = createDependencies({
      visibleMemory: [legacyFileRelevant],
      byIds: [legacyFileRelevant, ...unrelatedFileRows],
      searchByFilter: ({ filter }) => {
        if (
          filter?.scopeType === 'file' &&
          filter.projectId === undefined &&
          filter.sourceFileId === 'file-1' &&
          filter.status === 'active'
        ) {
          return [legacyFileRelevant.id];
        }

        if (filter?.scopeType === 'file' && filter.status === 'active') {
          return unrelatedFileRows.map((item) => item.id);
        }

        return [];
      },
    });
    const retriever = createMemoryContextRetriever(deps);

    const context = await retriever.retrieve({
      projectId: 'project-1',
      sessionId: 'session-1',
      query: 'Что было в файле?',
      enabled: true,
      referencedFileIds: ['file-1'],
    });

    expect(deps.semanticIndex.search).toHaveBeenCalledWith(qdrantCollections.memories, {
      vector: [0.3, 0.7],
      limit: expect.any(Number),
      filter: {
        scopeType: 'file',
        projectId: 'project-1',
        sourceFileId: 'file-1',
        status: 'active',
      },
    });
    expect(deps.semanticIndex.search).toHaveBeenCalledWith(qdrantCollections.memories, {
      vector: [0.3, 0.7],
      limit: expect.any(Number),
      filter: { scopeType: 'file', sourceFileId: 'file-1', status: 'active' },
    });
    expect(deps.semanticIndex.search).not.toHaveBeenCalledWith(qdrantCollections.memories, {
      vector: [0.3, 0.7],
      limit: expect.any(Number),
      filter: { scopeType: 'file', status: 'active' },
    });
    expect(context.relevantItems.map((item) => item.id)).toEqual([legacyFileRelevant.id]);
    expect(context.relevantMessage?.content).toContain(legacyFileRelevant.content);
  });

  it('searches every referenced file id with project and legacy filters without broad fallback', async () => {
    const legacyFileRows = Array.from({ length: 10 }, (_, index) =>
      memoryRow({
        scope_type: 'file',
        project_id: null,
        session_id: null,
        source_file_id: `file-${index}`,
        content: `Legacy file memory ${index}.`,
      }),
    );
    const deps = createDependencies({
      visibleMemory: legacyFileRows,
      byIds: legacyFileRows,
      searchByFilter: ({ filter }) => {
        if (
          filter?.scopeType === 'file' &&
          typeof filter.sourceFileId === 'string' &&
          filter.status === 'active'
        ) {
          return legacyFileRows
            .filter((item) => item.source_file_id === filter.sourceFileId)
            .map((item) => item.id);
        }

        if (filter?.scopeType === 'file' && filter.status === 'active') {
          return legacyFileRows.map((item) => item.id);
        }

        return [];
      },
    });
    const retriever = createMemoryContextRetriever(deps);

    await retriever.retrieve({
      projectId: 'project-1',
      sessionId: 'session-1',
      query: 'Что было в файлах?',
      enabled: true,
      referencedFileIds: legacyFileRows.flatMap((item) =>
        item.source_file_id === null ? [] : [item.source_file_id],
      ),
    });

    const searchFilters = deps.semanticIndex.search.mock.calls.map((call) => call[1].filter);
    const sourceFileFilters = searchFilters.filter(
      (filter) => filter?.scopeType === 'file' && filter.sourceFileId !== undefined,
    );

    expect(sourceFileFilters).toHaveLength(20);
    for (const row of legacyFileRows) {
      expect(searchFilters).toContainEqual({
        scopeType: 'file',
        projectId: 'project-1',
        sourceFileId: row.source_file_id,
        status: 'active',
      });
      expect(searchFilters).toContainEqual({
        scopeType: 'file',
        sourceFileId: row.source_file_id,
        status: 'active',
      });
    }
    expect(deps.semanticIndex.search).not.toHaveBeenCalledWith(qdrantCollections.memories, {
      vector: [0.3, 0.7],
      limit: expect.any(Number),
      filter: { scopeType: 'file', status: 'active' },
    });
  });

  it('does not let referenced file ids bypass project memory selected id filters', async () => {
    const referencedFile = memoryRow({
      id: 'memory-referenced-file-not-selected',
      scope_type: 'file',
      project_id: 'project-1',
      session_id: null,
      source_file_id: 'file-1',
      pinned: true,
      content: 'Файл упомянут, но запись памяти не выбрана настройками проекта.',
    });
    const selectedProject = memoryRow({
      id: 'memory-selected-project',
      pinned: true,
      content: 'Выбранная проектная память.',
    });
    const deps = createDependencies({
      visibleMemory: [referencedFile, selectedProject],
      byIds: [referencedFile, selectedProject],
      searchByFilter: ({ filter }) => {
        if (
          filter?.scopeType === 'file' &&
          filter.sourceFileId === 'file-1' &&
          filter.status === 'active'
        ) {
          return [referencedFile.id];
        }

        if (
          filter?.scopeType === 'project' &&
          filter.projectId === 'project-1' &&
          filter.status === 'active'
        ) {
          return [selectedProject.id];
        }

        return [];
      },
    });
    const retriever = createMemoryContextRetriever(deps);

    const context = await retriever.retrieve({
      projectId: 'project-1',
      sessionId: 'session-1',
      query: 'Какая память выбрана?',
      enabled: true,
      referencedFileIds: ['file-1'],
      filters: {
        scopes: ['file', 'project'],
        types: ['fact'],
        selectedMemoryIds: [selectedProject.id],
      },
    });

    expect(context.pinnedItems.map((item) => item.id)).toEqual([selectedProject.id]);
    expect(context.messages.map((message) => message.content).join('\n')).toContain(
      selectedProject.content,
    );
    expect(context.messages.map((message) => message.content).join('\n')).not.toContain(
      referencedFile.content,
    );
  });

  it('uses selectedMemoryIds as a whitelist across user and project scopes', async () => {
    const selectedUser = memoryRow({
      id: 'memory-selected-user',
      scope_type: 'user',
      project_id: null,
      session_id: null,
      pinned: true,
      type: 'fact',
      content: 'Выбранная пользовательская память.',
    });
    const unselectedProject = memoryRow({
      id: 'memory-unselected-project',
      scope_type: 'project',
      project_id: 'project-1',
      session_id: null,
      pinned: true,
      type: 'fact',
      content: 'Невыбранная проектная память.',
    });
    const deps = createDependencies({
      visibleMemory: [selectedUser, unselectedProject],
      byIds: [selectedUser, unselectedProject],
      searchIds: [selectedUser.id, unselectedProject.id],
    });
    const retriever = createMemoryContextRetriever(deps);

    const context = await retriever.retrieve({
      projectId: 'project-1',
      sessionId: 'session-1',
      query: 'Какая память выбрана?',
      enabled: true,
      filters: {
        scopes: ['user', 'project'],
        types: ['fact'],
        selectedMemoryIds: [selectedUser.id],
      },
    });

    expect(context.pinnedItems.map((item) => item.id)).toEqual([selectedUser.id]);
    expect(context.pinnedMessage?.content).toContain(selectedUser.content);
    expect(context.pinnedMessage?.content).not.toContain(unselectedProject.content);
    expect(context.messages.map((message) => message.content).join('\n')).not.toContain(
      unselectedProject.content,
    );
  });

  it('fetches canonical rows after Qdrant and filters inactive, invisible, and pinned duplicates', async () => {
    const pinned = memoryRow({ pinned: true, content: 'Pinned duplicate.' });
    const relevant = memoryRow({ content: 'Visible relevant.' });
    const deleted = memoryRow({ status: 'deleted', content: 'Deleted.' });
    const superseded = memoryRow({
      content: 'Superseded memory.',
      metadata_json: { superseded: 'true' },
    });
    const otherProject = memoryRow({ project_id: 'project-2', content: 'Other project.' });
    const otherSession = memoryRow({
      scope_type: 'session',
      session_id: 'session-2',
      content: 'Other session.',
    });
    const deps = createDependencies({
      visibleMemory: [pinned, superseded, relevant],
      byIds: [pinned, deleted, superseded, otherProject, otherSession, relevant],
      searchIds: [
        pinned.id,
        deleted.id,
        superseded.id,
        otherProject.id,
        otherSession.id,
        relevant.id,
      ],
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
    expect(context.messages[1]?.content).not.toContain('Superseded memory.');
    expect(context.messages[1]?.content).not.toContain('Other project.');
    expect(context.messages[1]?.content).not.toContain('Other session.');
    expect(context.messages[1]?.content).not.toContain('Pinned duplicate.');
    expect(context.debug.dropped).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: superseded.id,
          reason: 'superseded',
        }),
      ]),
    );
  });

  it('applies project memory scope, type, and selected record filters before composing context', async () => {
    const selectedRule = memoryRow({
      id: 'memory-selected-rule',
      pinned: true,
      scope_type: 'project',
      type: 'rule',
      content: 'Отвечать только проверенными фактами.',
    });
    const unselectedRule = memoryRow({
      id: 'memory-unselected-rule',
      pinned: true,
      scope_type: 'project',
      type: 'rule',
      content: 'Не должен попасть в контекст.',
    });
    const wrongType = memoryRow({
      id: 'memory-note',
      pinned: true,
      scope_type: 'project',
      type: 'note',
      content: 'Заметка не подходит по типу.',
    });
    const wrongScope = memoryRow({
      id: 'memory-session',
      pinned: true,
      scope_type: 'session',
      session_id: 'session-1',
      type: 'rule',
      content: 'Сессионное правило выключено.',
    });
    const deps = createDependencies({
      visibleMemory: [selectedRule, unselectedRule, wrongType, wrongScope],
      byIds: [selectedRule, unselectedRule, wrongType, wrongScope],
      searchIds: [selectedRule.id, unselectedRule.id, wrongType.id, wrongScope.id],
    });
    const retriever = createMemoryContextRetriever(deps);

    const context = await retriever.retrieve({
      projectId: 'project-1',
      sessionId: 'session-1',
      query: 'Какие правила?',
      enabled: true,
      filters: {
        scopes: ['project'],
        types: ['rule'],
        selectedMemoryIds: ['memory-selected-rule'],
      },
    });

    expect(context.pinnedItems).toEqual([selectedRule]);
    expect(context.messages.map((message) => message.content).join('\n')).toContain(
      'Отвечать только проверенными фактами.',
    );
    expect(context.messages.map((message) => message.content).join('\n')).not.toContain(
      'Не должен попасть в контекст.',
    );
    expect(context.messages.map((message) => message.content).join('\n')).not.toContain(
      'Заметка не подходит по типу.',
    );
    expect(context.messages.map((message) => message.content).join('\n')).not.toContain(
      'Сессионное правило выключено.',
    );
  });

  it('treats empty selected scope or type sets as no project memory allowed', async () => {
    const pinned = memoryRow({ pinned: true, content: 'Не использовать.' });
    const deps = createDependencies({
      visibleMemory: [pinned],
      byIds: [pinned],
      searchIds: [pinned.id],
    });
    const retriever = createMemoryContextRetriever(deps);

    const context = await retriever.retrieve({
      projectId: 'project-1',
      sessionId: 'session-1',
      query: 'Что помнить?',
      enabled: true,
      filters: {
        scopes: [],
        types: ['fact'],
        selectedMemoryIds: [],
      },
    });

    expect(context.pinnedItems).toEqual([]);
    expect(context.relevantItems).toEqual([]);
    expect(context.messages).toEqual([]);
  });

  it('caps pinned memory by item and token budgets, relevant memory to 6, and total memory content to about 6000 chars', async () => {
    const pinned = Array.from({ length: 14 }, (_, index) =>
      memoryRow({ pinned: true, priority: index, content: `Pinned ${index}: ${'p'.repeat(700)}` }),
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

    expect(context.pinnedItems.length).toBeLessThanOrEqual(12);
    expect(context.pinnedItems.every((item) => item.content.length > 0)).toBe(true);
    expect(context.relevantItems.length).toBeLessThanOrEqual(6);
    const pinnedMessage = context.messages.find((message) =>
      message.content.startsWith('Закрепленная память Infinity Chat.'),
    );
    const relevantMessage = context.messages.find((message) =>
      message.content.startsWith('Релевантная память Infinity Chat.'),
    );
    const totalMemoryMessageLength =
      (pinnedMessage?.content.length ?? 0) + (relevantMessage?.content.length ?? 0);
    expect(totalMemoryMessageLength).toBeLessThanOrEqual(6600);
  });

  it('uses token budgets so pinned memory outranks relevant memory and dropped ids are explained', async () => {
    const pinned = memoryRow({
      id: 'memory-pinned-budget',
      pinned: true,
      content: 'Pinned '.repeat(160),
    });
    const relevant = Array.from({ length: 3 }, (_, index) =>
      memoryRow({
        id: `memory-relevant-budget-${index}`,
        content: `Relevant ${index} ${'x'.repeat(500)}`,
      }),
    );
    const deps = createDependencies({
      visibleMemory: [pinned, ...relevant],
      byIds: relevant,
      searchIds: relevant.map((item) => item.id),
    });
    const retriever = createMemoryContextRetriever(deps);

    const context = await retriever.retrieve({
      projectId: 'project-1',
      sessionId: 'session-1',
      query: 'budget',
      enabled: true,
      budget: {
        pinnedMemoryTokens: 32,
        relevantMemoryTokens: 16,
        summaryTokens: 16,
        maxPinnedItems: 12,
        maxRelevantItems: 6,
      },
    });

    expect(context.pinnedItems).toHaveLength(1);
    expect(context.pinnedItems[0]?.content.length).toBeLessThan(pinned.content.length);
    expect(context.relevantItems.length).toBeLessThan(relevant.length);
    expect(context.debug.selected.map((entry) => entry.id)).toContain('memory-pinned-budget');
    expect(context.debug.dropped).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'memory-relevant-budget-1',
          reason: 'budget-exhausted',
        }),
      ]),
    );
  });

  it('drops pinned memory without selecting empty content when pinned budget is exhausted', async () => {
    const pinned = memoryRow({
      id: 'memory-pinned-zero-budget',
      pinned: true,
      content: 'Pinned content should not appear without budget.',
    });
    const relevant = memoryRow({
      id: 'memory-relevant-after-pinned-budget',
      content: 'Relevant memory can still be selected.',
    });
    const deps = createDependencies({
      visibleMemory: [pinned, relevant],
      byIds: [pinned, relevant],
      searchIds: [pinned.id, relevant.id],
    });
    const retriever = createMemoryContextRetriever(deps);

    const context = await retriever.retrieve({
      projectId: 'project-1',
      sessionId: 'session-1',
      query: 'budget pinned',
      enabled: true,
      budget: {
        pinnedMemoryTokens: 0,
        relevantMemoryTokens: 32,
        summaryTokens: 16,
        maxPinnedItems: 12,
        maxRelevantItems: 6,
      },
    });

    expect(context.pinnedItems).toEqual([]);
    expect(context.pinnedMessage).toBeNull();
    expect(context.relevantItems.map((item) => item.id)).toEqual([relevant.id]);
    expect(context.debug.selected.map((entry) => entry.id)).not.toContain(pinned.id);
    expect(context.debug.dropped).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: pinned.id,
          reason: 'budget-exhausted',
        }),
      ]),
    );
  });

  it('omits active summary instead of selecting empty content when summary budget is exhausted', async () => {
    const summary = summaryRow({
      id: 'summary-zero-budget',
      content: 'Summary content should not appear without budget.',
    });
    const deps = createDependencies({ summary });
    const retriever = createMemoryContextRetriever(deps);

    const context = await retriever.retrieve({
      projectId: 'project-1',
      sessionId: 'session-1',
      query: 'summary budget',
      enabled: true,
      budget: {
        pinnedMemoryTokens: 16,
        relevantMemoryTokens: 16,
        summaryTokens: 0,
        maxPinnedItems: 12,
        maxRelevantItems: 6,
      },
    });

    expect(context.summary).toBeNull();
    expect(context.summaryMessage).toBeNull();
    expect(context.debug.selected.map((entry) => entry.id)).not.toContain(summary.id);
  });

  it('reranks semantic candidates through the optional local reranker hook', async () => {
    const first = memoryRow({ id: 'memory-first', content: 'First semantic hit.' });
    const second = memoryRow({ id: 'memory-second', content: 'Second semantic hit.' });
    const reranker = {
      rerankMemory: vi.fn(async () => [
        { id: second.id, score: 0.99 },
        { id: first.id, score: 0.1 },
      ]),
    };
    const deps = createDependencies({
      visibleMemory: [first, second],
      byIds: [first, second],
      searchIds: [first.id, second.id],
    });
    const retriever = createMemoryContextRetriever({ ...deps, reranker });

    const context = await retriever.retrieve({
      projectId: 'project-1',
      sessionId: 'session-1',
      query: 'rerank',
      enabled: true,
      reranker: {
        modelId: 'reranker-1',
        providerModelId: 'local-reranker',
        contextWindow: 4096,
      },
    });

    expect(reranker.rerankMemory).toHaveBeenCalledWith(
      expect.objectContaining({
        query: 'rerank',
        reranker: expect.objectContaining({ modelId: 'reranker-1' }),
        candidates: expect.arrayContaining([
          expect.objectContaining({ id: first.id }),
          expect.objectContaining({ id: second.id }),
        ]),
      }),
    );
    expect(context.relevantItems.map((item) => item.id)).toEqual([second.id, first.id]);
    expect(context.debug.reranker).toEqual(
      expect.objectContaining({ configured: true, applied: true, modelId: 'reranker-1' }),
    );
  });

  it('marks configured reranker selection as skipped when no local hook is wired', async () => {
    const relevant = memoryRow({ id: 'memory-reranker-skipped', content: 'Semantic hit.' });
    const deps = createDependencies({
      visibleMemory: [relevant],
      byIds: [relevant],
      searchIds: [relevant.id],
    });
    const retriever = createMemoryContextRetriever(deps);

    const context = await retriever.retrieve({
      projectId: 'project-1',
      sessionId: 'session-1',
      query: 'rerank unavailable',
      enabled: true,
      reranker: {
        modelId: 'reranker-1',
        providerModelId: 'local-reranker',
        contextWindow: 4096,
      },
    });

    expect(context.debug.reranker).toEqual({
      configured: true,
      applied: false,
      modelId: 'reranker-1',
      reason: 'no-local-reranker-runtime',
    });
  });

  it('falls back to semantic order when the optional reranker hook fails', async () => {
    const first = memoryRow({
      id: 'memory-reranker-fallback-first',
      content: 'First semantic hit.',
    });
    const second = memoryRow({
      id: 'memory-reranker-fallback-second',
      content: 'Second semantic hit.',
    });
    const reranker = {
      rerankMemory: vi.fn(async () => {
        throw new Error('reranker failed with candidate content');
      }),
    };
    const deps = createDependencies({
      visibleMemory: [first, second],
      byIds: [first, second],
      searchIds: [first.id, second.id],
    });
    const retriever = createMemoryContextRetriever({ ...deps, reranker });

    const context = await retriever.retrieve({
      projectId: 'project-1',
      sessionId: 'session-1',
      query: 'rerank failure',
      enabled: true,
      reranker: {
        modelId: 'reranker-1',
        providerModelId: 'local-reranker',
        contextWindow: 4096,
      },
    });

    expect(context.relevantItems.map((item) => item.id)).toEqual([first.id, second.id]);
    expect(context.debug.reranker).toEqual({
      configured: true,
      applied: false,
      modelId: 'reranker-1',
      reason: 'reranker-failed',
    });
  });

  it('labels only reranker-returned selected candidates as reranked in debug', async () => {
    const first = memoryRow({ id: 'memory-partial-rerank-first', content: 'First semantic hit.' });
    const second = memoryRow({
      id: 'memory-partial-rerank-second',
      content: 'Second semantic hit.',
    });
    const reranker = {
      rerankMemory: vi.fn(async () => [{ id: second.id, score: 0.99 }]),
    };
    const deps = createDependencies({
      visibleMemory: [first, second],
      byIds: [first, second],
      searchIds: [first.id, second.id],
    });
    const retriever = createMemoryContextRetriever({ ...deps, reranker });

    const context = await retriever.retrieve({
      projectId: 'project-1',
      sessionId: 'session-1',
      query: 'partial rerank',
      enabled: true,
      reranker: {
        modelId: 'reranker-1',
        providerModelId: 'local-reranker',
        contextWindow: 4096,
      },
    });

    expect(context.relevantItems.map((item) => item.id)).toEqual([second.id, first.id]);
    expect(context.debug.selected.find((entry) => entry.id === second.id)?.reason).toBe('reranked');
    expect(context.debug.selected.find((entry) => entry.id === first.id)?.reason).toBe(
      'semantic-hit',
    );
  });

  it('over-fetches semantic hits so filtering pinned, stale, and invisible rows still fills relevant memory', async () => {
    const pinned = Array.from({ length: 8 }, (_, index) =>
      memoryRow({ pinned: true, content: `Pinned duplicate ${index}` }),
    );
    const stale = Array.from({ length: 4 }, (_, index) =>
      memoryRow({ status: 'deleted', content: `Stale ${index}` }),
    );
    const invisible = Array.from({ length: 4 }, (_, index) =>
      memoryRow({ project_id: 'project-2', content: `Invisible ${index}` }),
    );
    const relevant = Array.from({ length: 6 }, (_, index) =>
      memoryRow({ content: `Lower ranked visible relevant ${index}` }),
    );
    const deps = createDependencies({
      visibleMemory: [...pinned, ...relevant],
      byIds: [...pinned, ...stale, ...invisible, ...relevant],
      searchIds: [...pinned, ...stale, ...invisible, ...relevant].map((item) => item.id),
    });
    const retriever = createMemoryContextRetriever(deps);

    const context = await retriever.retrieve({
      projectId: 'project-1',
      sessionId: 'session-1',
      query: 'fill relevant memory',
      enabled: true,
    });

    expect(deps.semanticIndex.search).toHaveBeenCalledWith(
      qdrantCollections.memories,
      expect.objectContaining({ limit: expect.any(Number) }),
    );
    expect(deps.semanticIndex.search.mock.calls[0]?.[1].limit).toBeGreaterThan(16);
    expect(context.relevantItems.map((item) => item.content)).toEqual(
      relevant.map((item) => item.content),
    );
  });
});
