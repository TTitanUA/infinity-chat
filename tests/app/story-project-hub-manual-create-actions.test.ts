import { describe, expect, it, vi } from 'vitest';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import { runStoryHubManualCreateFlow } from '@features/story/story-project-hub-manual-create-actions';
import type { StoryHubLayerId } from '@features/story/story-project-hub-map-model';
import type { StoryMapLoadState } from '@features/story/story-project-hub-map-state';

type StoryCodexEntity = IpcResponse<'storyCodex:listEntities'>[number];
type StoryHubSession = IpcResponse<'sessions:list'>[number];

const storyEntity = (overrides: Partial<StoryCodexEntity> = {}): StoryCodexEntity => ({
  attributes: {},
  createdAt: '2026-06-07T00:00:00.000Z',
  id: 'entity-1',
  kindId: 'character',
  label: 'Ника',
  projectId: 'project-1',
  refSlug: 'CH_NIKA_1',
  status: 'active',
  summary: 'Персонаж.',
  updatedAt: '2026-06-07T00:00:00.000Z',
  visibility: 'assistant-visible',
  ...overrides,
});

const storySession = (overrides: Partial<StoryHubSession> = {}): StoryHubSession => ({
  archivedAt: null,
  createdAt: '2026-06-07T00:00:00.000Z',
  id: 'session-1',
  projectId: 'project-1',
  settings: {
    story: {
      sessionKind: 'scene',
    },
  },
  summary: null,
  title: 'Сцена 1',
  updatedAt: '2026-06-07T00:00:00.000Z',
  ...overrides,
});

const mapState = (overrides: Partial<StoryMapLoadState> = {}): StoryMapLoadState => ({
  entities: [storyEntity({ id: 'existing-character', label: 'Новый персонаж' })],
  relations: [],
  sessions: [storySession()],
  status: 'loaded',
  ...overrides,
});

