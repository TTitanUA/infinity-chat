import { describe, expect, it } from 'vitest';
import {
  buildStoryArchiveView,
  getStoryArchiveKindLabel,
  type StoryArchiveEntity,
  type StoryArchiveRelation,
} from '@features/story/story-archive-panel-model';

const timestamp = '2026-06-23T10:00:00.000Z';

function entity(overrides: Partial<StoryArchiveEntity> = {}): StoryArchiveEntity {
  return {
    attributes: {},
    createdAt: timestamp,
    id: 'character-anna',
    kindId: 'character',
    label: 'Анна',
    projectId: 'story-project-1',
    refSlug: 'CH_ANNA_1',
    status: 'active',
    summary: 'Соседка из квартиры напротив.',
    updatedAt: timestamp,
    visibility: 'assistant-visible',
    ...overrides,
  };
}

function relation(overrides: Partial<StoryArchiveRelation> = {}): StoryArchiveRelation {
  return {
    attributes: {},
    createdAt: timestamp,
    id: 'relation-1',
    projectId: 'story-project-1',
    relationType: 'соседи',
    sourceEntityId: 'character-anna',
    status: 'active',
    strength: 1,
    targetEntityId: 'character-player',
    updatedAt: timestamp,
    visibility: 'assistant-visible',
    ...overrides,
  };
}

describe('buildStoryArchiveView', () => {
  it('keeps only archived records, dropping active ones', () => {
    const view = buildStoryArchiveView({
      entities: [
        entity({ id: 'a-active', label: 'Активная', status: 'active' }),
        entity({ id: 'a-archived', label: 'Архивная', status: 'archived' }),
      ],
      relations: [
        relation({ id: 'r-active', status: 'active' }),
        relation({ id: 'r-archived', status: 'archived' }),
      ],
    });

    expect(view.isEmpty).toBe(false);
    expect(view.count).toBe(2);
    expect(view.entityGroups.flatMap((group) => group.items).map((item) => item.id)).toEqual([
      'a-archived',
    ]);
    expect(view.relations.map((item) => item.id)).toEqual(['r-archived']);
  });

  it('groups archived entities by kind in the stable section order', () => {
    const view = buildStoryArchiveView({
      entities: [
        entity({ id: 'loc-1', kindId: 'location', label: 'Река', status: 'archived' }),
        entity({ id: 'ch-1', kindId: 'character', label: 'Макс', status: 'archived' }),
        entity({ id: 'ch-2', kindId: 'character', label: 'Алина', status: 'archived' }),
      ],
      relations: [],
    });

    // Персонажи идут раньше локаций (стабильный порядок секций).
    expect(view.entityGroups.map((group) => group.kindId)).toEqual(['character', 'location']);
    expect(view.entityGroups[0]?.kindLabel).toBe('Персонажи');
    // Внутри секции — сортировка по метке (ru): Алина раньше Макса.
    expect(view.entityGroups[0]?.items.map((item) => item.label)).toEqual(['Алина', 'Макс']);
  });

  it('resolves relation side labels from the full (incl. archived) entity set', () => {
    const view = buildStoryArchiveView({
      entities: [
        entity({ id: 'character-anna', label: 'Анна', status: 'active' }),
        entity({ id: 'character-player', label: 'Игрок', status: 'active' }),
      ],
      relations: [
        relation({
          id: 'r-1',
          relationType: 'соседи',
          sourceEntityId: 'character-anna',
          status: 'archived',
          targetEntityId: 'character-player',
        }),
      ],
    });

    expect(view.relations).toEqual([{ id: 'r-1', text: 'Анна → Игрок: соседи' }]);
  });

  it('falls back to ids when a relation side label is unknown', () => {
    const view = buildStoryArchiveView({
      entities: [],
      relations: [
        relation({ id: 'r-1', sourceEntityId: 'ghost-a', status: 'archived', targetEntityId: 'ghost-b' }),
      ],
    });

    expect(view.relations[0]?.text).toBe('ghost-a → ghost-b: соседи');
  });

  it('reports an empty archive when nothing is archived', () => {
    const view = buildStoryArchiveView({
      entities: [entity({ status: 'active' })],
      relations: [relation({ status: 'active' })],
    });

    expect(view.isEmpty).toBe(true);
    expect(view.count).toBe(0);
    expect(view.entityGroups).toEqual([]);
    expect(view.relations).toEqual([]);
  });
});

describe('getStoryArchiveKindLabel', () => {
  it('maps known kinds to plural section labels', () => {
    expect(getStoryArchiveKindLabel('character')).toBe('Персонажи');
    expect(getStoryArchiveKindLabel('location')).toBe('Локации');
    expect(getStoryArchiveKindLabel('quest')).toBe('Линии истории');
  });
});
