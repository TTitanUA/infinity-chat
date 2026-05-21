import type { IpcResponse } from '@shared/ipc';

type MemoryItem = IpcResponse<'memory:listProjectMemory'>[number];
type MemoryCandidate = IpcResponse<'memory:listCandidates'>[number];
type MemoryType = MemoryItem['type'];
type MemoryScope = MemoryItem['scopeType'];
type MemorySourceType = MemoryItem['sourceType'];
type CandidateStatus = IpcResponse<'memory:listCandidates'>[number]['status'];
type WritableMemoryScope = Extract<MemoryScope, 'project' | 'session' | 'user'>;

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

const writableScopeDescriptions: Record<WritableMemoryScope, string> = {
  project: 'Запись будет доступна всему проекту и будущим сессиям.',
  session: 'Запись будет привязана к текущей сессии и ее контексту.',
  user: 'Запись описывает пользователя и может использоваться шире проекта.',
};

const memoryTypesByScope: Record<WritableMemoryScope, readonly MemoryType[]> = {
  project: ['fact', 'preference', 'rule', 'note', 'project-state'],
  session: ['fact', 'note', 'rule', 'session-state'],
  user: ['preference', 'fact', 'note'],
};

export function describeMemoryType(type: MemoryType): string {
  return memoryTypeLabels[type];
}

export function describeMemoryScope(scope: MemoryScope): string {
  return memoryScopeLabels[scope];
}

export function describeMemoryScopeDetails(scope: WritableMemoryScope): string {
  return writableScopeDescriptions[scope];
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

export function filterMemoryItemsForReview(
  items: readonly MemoryItem[],
  query: string,
): MemoryItem[] {
  const normalizedQuery = normalizeSearch(query);

  if (normalizedQuery.length === 0) {
    return [...items];
  }

  return items.filter((item) =>
    normalizeSearch(
      [
        item.content,
        describeMemoryType(item.type),
        describeMemoryScope(item.scopeType),
        buildMemorySourceLabel(item),
      ].join(' '),
    ).includes(normalizedQuery),
  );
}

export function filterMemoryCandidatesForReview(
  candidates: readonly MemoryCandidate[],
  query: string,
): MemoryCandidate[] {
  const normalizedQuery = normalizeSearch(query);

  if (normalizedQuery.length === 0) {
    return [...candidates];
  }

  return candidates.filter((candidate) =>
    normalizeSearch(
      [
        candidate.content,
        describeMemoryType(candidate.type),
        describeMemoryScope(candidate.scopeType),
        buildMemorySourceLabel(candidate),
        describeCandidateStatus(candidate.status),
      ].join(' '),
    ).includes(normalizedQuery),
  );
}

export function getMemoryTypesForScope(scope: WritableMemoryScope): readonly MemoryType[] {
  return memoryTypesByScope[scope];
}

export function describePriority(priority: number): string {
  if (priority < 0) {
    return 'низкий приоритет';
  }

  if (priority > 0) {
    return 'высокий приоритет';
  }

  return 'обычный приоритет';
}

export function describeMemoryCombination(input: {
  readonly priority: number;
  readonly scopeType: WritableMemoryScope;
  readonly type: MemoryType;
}): string {
  const priority =
    input.priority < 0
      ? 'низким приоритетом'
      : input.priority > 0
        ? 'высоким приоритетом'
        : 'обычным приоритетом';

  return `${describeMemoryType(input.type)} с ${priority} в области "${describeMemoryScope(input.scopeType)}".`;
}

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

function normalizeSearch(value: string): string {
  return value.trim().toLocaleLowerCase('ru-RU');
}
