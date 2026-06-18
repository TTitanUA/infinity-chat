import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import {
  prependStoryHubMapEntities,
  prependStoryHubMapEntity,
  prependStoryHubMapRelations,
  prependStoryHubMapSession,
  removeStoryHubMapMemoryItem,
  removeStoryHubMapRelation,
  updateStoryHubMapMemoryItem,
  type StoryMapLoadState,
} from '@features/story/story-project-hub-map-state';

type StoryCodexEntity = IpcResponse<'storyCodex:listEntities'>[number];
type StoryCodexRelation = IpcResponse<'storyCodex:listRelations'>[number];
type StoryHubSession = IpcResponse<'sessions:list'>[number];
type StoryHubMemoryItem = IpcResponse<'memory:listProjectMemory'>[number];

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

const storyMemoryItem = (overrides: Partial<StoryHubMemoryItem> = {}): StoryHubMemoryItem =>
  ({
    id: 'memory-1',
    type: 'note',
    content: 'Память.',
    pinned: false,
    ...overrides,
  }) as StoryHubMemoryItem;

const mapState = (overrides: Partial<StoryMapLoadState> = {}): StoryMapLoadState => ({
  entities: [storyEntity({ id: 'existing-entity', label: 'Старая карточка' })],
  memoryItems: [],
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

  it('prepends one manually created entity and marks map state loaded', () => {
    const current = mapState({ status: 'error' });
    const created = storyEntity({ id: 'created-manual-entity', label: 'Новый персонаж' });

    expect(prependStoryHubMapEntity(current, created)).toEqual({
      ...current,
      entities: [created, ...current.entities],
      status: 'loaded',
    });
  });

  it('prepends one created scene session and marks map state loaded', () => {
    const current = mapState();
    const created = storySession({ id: 'created-scene', title: 'Сцена 2' });

    expect(prependStoryHubMapSession(current, created)).toEqual({
      ...current,
      sessions: [created, ...current.sessions],
      status: 'loaded',
    });
  });

  it('removes an archived relation and marks map state loaded', () => {
    const keptRelation = storyRelation({ id: 'keep-relation' });
    const current = mapState({
      relations: [keptRelation, storyRelation({ id: 'remove-relation' })],
    });

    expect(removeStoryHubMapRelation(current, 'remove-relation')).toEqual({
      ...current,
      relations: [keptRelation],
      status: 'loaded',
    });
  });

  it('replaces an updated memory item in place and marks map state loaded', () => {
    const kept = storyMemoryItem({ id: 'keep-memory', content: 'Без изменений.' });
    const current = mapState({
      status: 'error',
      memoryItems: [kept, storyMemoryItem({ id: 'edit-memory', content: 'Старое.' })],
    });
    const updated = storyMemoryItem({ id: 'edit-memory', content: 'Новое.', pinned: true });

    expect(updateStoryHubMapMemoryItem(current, updated)).toEqual({
      ...current,
      memoryItems: [kept, updated],
      status: 'loaded',
    });
  });

  it('removes a deleted memory item and marks map state loaded', () => {
    const kept = storyMemoryItem({ id: 'keep-memory' });
    const current = mapState({
      memoryItems: [kept, storyMemoryItem({ id: 'remove-memory' })],
    });

    expect(removeStoryHubMapMemoryItem(current, 'remove-memory')).toEqual({
      ...current,
      memoryItems: [kept],
      status: 'loaded',
    });
  });
});