describe('story-project-hub-manual-create-actions', () => {
  it('creates a scene, prepends it to map state and opens the created scene', async () => {
    const currentMapState = mapState();
    const createdScene = storySession({ id: 'created-scene', title: 'Сцена 2' });
    let nextMapState: StoryMapLoadState | null = null;
    const createScene = vi.fn<
      [IpcRequest<'storyScenes:create'>],
      Promise<IpcResponse<'storyScenes:create'>>
    >(async () => createdScene);
    const createEntity = vi.fn();
    const openCreatedScene = vi.fn();
    const setActionStatus = vi.fn();
    const setIsCreatingEntity = vi.fn();
    const setMapLoadState = vi.fn((updater: (current: StoryMapLoadState) => StoryMapLoadState) => {
      nextMapState = updater(currentMapState);
    });
    const setSelectedNodeId = vi.fn();

    await runStoryHubManualCreateFlow({
      createEntity,
      createScene,
      entities: currentMapState.entities,
      isCreatingEntity: false,
      layerId: 'scenes',
      openCreatedScene,
      projectId: 'project-1',
      sessions: currentMapState.sessions,
      setActionStatus,
      setIsCreatingEntity,
      setMapLoadState,
      setSelectedNodeId,
    });

    expect(createScene).toHaveBeenCalledWith({
      projectId: 'project-1',
      title: 'Сцена 2',
    });
    expect(createEntity).not.toHaveBeenCalled();
    expect(nextMapState).toEqual({
      ...currentMapState,
      sessions: [createdScene, ...currentMapState.sessions],
      status: 'loaded',
    });
    expect(openCreatedScene).toHaveBeenCalledWith('created-scene');
    expect(setSelectedNodeId).not.toHaveBeenCalled();
    expect(setIsCreatingEntity.mock.calls).toEqual([[true], [false]]);
    expect(setActionStatus.mock.calls).toEqual([
      [null],
      [{ message: 'Сцена 2 создана.', tone: 'success' }],
    ]);
  });

  it('creates a layer entity, prepends it to map state and selects the created node', async () => {
    const currentMapState = mapState();
    const createdEntity = storyEntity({
      id: 'created-character',
      label: 'Новый персонаж 2',
      refSlug: 'CH_NEW_CHARACTER_2',
    });
    let nextMapState: StoryMapLoadState | null = null;
    const createEntity = vi.fn<
      [IpcRequest<'storyCodex:createEntity'>],
      Promise<IpcResponse<'storyCodex:createEntity'>>
    >(async () => createdEntity);
    const createScene = vi.fn();
    const openCreatedScene = vi.fn();
    const setActionStatus = vi.fn();
    const setIsCreatingEntity = vi.fn();
    const setMapLoadState = vi.fn((updater: (current: StoryMapLoadState) => StoryMapLoadState) => {
      nextMapState = updater(currentMapState);
    });
    const setSelectedNodeId = vi.fn();

    await runStoryHubManualCreateFlow({
      createEntity,
      createScene,
      entities: currentMapState.entities,
      isCreatingEntity: false,
      layerId: 'characters',
      openCreatedScene,
      projectId: 'project-1',
      sessions: currentMapState.sessions,
      setActionStatus,
      setIsCreatingEntity,
      setMapLoadState,
      setSelectedNodeId,
    });

    expect(createEntity).toHaveBeenCalledWith({
      attributes: { name: 'Новый персонаж 2' },
      kindId: 'character',
      label: 'Новый персонаж 2',
      projectId: 'project-1',
      summary: '',
      visibility: 'assistant-visible',
    });
    expect(createScene).not.toHaveBeenCalled();
    expect(nextMapState).toEqual({
      ...currentMapState,
      entities: [createdEntity, ...currentMapState.entities],
      status: 'loaded',
    });
    expect(setSelectedNodeId).toHaveBeenCalledWith('created-character');
    expect(openCreatedScene).not.toHaveBeenCalled();
    expect(setIsCreatingEntity.mock.calls).toEqual([[true], [false]]);
    expect(setActionStatus.mock.calls).toEqual([
      [null],
      [{ message: 'Новый персонаж 2 создан.', tone: 'success' }],
    ]);
  });

  it('keeps guard and failure states outside the Hub component', async () => {
    const currentMapState = mapState();
    const createEntity = vi.fn(async () => {
      throw new Error('db down');
    });
    const createScene = vi.fn();
    const openCreatedScene = vi.fn();
    const setActionStatus = vi.fn();
    const setIsCreatingEntity = vi.fn();
    const setMapLoadState = vi.fn();
    const setSelectedNodeId = vi.fn();

    await runStoryHubManualCreateFlow({
      createEntity,
      createScene,
      entities: currentMapState.entities,
      isCreatingEntity: false,
      // Слой без entity-kind — защитная ветка (в продуктовом наборе слоёв такого слоя нет).
      layerId: 'unknown-layer' as unknown as StoryHubLayerId,
      openCreatedScene,
      projectId: 'project-1',
      sessions: currentMapState.sessions,
      setActionStatus,
      setIsCreatingEntity,
      setMapLoadState,
      setSelectedNodeId,
    });

    expect(setActionStatus).toHaveBeenCalledWith({
      message: 'Создание пока доступно для персонажей, групп, локаций и канона.',
      tone: 'warning',
    });
    expect(createEntity).not.toHaveBeenCalled();
    expect(createScene).not.toHaveBeenCalled();
    expect(setIsCreatingEntity).not.toHaveBeenCalled();

    await runStoryHubManualCreateFlow({
      createEntity,
      createScene,
      entities: currentMapState.entities,
      isCreatingEntity: false,
      layerId: 'locations',
      openCreatedScene,
      projectId: 'project-1',
      sessions: currentMapState.sessions,
      setActionStatus,
      setIsCreatingEntity,
      setMapLoadState,
      setSelectedNodeId,
    });

    expect(setActionStatus).toHaveBeenLastCalledWith({
      message: 'Не удалось создать сущность слоя.',
      tone: 'danger',
    });
    expect(setIsCreatingEntity.mock.calls).toEqual([[true], [false]]);
    expect(setMapLoadState).not.toHaveBeenCalled();
    expect(setSelectedNodeId).not.toHaveBeenCalled();
    expect(openCreatedScene).not.toHaveBeenCalled();
  });
});
