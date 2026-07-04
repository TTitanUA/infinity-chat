// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { Repositories } from '@main/db/repositories';
import {
  buildCopilotLibrarySnapshot,
  formatCopilotLibrarySnapshotBlock,
} from '@main/story/copilot-library-snapshot';

function repositoriesMock(input: {
  readonly templates?: readonly {
    readonly key: string;
    readonly label: string;
    readonly kind_id: string;
    readonly field_type: string;
    readonly is_nsfw: boolean;
    readonly settings_json: unknown;
  }[];
  readonly groups?: readonly {
    readonly key: string;
    readonly label: string;
    readonly kind_id: string;
    readonly is_system: boolean;
  }[];
}): Repositories {
  return {
    storyAttributeLibrary: {
      listTemplates: vi.fn(async () => [...(input.templates ?? [])]),
    },
    storyAttributeLibraryGroups: {
      listGroups: vi.fn(async () => [...(input.groups ?? [])]),
    },
  } as unknown as Repositories;
}

describe('buildCopilotLibrarySnapshot / formatCopilotLibrarySnapshotBlock', () => {
  it('resolves each template category label from the group key in its settings', async () => {
    const repositories = repositoriesMock({
      templates: [
        {
          key: 'combat_style',
          label: 'Боевой стиль',
          kind_id: 'character',
          field_type: 'tag_list',
          is_nsfw: false,
          settings_json: { group: 'appearance' },
        },
        {
          key: 'secret_vice',
          label: 'Тайный порок',
          kind_id: 'character',
          field_type: 'short_text',
          is_nsfw: true,
          settings_json: {},
        },
      ],
      groups: [
        { key: 'appearance', label: 'Облик', kind_id: 'character', is_system: true },
        { key: 'g_gear', label: 'Снаряжение', kind_id: 'character', is_system: false },
      ],
    });

    const snapshot = await buildCopilotLibrarySnapshot(repositories);

    expect(snapshot.templates).toEqual([
      expect.objectContaining({
        key: 'combat_style',
        label: 'Боевой стиль',
        kindId: 'character',
        fieldType: 'tag_list',
        categoryLabel: 'Облик',
        isNsfw: false,
      }),
      expect.objectContaining({
        key: 'secret_vice',
        label: 'Тайный порок',
        categoryLabel: null,
        isNsfw: true,
      }),
    ]);
    expect(snapshot.groups).toEqual([
      expect.objectContaining({ key: 'appearance', label: 'Облик', isSystem: true }),
      expect.objectContaining({ key: 'g_gear', label: 'Снаряжение', isSystem: false }),
    ]);

    const block = formatCopilotLibrarySnapshotBlock(snapshot);

    expect(block).toContain('[Глобальная библиотека атрибутов]');
    expect(block).toContain('[Шаблоны]');
    expect(block).toContain('combat_style | Боевой стиль | tag_list | Облик');
    expect(block).toContain('secret_vice | Тайный порок | short_text | без категории, 18+');
    expect(block).toContain('[Категории]');
    expect(block).toContain('appearance | Облик | системная');
    expect(block).toContain('g_gear | Снаряжение | пользовательская');
  });

  it('falls back to "без категории" when the template group key does not resolve to any known group', async () => {
    const repositories = repositoriesMock({
      templates: [
        {
          key: 'ghost_group',
          label: 'Атрибут-призрак',
          kind_id: 'character',
          field_type: 'tag_list',
          is_nsfw: false,
          settings_json: { group: 'no-such-group' },
        },
      ],
      groups: [],
    });

    const snapshot = await buildCopilotLibrarySnapshot(repositories);

    expect(snapshot.templates[0]).toMatchObject({ categoryLabel: null });

    const block = formatCopilotLibrarySnapshotBlock(snapshot);

    expect(block).toContain('ghost_group | Атрибут-призрак | tag_list | без категории');
  });

  it('renders explicit empty-library placeholders for both sections when the library has nothing yet', async () => {
    const repositories = repositoriesMock({});

    const snapshot = await buildCopilotLibrarySnapshot(repositories);

    expect(snapshot.templates).toEqual([]);
    expect(snapshot.groups).toEqual([]);

    const block = formatCopilotLibrarySnapshotBlock(snapshot);

    expect(block).toContain('Шаблонов пока нет.');
    expect(block).toContain('Категорий пока нет.');
  });
});
