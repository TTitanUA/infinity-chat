import { describe, expect, it } from 'vitest';
import {
  filterProjects,
  formatProjectLastOpened,
  getProjectStatus,
  type ProjectFilters,
  type ProjectListItem,
  type ProjectStatusTone,
} from '@features/projects/project-list-model';

const baseProject = {
  chatModelId: 'chat-model',
  createdAt: '2026-05-01T08:00:00.000Z',
  embeddingModelId: 'embedding-model',
  id: 'project-1',
  language: 'ru',
  lastOpenedAt: '2026-05-18T07:15:00.000Z',
  nsfw: false,
  providerId: 'provider-1',
  tags: ['memory', 'local-first'],
  title: 'Personal Assistant',
  type: 'chat',
  updatedAt: '2026-05-18T07:15:00.000Z',
} satisfies ProjectListItem;

function project(overrides: Partial<ProjectListItem> = {}): ProjectListItem {
  return {
    ...baseProject,
    ...overrides,
  };
}

describe('formatProjectLastOpened', () => {
  const now = new Date('2026-05-18T12:00:00.000+03:00');

  it('returns a quiet empty-state label when the project was never opened', () => {
    expect(formatProjectLastOpened(null, now)).toBe('Не открывался');
  });

  it('returns a quiet empty-state label for malformed timestamps', () => {
    expect(formatProjectLastOpened('not-a-date', now)).toBe('Не открывался');
    expect(formatProjectLastOpened('', now)).toBe('Не открывался');
  });

  it('formats same-day timestamps in the Europe/Kiev timezone', () => {
    expect(formatProjectLastOpened('2026-05-18T05:07:00.000Z', now)).toBe('Сегодня, 08:07');
  });

  it('formats previous-day timestamps in the Europe/Kiev timezone', () => {
    expect(formatProjectLastOpened('2026-05-17T18:30:00.000Z', now)).toBe('Вчера, 21:30');
  });

  it('formats older timestamps as a Russian calendar date', () => {
    expect(formatProjectLastOpened('2026-05-12T09:00:00.000Z', now)).toBe('12 мая 2026');
  });

  it('accepts localized labels for relative and empty dates', () => {
    const labels = {
      never: 'Never opened',
      today: 'Today',
      yesterday: 'Yesterday',
    };

    expect(formatProjectLastOpened(null, now, labels)).toBe('Never opened');
    expect(formatProjectLastOpened('2026-05-18T05:07:00.000Z', now, labels)).toBe('Today, 08:07');
    expect(formatProjectLastOpened('2026-05-17T18:30:00.000Z', now, labels)).toBe(
      'Yesterday, 21:30',
    );
  });
});

describe('filterProjects', () => {
  const projects: readonly ProjectListItem[] = [
    project({
      id: 'assistant',
      language: 'ru',
      tags: ['memory', 'local-first'],
      title: 'Personal Assistant',
      type: 'chat',
    }),
    project({
      id: 'story',
      language: 'en',
      nsfw: true,
      tags: ['lore', 'draft'],
      title: 'Worldbuilding Notes',
      type: 'interactive-story',
    }),
    project({
      chatModelId: null,
      id: 'roleplay',
      language: 'ru',
      tags: ['npc', 'dialogue'],
      title: 'Roleplay Lab',
      type: 'roleplay',
    }),
  ];

  it('filters projects for each accepted project type filter', () => {
    expect(
      filterProjects(projects, {
        includeNsfw: true,
        needsAttentionOnly: false,
        query: '',
        type: 'all',
      }).map(({ id }) => id),
    ).toEqual(['assistant', 'story', 'roleplay']);
    expect(
      filterProjects(projects, {
        includeNsfw: true,
        needsAttentionOnly: false,
        query: '',
        type: 'chat',
      }).map(({ id }) => id),
    ).toEqual(['assistant']);
    expect(
      filterProjects(projects, {
        includeNsfw: true,
        needsAttentionOnly: false,
        query: '',
        type: 'interactive-story',
      }).map(({ id }) => id),
    ).toEqual(['story']);
    expect(
      filterProjects(projects, {
        includeNsfw: true,
        needsAttentionOnly: false,
        query: '',
        type: 'roleplay',
      }).map(({ id }) => id),
    ).toEqual(['roleplay']);
  });

  it('matches query text across title, language, type, and tags', () => {
    const baseFilters = {
      includeNsfw: true,
      needsAttentionOnly: false,
      type: 'all',
    } satisfies Omit<ProjectFilters, 'query'>;

    expect(
      filterProjects(projects, { ...baseFilters, query: 'assistant' }).map(({ id }) => id),
    ).toEqual(['assistant']);
    expect(filterProjects(projects, { ...baseFilters, query: 'en' }).map(({ id }) => id)).toEqual([
      'story',
    ]);
    expect(
      filterProjects(projects, { ...baseFilters, query: 'roleplay' }).map(({ id }) => id),
    ).toEqual(['roleplay']);
    expect(filterProjects(projects, { ...baseFilters, query: 'lore' }).map(({ id }) => id)).toEqual(
      ['story'],
    );
  });

  it('filters by project type', () => {
    expect(
      filterProjects(projects, {
        includeNsfw: true,
        needsAttentionOnly: false,
        query: '',
        type: 'interactive-story',
      }).map(({ id }) => id),
    ).toEqual(['story']);
  });

  it('excludes NSFW projects unless requested', () => {
    expect(
      filterProjects(projects, {
        includeNsfw: false,
        needsAttentionOnly: false,
        query: '',
        type: 'all',
      }).map(({ id }) => id),
    ).toEqual(['assistant', 'roleplay']);
  });

  it('returns only projects that need provider attention when requested', () => {
    expect(
      filterProjects(projects, {
        includeNsfw: true,
        needsAttentionOnly: true,
        query: '',
        type: 'all',
      }).map(({ id }) => id),
    ).toEqual(['roleplay']);
  });
});

describe('getProjectStatus', () => {
  it('marks projects with provider and chat model as quietly ready', () => {
    const status = getProjectStatus(project());
    const readyTone: ProjectStatusTone = status.tone;

    expect(status).toEqual({
      labelKey: 'ready',
      tone: 'success',
    });
    expect(readyTone).toBe('success');
  });

  it('marks projects without a provider or chat model as needing provider attention', () => {
    expect(getProjectStatus(project({ providerId: null }))).toEqual({
      labelKey: 'providerRequired',
      tone: 'warning',
    });
    expect(getProjectStatus(project({ chatModelId: null }))).toEqual({
      labelKey: 'providerRequired',
      tone: 'warning',
    });
  });
});
