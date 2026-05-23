import type { IpcResponse } from '@shared/ipc';

const PROJECT_DATE_TIME_ZONE = 'Europe/Kiev';

export type ProjectListItem = IpcResponse<'projects:list'>[number];
export type ProjectTypeFilter = 'all' | ProjectListItem['type'];
export type ProjectStatusTone = 'success' | 'warning' | 'info';

export type ProjectFilters = {
  readonly query: string;
  readonly type: ProjectTypeFilter;
  readonly includeArchived?: boolean;
  readonly includeNsfw?: boolean;
  readonly needsAttentionOnly?: boolean;
};

export type ProjectStatus = {
  readonly labelKey: 'ready' | 'providerRequired' | 'archived';
  readonly tone: ProjectStatusTone;
};

export type ProjectDateLabels = {
  readonly never: string;
  readonly today: string;
  readonly yesterday: string;
};

type KievDateParts = {
  readonly day: number;
  readonly month: number;
  readonly year: number;
};

const defaultProjectDateLabels: ProjectDateLabels = {
  never: 'Не открывался',
  today: 'Сегодня',
  yesterday: 'Вчера',
};

const datePartsFormatter = new Intl.DateTimeFormat('ru-RU', {
  day: '2-digit',
  month: '2-digit',
  timeZone: PROJECT_DATE_TIME_ZONE,
  year: 'numeric',
});

const timeFormatter = new Intl.DateTimeFormat('ru-RU', {
  hour: '2-digit',
  hour12: false,
  minute: '2-digit',
  timeZone: PROJECT_DATE_TIME_ZONE,
});

const longDateFormatter = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
  timeZone: PROJECT_DATE_TIME_ZONE,
  year: 'numeric',
});

function getKievDateParts(date: Date): KievDateParts {
  let day = 0;
  let month = 0;
  let year = 0;

  for (const part of datePartsFormatter.formatToParts(date)) {
    if (part.type === 'day') {
      day = Number(part.value);
    }

    if (part.type === 'month') {
      month = Number(part.value);
    }

    if (part.type === 'year') {
      year = Number(part.value);
    }
  }

  return { day, month, year };
}

function getDayDistance(left: KievDateParts, right: KievDateParts): number {
  const leftUtc = Date.UTC(left.year, left.month - 1, left.day);
  const rightUtc = Date.UTC(right.year, right.month - 1, right.day);

  return Math.round((leftUtc - rightUtc) / 86_400_000);
}

function formatLongDateWithoutEra(date: Date): string {
  const parts = longDateFormatter.formatToParts(date);
  const day = parts.find((part) => part.type === 'day')?.value;
  const month = parts.find((part) => part.type === 'month')?.value;
  const year = parts.find((part) => part.type === 'year')?.value;

  return [day, month, year].filter((part): part is string => Boolean(part)).join(' ');
}

export function formatProjectLastOpened(
  value: string | null,
  now = new Date(),
  labels: ProjectDateLabels = defaultProjectDateLabels,
): string {
  if (value === null) {
    return labels.never;
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return labels.never;
  }

  const dayDistance = getDayDistance(getKievDateParts(now), getKievDateParts(date));

  if (dayDistance === 0) {
    return `${labels.today}, ${timeFormatter.format(date)}`;
  }

  if (dayDistance === 1) {
    return `${labels.yesterday}, ${timeFormatter.format(date)}`;
  }

  return formatLongDateWithoutEra(date);
}

export function getProjectStatus(project: ProjectListItem): ProjectStatus {
  if (project.status === 'archived') {
    return {
      labelKey: 'archived',
      tone: 'info',
    };
  }

  if (!project.providerId || !project.chatModelId) {
    return {
      labelKey: 'providerRequired',
      tone: 'warning',
    };
  }

  return {
    labelKey: 'ready',
    tone: 'success',
  };
}

function matchesQuery(project: ProjectListItem, query: string): boolean {
  if (query.length === 0) {
    return true;
  }

  const searchableValues = [project.title, project.language, project.type, ...project.tags];

  return searchableValues.some((value) => value.toLocaleLowerCase('ru-RU').includes(query));
}

export function filterProjects(
  projects: readonly ProjectListItem[],
  filters: ProjectFilters,
): ProjectListItem[] {
  const normalizedQuery = filters.query.trim().toLocaleLowerCase('ru-RU');

  return projects.filter((project) => {
    if (!filters.includeArchived && project.status === 'archived') {
      return false;
    }

    if (filters.type !== 'all' && project.type !== filters.type) {
      return false;
    }

    if (!filters.includeNsfw && project.nsfw) {
      return false;
    }

    if (filters.needsAttentionOnly && getProjectStatus(project).labelKey !== 'providerRequired') {
      return false;
    }

    return matchesQuery(project, normalizedQuery);
  });
}
