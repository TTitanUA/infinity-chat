import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import {
  buildCandidateProvenance,
  buildMemoryContextDebugState,
  buildMemorySourceLabel,
  describeCandidateConfidenceFilter,
  describeCandidateStatus,
  describeMemoryDebugFailureArea,
  describeMemoryDebugRunStatus,
  describeMemoryScope,
  describeMemoryScopeDetails,
  describeMemoryType,
  describePriority,
  filterMemoryCandidatesForReview,
  filterMemoryItemsForReview,
  getCandidateExtractorName,
  getMemoryTypesForScope,
  sortMemoryItemsForReview,
  type CandidateReviewFilters,
} from '@features/memory';

type MemoryItem = IpcResponse<'memory:listProjectMemory'>[number];
type MemoryCandidate = IpcResponse<'memory:listCandidates'>[number];
type JournalEntry = IpcResponse<'journal:list'>['entries'][number];

function memoryItem(overrides: Partial<MemoryItem> = {}): MemoryItem {
  return {
    id: 'memory-1',
    scopeType: 'project',
    projectId: 'project-1',
    sessionId: null,
    type: 'fact',
    status: 'active',
    priority: 0,
    content: 'Память проекта.',
    sourceType: 'manual',
    sourceMessageId: null,
    sourceFileId: null,
    pinned: false,
    confidence: null,
    metadata: {},
    createdAt: '2026-05-20T08:00:00.000Z',
    updatedAt: '2026-05-20T08:00:00.000Z',
    ...overrides,
  };
}

function candidate(overrides: Partial<MemoryCandidate> = {}): MemoryCandidate {
  return {
    id: 'candidate-1',
    scopeType: 'session',
    projectId: 'project-1',
    sessionId: 'session-1',
    type: 'session-state',
    content: 'Сессия остановилась на настройке памяти.',
    confidence: 0.7,
    sourceType: 'summary',
    sourceMessageId: null,
    sourceFileId: null,
    status: 'pending',
    metadata: {},
    createdAt: '2026-05-20T08:01:00.000Z',
    updatedAt: '2026-05-20T08:01:00.000Z',
    ...overrides,
  };
}

function journalEntry(overrides: Partial<JournalEntry> = {}): JournalEntry {
  return {
    id: 'journal-1',
    createdAt: '2026-05-20T08:00:00.000Z',
    level: 'debug',
    source: 'main',
    area: 'chat',
    event: 'chat.memory_context.retrieved',
    message: 'Memory context retrieved.',
    projectId: 'project-1',
    sessionId: 'session-1',
    fileId: null,
    jobId: null,
    providerId: null,
    runId: 'run-1',
    correlationId: null,
    durationMs: null,
    details: {},
    payload: null,
    error: null,
    ...overrides,
  };
}

