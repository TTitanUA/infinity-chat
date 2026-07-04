import { describe, expect, it } from 'vitest';
import {
  selectStoryProjectsForPicker,
  type StoryProjectPickerItem,
} from '@features/story/copilot/copilot-project-picker-model';

const timestamp = '2026-07-03T10:00:00.000Z';

function projectItem(overrides: Partial<StoryProjectPickerItem> = {}): StoryProjectPickerItem {
  return {
    chatModelId: null,
    createdAt: timestamp,
    embeddingModelId: null,
    id: 'story-a',
    language: 'ru',
    lastOpenedAt: timestamp,
    nsfw: false,
    providerId: null,
    status: 'active',
    tags: [],
    title: 'Мир приключений',
    type: 'interactive-story',
    updatedAt: timestamp,
    ...overrides,
  };
}

describe('selectStoryProjectsForPicker', () => {
  it('оставляет только interactive-story проекты', () => {
    const projects = [
      projectItem({ id: 'story-a', type: 'interactive-story' }),
      projectItem({ id: 'chat-a', type: 'chat' }),
      projectItem({ id: 'roleplay-a', type: 'roleplay' }),
    ];

    expect(selectStoryProjectsForPicker(projects).map((project) => project.id)).toEqual([
      'story-a',
    ]);
  });

  it('отсеивает архивные проекты', () => {
    const projects = [
      projectItem({ id: 'active-a', status: 'active' }),
      projectItem({ id: 'archived-a', status: 'archived' }),
    ];

    expect(selectStoryProjectsForPicker(projects).map((project) => project.id)).toEqual([
      'active-a',
    ]);
  });

  it('сортирует по updatedAt по убыванию (свежие сверху)', () => {
    const projects = [
      projectItem({ id: 'older', updatedAt: '2026-07-01T10:00:00.000Z' }),
      projectItem({ id: 'newest', updatedAt: '2026-07-03T10:00:00.000Z' }),
      projectItem({ id: 'middle', updatedAt: '2026-07-02T10:00:00.000Z' }),
    ];

    expect(selectStoryProjectsForPicker(projects).map((project) => project.id)).toEqual([
      'newest',
      'middle',
      'older',
    ]);
  });

  it('пустой вход даёт пустой выход', () => {
    expect(selectStoryProjectsForPicker([])).toEqual([]);
  });

  it('не мутирует исходный массив', () => {
    const projects = [
      projectItem({ id: 'a', updatedAt: '2026-07-01T10:00:00.000Z' }),
      projectItem({ id: 'b', updatedAt: '2026-07-02T10:00:00.000Z' }),
    ];
    const original = [...projects];

    selectStoryProjectsForPicker(projects);

    expect(projects).toEqual(original);
  });
});
