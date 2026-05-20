import type { IpcResponse } from '@shared/ipc';

type MemoryItem = IpcResponse<'memory:listProjectMemory'>[number];
type MemoryType = MemoryItem['type'];
type MemoryScope = MemoryItem['scopeType'];
type MemorySourceType = MemoryItem['sourceType'];
type CandidateStatus = IpcResponse<'memory:listCandidates'>[number]['status'];

const memoryTypeLabels: Record<MemoryType, string> = {
  fact: 'Факт',
  note: 'Заметка',
  preference: 'Предпочтение',
  'project-state': 'Состояние проекта',
  rule: 'Правило',
  'session-state': 'Состояние сессии',
};

const memoryScopeLabels: Record<MemoryScope, string> = {
  file: 'Файл',
  project: 'Проект',
  session: 'Сессия',
  user: 'Пользователь',
};

const memorySourceLabels: Record<MemorySourceType, string> = {
  file: 'Из файла',
  manual: 'Вручную',
  message: 'Из сообщения',
  summary: 'Из summary',
};

const candidateStatusLabels: Record<CandidateStatus, string> = {
  approved: 'Подтвержден',
  edited: 'Изменен',
  pending: 'Ждет проверки',
  rejected: 'Отклонен',
};

export function describeMemoryType(type: MemoryType): string {
  return memoryTypeLabels[type];
}

export function describeMemoryScope(scope: MemoryScope): string {
  return memoryScopeLabels[scope];
}

export function describeCandidateStatus(status: CandidateStatus): string {
  return candidateStatusLabels[status];
}

export function buildMemorySourceLabel(input: { readonly sourceType: MemorySourceType }): string {
  return memorySourceLabels[input.sourceType];
}

export function sortMemoryItemsForReview(items: readonly MemoryItem[]): MemoryItem[] {
  return [...items].sort((left, right) => {
    if (left.pinned !== right.pinned) {
      return left.pinned ? -1 : 1;
    }

    if (left.priority !== right.priority) {
      return right.priority - left.priority;
    }

    return right.updatedAt.localeCompare(left.updatedAt);
  });
}

export const sortMemoryItems = sortMemoryItemsForReview;

export function formatConfidence(confidence: number | null): string | null {
  if (confidence === null) {
    return null;
  }

  return `${Math.round(confidence * 100)}%`;
}

export function describeMemoryEventType(eventType: string): string {
  const eventLabels: Record<string, string> = {
    'memory.candidate.approved': 'Кандидат подтвержден',
    'memory.candidate.created': 'Кандидат найден',
    'memory.candidate.rejected': 'Кандидат отклонен',
    'memory.created': 'Запись создана',
    'memory.deleted': 'Запись удалена',
    'memory.pinned': 'Запись закреплена',
    'memory.unpinned': 'Запись откреплена',
    'memory.updated': 'Запись изменена',
  };

  return eventLabels[eventType] ?? 'Событие памяти';
}
