import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import {
  prependStoryHubMapEntities,
  prependStoryHubMapRelations,
  type StoryMapLoadState,
} from '@features/story/story-project-hub-map-state';

type StoryCodexEntity = IpcResponse<'storyCodex:listEntities'>[number];
type StoryCodexRelation = IpcResponse<'storyCodex:listRelations'>[number];
type StoryHubSession = IpcResponse<'sessions:list'>[number];

const storyEntity = (overrides: Partial<StoryCodexEntity> = {}): StoryCodexEntity => ({
  attributes: {},
  createdAt: '2026-05-18T07:50:00.000Z',
  id: 'entity-1',
  kindId: 'character',
  label: 'Ника',
  projectId: 'project-1',
  refSlug: 'CH_NIKA_1',
  status: 'active',
  summary: 'Персонаж.',
  updatedAt: '2026-05-18T07:50:00.000Z',
  visibility: 'assistant-visible',
  ...overrides,
});

const storyRelation = (overrides: Partial<StoryCodexRelation> = {}): StoryCodexRelation => ({
  attributes: {},
  createdAt: '2026-05-18T07:52:00.000Z',
  id: 'relation-1',
  projectId: 'project-1',
  relationType: 'друг',
  sourceEntityId: 'entity-1',
  status: 'active',
  strength: 30,
  targetEntityId: 'entity-2',
  updatedAt: '2026-05-18T07:52:00.000Z',
  visibility: 'assistant-visible',
  ...overrides,
});

const storySession = (overrides: Partial<StoryHubSession> = {}): StoryHubSession => ({
  archivedAt: null,
  createdAt: '2026-05-18T08:00:00.000Z',
  id: 'session-1',
  projectId: 'project-1',
  settings: {},
  summary: null,
  title: 'Сцена 1',
  updatedAt: '2026-05-18T08:00:00.000Z',
  ...overrides,
});

const mapState = (overrides: Partial<StoryMapLoadState> = {}): StoryMapLoadState => ({
  entities: [storyEntity({ id: 'existing-entity', label: 'Старая карточка' })],
  relations: [storyRelation({ id: 'existing-relation' })],
  sessions: [storySession()],
  status: 'loading',
  ...overrides,
});

describe('story-project-hub-map-state', () => {
  it('prepends created entities and marks map state loaded', () => {
    const current = mapState();
    const created = [
      storyEntity({ id: 'created-1', label: 'Новая карточка 1' }),
      storyEntity({ id: 'created-2', label: 'Новая карточка 2' }),
    ];

    expect(prependStoryHubMapEntities(current, created)).toEqual({
      ...current,
      entities: [...created, ...current.entities],
      status: 'loaded',
    });
  });

  it('prepends created relations and marks map state loaded', () => {
    const current = mapState({ status: 'error' });
    const created = [
      storyRelation({ id: 'created-relation-1' }),
      storyRelation({ id: 'created-relation-2' }),
    ];

    expect(prependStoryHubMapRelations(current, created)).toEqual({
      ...current,
      relations: [...created, ...current.relations],
      status: 'loaded',
    });
  });
});
