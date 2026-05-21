import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import {
  buildMemorySourceLabel,
  describeCandidateStatus,
  describeMemoryScope,
  describeMemoryScopeDetails,
  describeMemoryType,
  describePriority,
  filterMemoryCandidatesForReview,
  filterMemoryItemsForReview,
  getMemoryTypesForScope,
  sortMemoryItemsForReview,
} from '@features/memory';

type MemoryItem = IpcResponse<'memory:listProjectMemory'>[number];
type MemoryCandidate = IpcResponse<'memory:listCandidates'>[number];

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
    expect(filterMemoryCandidatesForReview(candidates, 'сообщения').map((item) => item.id)).toEqual([
      'project-preference',
    ]);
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
});
