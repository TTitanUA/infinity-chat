import { describe, expect, it, vi } from 'vitest';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import {
  cancelStoryHubRelationDelete,
  confirmStoryHubRelationDelete,
  requestStoryHubRelationDelete,
  type StoryHubRelationDeleteStatus,
} from '@features/story/story-project-hub-relation-delete-actions';
import type { StoryMapLoadState } from '@features/story/story-project-hub-map-state';

type StoryCodexEntity = IpcResponse<'storyCodex:listEntities'>[number];
type StoryCodexRelation = IpcResponse<'storyCodex:listRelations'>[number];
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

const storyRelation = (overrides: Partial<StoryCodexRelation> = {}): StoryCodexRelation => ({
  attributes: {},
  createdAt: '2026-06-07T00:00:00.000Z',
  id: 'relation-1',
  projectId: 'project-1',
  relationType: 'друг',
  sourceEntityId: 'entity-1',
  status: 'active',
  strength: 30,
  targetEntityId: 'entity-2',
  updatedAt: '2026-06-07T00:00:00.000Z',
  visibility: 'assistant-visible',
  ...overrides,
});

const storySession = (overrides: Partial<StoryHubSession> = {}): StoryHubSession => ({
  archivedAt: null,
  createdAt: '2026-06-07T00:00:00.000Z',
  id: 'session-1',
  projectId: 'project-1',
  settings: {},
  summary: null,
  title: 'Сцена 1',
  updatedAt: '2026-06-07T00:00:00.000Z',
  ...overrides,
});

const mapState = (overrides: Partial<StoryMapLoadState> = {}): StoryMapLoadState => ({
  entities: [storyEntity()],
  relations: [storyRelation({ id: 'relation-keep' }), storyRelation({ id: 'relation-delete' })],
  sessions: [storySession()],
  status: 'loaded',
  ...overrides,
});

describe('story-project-hub-relation-delete-actions', () => {
  it('requests and cancels relation deletion while respecting deleting state', () => {
    const setRelationDeleteTargetId = vi.fn();
    const setRelationDeleteStatus = vi.fn();
    const setRelationDeleteErrorMessage = vi.fn();

    requestStoryHubRelationDelete({
      relationId: 'relation-delete',
      setRelationDeleteErrorMessage,
      setRelationDeleteStatus,
      setRelationDeleteTargetId,
    });

    expect(setRelationDeleteTargetId).toHaveBeenCalledWith('relation-delete');
    expect(setRelationDeleteStatus).toHaveBeenCalledWith('idle');
    expect(setRelationDeleteErrorMessage).toHaveBeenCalledWith('');

    cancelStoryHubRelationDelete({
      relationDeleteStatus: 'deleting',
      setRelationDeleteErrorMessage,
      setRelationDeleteStatus,
      setRelationDeleteTargetId,
    });

    expect(setRelationDeleteTargetId).toHaveBeenCalledTimes(1);

    cancelStoryHubRelationDelete({
      relationDeleteStatus: 'idle',
      setRelationDeleteErrorMessage,
      setRelationDeleteStatus,
      setRelationDeleteTargetId,
    });

    expect(setRelationDeleteTargetId).toHaveBeenLastCalledWith(null);
    expect(setRelationDeleteStatus).toHaveBeenLastCalledWith('idle');
    expect(setRelationDeleteErrorMessage).toHaveBeenLastCalledWith('');
  });

  it('archives relation and removes it from map state on successful confirm', async () => {
    const currentMapState = mapState();
    let nextMapState: StoryMapLoadState | null = null;
    const archiveRelation = vi.fn<
      [IpcRequest<'storyCodex:archiveRelation'>],
      Promise<IpcResponse<'storyCodex:archiveRelation'>>
    >(async (input) =>
      storyRelation({
        id: input.id,
        projectId: input.projectId,
        status: 'archived',
      }),
    );
    const setActionStatus = vi.fn();
    const setMapLoadState = vi.fn((updater: (current: StoryMapLoadState) => StoryMapLoadState) => {
      nextMapState = updater(currentMapState);
    });
    const setRelationDeleteErrorMessage = vi.fn();
    const setRelationDeleteStatus = vi.fn<[StoryHubRelationDeleteStatus], void>();
    const setRelationDeleteTargetId = vi.fn();

    await confirmStoryHubRelationDelete({
      archiveRelation,
      projectId: 'project-1',
      relationDeleteStatus: 'idle',
      relationDeleteTarget: { id: 'relation-delete' },
      setActionStatus,
      setMapLoadState,
      setRelationDeleteErrorMessage,
      setRelationDeleteStatus,
      setRelationDeleteTargetId,
    });

    expect(archiveRelation).toHaveBeenCalledWith({
      id: 'relation-delete',
      projectId: 'project-1',
    });
    expect(nextMapState).toEqual({
      ...currentMapState,
      relations: [currentMapState.relations[0]],
      status: 'loaded',
    });
    expect(setRelationDeleteStatus.mock.calls).toEqual([['deleting'], ['idle']]);
    expect(setRelationDeleteErrorMessage).toHaveBeenCalledWith('');
    expect(setRelationDeleteTargetId).toHaveBeenCalledWith(null);
    expect(setActionStatus).toHaveBeenCalledWith({
      message: 'Связь удалена.',
      tone: 'success',
    });
  });

  it('applies error state on failed confirm and skips invalid confirmations', async () => {
    const archiveRelation = vi.fn(async () => {
      throw new Error('Нет доступа');
    });
    const setActionStatus = vi.fn();
    const setMapLoadState = vi.fn();
    const setRelationDeleteErrorMessage = vi.fn();
    const setRelationDeleteStatus = vi.fn();
    const setRelationDeleteTargetId = vi.fn();

    await confirmStoryHubRelationDelete({
      archiveRelation,
      projectId: 'project-1',
      relationDeleteStatus: 'idle',
      relationDeleteTarget: { id: 'relation-delete' },
      setActionStatus,
      setMapLoadState,
      setRelationDeleteErrorMessage,
      setRelationDeleteStatus,
      setRelationDeleteTargetId,
    });

    expect(setRelationDeleteStatus.mock.calls).toEqual([['deleting'], ['error']]);
    expect(setRelationDeleteErrorMessage).toHaveBeenLastCalledWith('Нет доступа');
    expect(setMapLoadState).not.toHaveBeenCalled();
    expect(setRelationDeleteTargetId).not.toHaveBeenCalled();
    expect(setActionStatus).not.toHaveBeenCalled();

    await confirmStoryHubRelationDelete({
      archiveRelation,
      projectId: 'project-1',
      relationDeleteStatus: 'deleting',
      relationDeleteTarget: { id: 'relation-delete' },
      setActionStatus,
      setMapLoadState,
      setRelationDeleteErrorMessage,
      setRelationDeleteStatus,
      setRelationDeleteTargetId,
    });

    await confirmStoryHubRelationDelete({
      archiveRelation,
      projectId: 'project-1',
      relationDeleteStatus: 'idle',
      relationDeleteTarget: null,
      setActionStatus,
      setMapLoadState,
      setRelationDeleteErrorMessage,
      setRelationDeleteStatus,
      setRelationDeleteTargetId,
    });

    expect(archiveRelation).toHaveBeenCalledTimes(1);
  });
});
