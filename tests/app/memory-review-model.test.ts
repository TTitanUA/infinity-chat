import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import {
  buildMemorySourceLabel,
  describeCandidateStatus,
  describeMemoryScope,
  describeMemoryType,
  sortMemoryItemsForReview,
} from '@features/memory';

type MemoryItem = IpcResponse<'memory:listProjectMemory'>[number];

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
