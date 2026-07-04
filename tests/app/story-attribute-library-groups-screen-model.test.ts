import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import {
  buildDeleteLibraryGroupConfirmText,
  countTemplatesInGroup,
  sortLibraryGroups,
  type StoryAttributeLibraryGroup,
  type StoryAttributeLibraryTemplateForGroupCount,
} from '@features/library/story-attribute-library-groups-screen-model';

const timestamp = '2026-07-04T12:00:00.000Z';

describe('story attribute library groups screen model', () => {
  describe('sortLibraryGroups', () => {
    it('sorts by sortOrder, then by key for ties', () => {
      const groups = [
        group({ id: 'g-notes', key: 'notes', sortOrder: 40 }),
        group({ id: 'g-appearance', key: 'appearance', sortOrder: 10 }),
        group({ id: 'g-z-tie', key: 'z_tie', sortOrder: 20 }),
        group({ id: 'g-a-tie', key: 'a_tie', sortOrder: 20 }),
      ];

      expect(sortLibraryGroups(groups).map((entry) => entry.id)).toEqual([
        'g-appearance',
        'g-a-tie',
        'g-z-tie',
        'g-notes',
      ]);
    });

    it('does not mutate the input array', () => {
      const groups = [
        group({ id: 'g-notes', sortOrder: 40 }),
        group({ id: 'g-appearance', sortOrder: 10 }),
      ];
      const original = [...groups];

      sortLibraryGroups(groups);

      expect(groups).toEqual(original);
    });
  });

  describe('countTemplatesInGroup', () => {
    it('counts only templates whose settings.group matches the given key', () => {
      const templates = [
        template({ id: 'template-1', settings: { group: 'gear' } }),
        template({ id: 'template-2', settings: { group: 'gear' } }),
        template({ id: 'template-3', settings: { group: 'notes' } }),
        template({ id: 'template-4', settings: {} }),
      ];

      expect(countTemplatesInGroup(templates, 'gear')).toBe(2);
      expect(countTemplatesInGroup(templates, 'notes')).toBe(1);
      expect(countTemplatesInGroup(templates, 'unknown')).toBe(0);
    });
  });

  describe('buildDeleteLibraryGroupConfirmText', () => {
    it('mentions the category label and the template count', () => {
      expect(
        buildDeleteLibraryGroupConfirmText({ label: 'Снаряжение', templateCount: 3 }),
      ).toBe('Удалить категорию «Снаряжение»? Шаблоны (3) останутся без категории.');
    });

    it('still renders a sentence when the template count is zero', () => {
      expect(buildDeleteLibraryGroupConfirmText({ label: 'Магия', templateCount: 0 })).toBe(
        'Удалить категорию «Магия»? Шаблоны (0) останутся без категории.',
      );
    });
  });
});

function group(overrides: Partial<StoryAttributeLibraryGroup> = {}): StoryAttributeLibraryGroup {
  return {
    id: 'group-1',
    kindId: 'character',
    key: 'appearance',
    label: 'Облик',
    sortOrder: 10,
    isSystem: true,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

function template(
  overrides: Partial<StoryAttributeLibraryTemplateForGroupCount> = {},
): StoryAttributeLibraryTemplateForGroupCount {
  return {
    id: 'template-1',
    kindId: 'character',
    key: 'appearance',
    label: 'Внешность',
    description: '',
    fieldType: 'tag_list',
    valueFormat: 'sd_visual_tags',
    genderScope: 'all',
    defaultVisibility: 'public',
    includeInContext: true,
    isRequired: false,
    isNsfw: false,
    promptHint: '',
    settings: {},
    sortOrder: 100,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  } satisfies IpcResponse<'storyLibrary:listTemplates'>[number];
}