describe('memory review model', () => {
  it('describes memory types and scopes for review UI', () => {
    expect(describeMemoryType('preference')).toBe('Предпочтение');
    expect(describeMemoryScope('project')).toBe('Проект');
  });

  it('sorts pinned memories before regular memories and then by higher priority', () => {
    const sorted = sortMemoryItemsForReview([
      memoryItem({ id: 'regular-high', priority: 9, pinned: false }),
      memoryItem({ id: 'pinned-low', priority: 1, pinned: true }),
      memoryItem({ id: 'pinned-high', priority: 5, pinned: true }),
    ]);

    expect(sorted.map((item) => item.id)).toEqual(['pinned-high', 'pinned-low', 'regular-high']);
  });

  it('filters memory records by content, type, scope, and source labels case-insensitively', () => {
    const items = [
      memoryItem({ id: 'project-rule', content: 'Всегда отвечать кратко.', type: 'rule' }),
      memoryItem({
        id: 'session-state',
        content: 'Текущий экран открыт.',
        scopeType: 'session',
        sourceType: 'summary',
        type: 'session-state',
      }),
      memoryItem({ id: 'user-note', content: 'Любит Markdown.', scopeType: 'user', type: 'note' }),
    ];

    expect(filterMemoryItemsForReview(items, 'КРАТКО').map((item) => item.id)).toEqual([
      'project-rule',
    ]);
    expect(filterMemoryItemsForReview(items, 'сессия').map((item) => item.id)).toEqual([
      'session-state',
    ]);
    expect(filterMemoryItemsForReview(items, 'summary').map((item) => item.id)).toEqual([
      'session-state',
    ]);
  });

  it('filters candidates by content, type, scope, source, and status labels case-insensitively', () => {
    const candidates = [
      candidate({ id: 'pending-session' }),
      candidate({
        id: 'project-preference',
        content: 'Предпочитает таблицы.',
        scopeType: 'project',
        sourceType: 'message',
        type: 'preference',
      }),
    ];

    expect(filterMemoryCandidatesForReview(candidates, 'таблицы').map((item) => item.id)).toEqual([
      'project-preference',
    ]);
    expect(filterMemoryCandidatesForReview(candidates, 'сессия').map((item) => item.id)).toEqual([
      'pending-session',
    ]);
    expect(filterMemoryCandidatesForReview(candidates, 'сообщения').map((item) => item.id)).toEqual(
      ['project-preference'],
    );
  });

  it('filters candidates by explicit source, type, confidence, and safe provenance search', () => {
    const candidates = [
      candidate({
        id: 'message-high',
        confidence: 0.91,
        sourceMessageId: 'message-42',
        sourceType: 'message',
        type: 'preference',
        metadata: { extractor: 'explicit-marker-v0' },
      }),
      candidate({
        id: 'file-low',
        confidence: 0.31,
        sourceFileId: 'file-7',
        sourceType: 'file',
        type: 'fact',
        metadata: { extractor: 'file-candidate-v0' },
      }),
      candidate({
        id: 'summary-unknown',
        confidence: null,
        sourceType: 'summary',
        type: 'session-state',
        metadata: {},
      }),
      candidate({
        id: 'boundary-high',
        confidence: 0.8,
        sourceType: 'message',
        type: 'fact',
      }),
      candidate({
        id: 'boundary-medium',
        confidence: 0.5,
        sourceType: 'file',
        type: 'note',
      }),
    ];

    const filters: CandidateReviewFilters = {
      confidence: 'high',
      query: 'marker',
      sourceType: 'message',
      type: 'preference',
    };

    expect(filterMemoryCandidatesForReview(candidates, filters).map((item) => item.id)).toEqual([
      'message-high',
    ]);
    expect(
      filterMemoryCandidatesForReview(candidates, {
        confidence: 'low',
        query: 'file-7',
        sourceType: 'all',
        type: 'all',
      }).map((item) => item.id),
    ).toEqual(['file-low']);
    expect(
      filterMemoryCandidatesForReview(candidates, {
        confidence: 'unknown',
        query: '',
        sourceType: 'summary',
        type: 'all',
      }).map((item) => item.id),
    ).toEqual(['summary-unknown']);
    expect(
      filterMemoryCandidatesForReview(candidates, {
        confidence: 'high',
        query: '',
        sourceType: 'all',
        type: 'all',
      }).map((item) => item.id),
    ).toEqual(['message-high', 'boundary-high']);
    expect(
      filterMemoryCandidatesForReview(candidates, {
        confidence: 'medium',
        query: '',
        sourceType: 'all',
        type: 'all',
      }).map((item) => item.id),
    ).toEqual(['boundary-medium']);
  });

  it('builds safe candidate provenance without raw metadata objects', () => {
    const provenance = buildCandidateProvenance(
      candidate({
        confidence: 0.82,
        createdAt: '2026-05-20T08:01:00.000Z',
        sourceMessageId: 'message-42',
        sourceType: 'message',
        metadata: {
          extractor: 'explicit-marker-v0',
          localPath: 'F:\\secret\\notes.md',
          qdrantPointId: 'point-secret',
        },
      }),
    );

    expect(provenance).toEqual({
      confidence: '82%',
      createdAt: '2026-05-20T08:01:00.000Z',
      extractor: 'explicit-marker-v0',
      source: 'Из сообщения',
      sourceRef: 'message-42',
    });
    expect(getCandidateExtractorName(candidate({ metadata: { extractor: 'local-mock-v0' } }))).toBe(
      'local-mock-v0',
    );
    expect(describeCandidateConfidenceFilter('unknown')).toBe('Без оценки');
    expect(JSON.stringify(provenance)).not.toContain('F:\\secret\\notes.md');
    expect(JSON.stringify(provenance)).not.toContain('point-secret');
  });

  it('describes writable scopes and exposes scope-aware memory types', () => {
    expect(describeMemoryScopeDetails('project')).toContain('проект');
    expect(describeMemoryScopeDetails('session')).toContain('сесси');
    expect(describeMemoryScopeDetails('user')).toContain('пользовател');

    expect(getMemoryTypesForScope('project')).toContain('project-state');
    expect(getMemoryTypesForScope('project')).not.toContain('session-state');
    expect(getMemoryTypesForScope('session')).toContain('session-state');
    expect(getMemoryTypesForScope('user')).toEqual(['preference', 'fact', 'note']);
  });

  it('keeps priority descriptions stable and human-readable', () => {
    expect(describePriority(-1)).toContain('низкий');
    expect(describePriority(0)).toContain('обычный');
    expect(describePriority(5)).toContain('высокий');
  });

  it('builds friendly source labels without exposing backend ids', () => {
    expect(buildMemorySourceLabel({ sourceType: 'message' })).toBe('Из сообщения');
    expect(buildMemorySourceLabel({ sourceType: 'file' })).toBe('Из файла');
    expect(buildMemorySourceLabel({ sourceType: 'summary' })).toBe('Из summary');
    expect(buildMemorySourceLabel({ sourceType: 'manual' })).toBe('Вручную');
  });

  it('describes candidate statuses', () => {
    expect(describeCandidateStatus('pending')).toBe('Ждет проверки');
    expect(describeCandidateStatus('approved')).toBe('Подтвержден');
    expect(describeCandidateStatus('rejected')).toBe('Отклонен');
  });

  it('builds latest context debug run from safe chat journal entries', () => {
    const state = buildMemoryContextDebugState({
      entries: [
        journalEntry({
          id: 'old-memory',
          createdAt: '2026-05-20T08:00:00.000Z',
          runId: 'run-old',
          details: { enabled: false },
          payload: {
            memoryContext: {
              pinned: [{ id: 'memory-old', scopeType: 'project', type: 'fact' }],
              relevant: [],
            },
          },
        }),
        journalEntry({
          id: 'new-memory',
          createdAt: '2026-05-20T08:05:00.000Z',
          runId: 'run-new',
          details: { enabled: true, summaryId: 'summary-fallback' },
          payload: {
            memoryContext: {
              pinned: [
                {
                  id: 'memory-pinned',
                  scopeType: 'project',
                  type: 'rule',
                  sourceType: 'manual',
                  pinned: true,
                  priority: 8,
                  confidence: 0.9,
                  content: 'journal payload content must not be used',
                },
              ],
              relevant: [
                {
                  id: 'memory-relevant',
                  scopeType: 'session',
                  type: 'session-state',
                  sourceType: 'summary',
                  pinned: false,
                  priority: 2,
                  confidence: 0.6,
                },
              ],
              summary: {
                id: 'summary-active',
                content: 'summary payload content must not be used',
              },
            },
          },
        }),
        journalEntry({
          id: 'new-files',
          createdAt: '2026-05-20T08:06:00.000Z',
          event: 'chat.file_context.retrieved',
          runId: 'run-new',
          details: { chunkCount: 2 },
        }),
      ],
      memoryItems: [
        memoryItem({ id: 'memory-pinned', content: 'Pinned memory preview from current state.' }),
        memoryItem({
          id: 'memory-relevant',
          content: 'Relevant memory preview from current state.',
        }),
      ],
    });

    expect(state.latest?.runId).toBe('run-new');
    expect(state.latest?.memoryEnabled).toBe(true);
    expect(state.latest?.activeSummaryId).toBe('summary-active');
    expect(state.latest?.fileContextCount).toBe(2);
    expect(state.latest?.pinnedMemory).toEqual([
      {
        id: 'memory-pinned',
        scopeType: 'project',
        type: 'rule',
        sourceType: 'manual',
        pinned: true,
        priority: 8,
        confidence: 0.9,
        preview: 'Pinned memory preview from current state.',
      },
    ]);
    expect(state.latest?.relevantMemory).toEqual([
      {
        id: 'memory-relevant',
        scopeType: 'session',
        type: 'session-state',
        sourceType: 'summary',
        pinned: false,
        priority: 2,
        confidence: 0.6,
        preview: 'Relevant memory preview from current state.',
      },
    ]);
  });

  it('keeps debug state free of raw journal payload content and internal backend fields', () => {
    const state = buildMemoryContextDebugState({
      entries: [
        journalEntry({
          id: 'safe-memory',
          runId: 'run-safe',
          details: { enabled: true, summaryId: 'summary-safe', storageKey: 'secret-key' },
          payload: {
            memoryContext: {
              pinned: [
                {
                  id: 'memory-safe',
                  scopeType: 'project',
                  type: 'fact',
                  sourceType: 'manual',
                  pinned: true,
                  priority: 1,
                  confidence: null,
                  content: 'DISTINCTIVE_RAW_MEMORY_CONTENT',
                  qdrantId: 'qdrant-secret',
                },
              ],
              relevant: [],
              summary: {
                id: 'summary-safe',
                content: 'DISTINCTIVE_RAW_SUMMARY_CONTENT',
              },
            },
            chunks: [{ path: 'F:\\secret\\notes.md', hash: 'qdrant-secret' }],
          },
        }),
        journalEntry({
          id: 'safe-failure',
          event: 'chat.file_context.failed',
          level: 'error',
          runId: 'run-safe',
          message: 'Safe file retrieval failed.',
          error: {
            message: 'Safe failure message',
            localPath: 'F:\\secret\\notes.md',
            storageKey: 'secret-key',
          },
        }),
      ],
      memoryItems: [memoryItem({ id: 'memory-safe', content: 'Current safe preview.' })],
    });

    const serialized = JSON.stringify(state);

    expect(serialized).toContain('memory-safe');
    expect(serialized).toContain('Safe failure message');
    expect(serialized).not.toContain('DISTINCTIVE_RAW_MEMORY_CONTENT');
    expect(serialized).not.toContain('DISTINCTIVE_RAW_SUMMARY_CONTENT');
    expect(serialized).not.toContain('F:\\secret\\notes.md');
    expect(serialized).not.toContain('qdrant-secret');
    expect(serialized).not.toContain('secret-key');
  });

  it('formats debug labels and truncates long current memory previews', () => {
    const state = buildMemoryContextDebugState({
      entries: [
        journalEntry({
          runId: 'run-long',
          details: { enabled: false },
          payload: {
            memoryContext: {
              pinned: [
                {
                  id: 'memory-long',
                  scopeType: 'project',
                  type: 'note',
                  sourceType: 'manual',
                  pinned: true,
                  priority: 0,
                  confidence: null,
                },
              ],
              relevant: [],
            },
          },
        }),
      ],
      memoryItems: [
        memoryItem({
          id: 'memory-long',
          content: `Long preview ${'word '.repeat(40)}`,
        }),
      ],
    });

    const preview = state.latest?.pinnedMemory[0]?.preview;

    expect(describeMemoryDebugRunStatus(false)).toBe('Память отключена');
    expect(describeMemoryDebugFailureArea('memory')).toBe('Память');
    expect(preview).toBeDefined();
    expect(preview?.endsWith('...')).toBe(true);
    expect(preview?.length).toBeLessThanOrEqual(123);
  });

  it('replaces sensitive failure messages with a generic debug message', () => {
    const state = buildMemoryContextDebugState({
      entries: [
        journalEntry({
          id: 'sensitive-failure',
          event: 'chat.file_context.failed',
          level: 'error',
          runId: 'run-sensitive',
          message: 'Fallback failure message.',
          error: {
            message: 'Failed for F:\\secret\\notes.md qdrant-secret storage-secret secret-key.',
          },
        }),
      ],
      memoryItems: [],
    });

    const serialized = JSON.stringify(state);

    expect(state.latest?.retrievalFailures).toEqual([
      {
        area: 'files',
        message: 'Ошибка извлечения контекста.',
      },
    ]);
    expect(describeMemoryDebugFailureArea('files')).toBe('Файлы');
    expect(serialized).not.toContain('F:\\secret\\notes.md');
    expect(serialized).not.toContain('qdrant-secret');
    expect(serialized).not.toContain('storage-secret');
    expect(serialized).not.toContain('secret-key');
  });
});
