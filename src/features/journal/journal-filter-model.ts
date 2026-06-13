import type { IpcRequest } from '@shared/ipc';

export type JournalLevelFilter = 'all' | 'trace' | 'debug' | 'info' | 'warn' | 'error';
export type JournalAreaFilter =
  | 'all'
  | 'chat'
  | 'ipc'
  | 'files'
  | 'startup'
  | 'shutdown'
  | 'journal';

export type JournalFilterState = {
  readonly level: JournalLevelFilter;
  readonly area: JournalAreaFilter;
  readonly query: string;
  readonly since: string;
  readonly until: string;
};

export const defaultJournalFilterState: JournalFilterState = {
  area: 'all',
  level: 'all',
  query: '',
  since: '',
  until: '',
};

export function buildJournalListInput(filters: JournalFilterState): IpcRequest<'journal:list'> {
  const since = normalizeDateTimeInput(filters.since);
  const until = normalizeDateTimeInput(filters.until);

  return {
    ...(filters.level === 'all' ? {} : { levels: [filters.level] }),
    ...(filters.area === 'all' ? {} : { areas: [filters.area] }),
    ...(filters.query.trim().length === 0 ? {} : { query: filters.query.trim() }),
    ...(since === null ? {} : { since }),
    ...(until === null ? {} : { until }),
    limit: 100,
  };
}

export function formatJournalTimestamp(timestamp: string): string {
  const date = new Date(timestamp);

  if (Number.isNaN(date.getTime())) {
    return '';
  }

  return new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    month: '2-digit',
    second: '2-digit',
    timeZone: 'Europe/Kiev',
  }).format(date);
}

function normalizeDateTimeInput(value: string): string | null {
  const trimmed = value.trim();

  if (trimmed.length === 0) {
    return null;
  }

  const date = new Date(trimmed);

  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return date.toISOString();
}
