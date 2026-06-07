import { describe, expect, it, vi } from 'vitest';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import { runStoryHubRelationProfilePersistenceFlow } from '@features/story/story-project-hub-relation-profile-persistence-actions';
import type {
  StoryHubRelationProfilePersistenceInput,
  StoryHubRelationProfilePersistenceResult,
} from '@features/story/story-project-hub-relation-profile-persistence';
import type { StoryHubRelationProfile } from '@features/story/story-project-hub-relation-profile-runner';
import type { StoryCodexRelation } from '@features/story/story-project-hub-map-model';
import type { StoryMapLoadState } from '@features/story/story-project-hub-map-state';

const profile = (
  overrides: Partial<StoryHubRelationProfile> = {},
): StoryHubRelationProfile => ({
  attributes: {
    dynamics: 'поддержка через споры',
    profileStatus: 'candidate',
  },
  candidateId: 'relation-maxim-alina',
  label: 'Максим и Алина',
  profileProse: 'Максим и Алина спорят, но держатся вместе.',
  relationType: 'брат и сестра',
  sourceEntityId: 'character-maxim',
  strength: 65,
  summary: 'Семейная команда с постоянными стычками.',
  targetEntityId: 'character-alina',
  ...overrides,
});

const storyRelation = (
  overrides: Partial<IpcResponse<'storyCodex:createRelation'>> = {},
): IpcResponse<'storyCodex:createRelation'> => ({
  attributes: {},
  createdAt: '2026-06-07T00:00:00.000Z',
  id: 'relation-maxim-alina',
  projectId: 'project-1',
  relationType: 'брат и сестра',
  sourceEntityId: 'character-maxim',
  status: 'active',
  strength: 65,
  targetEntityId: 'character-alina',
  updatedAt: '2026-06-07T00:00:00.000Z',
  visibility: 'assistant-visible',
  ...overrides,
});

const mapState = (relations: readonly StoryCodexRelation[] = []): StoryMapLoadState => ({
  entities: [],
  relations,
  sessions: [],
  status: 'loaded',
});

describe('story-project-hub-relation-profile-persistence-actions', () => {
  it('persists selected relation profiles, prepends created relations and applies success state', async () => {
    const selectedProfiles = [profile()];
    const createdRelation = storyRelation();
    const currentMapState = mapState([
      storyRelation({
        id: 'relation-grandma-grandpa',
        relationType: 'супруги',
        sourceEntityId: 'character-grandma',
        targetEntityId: 'character-grandpa',
      }),
    ]);
    const nextMapState = mapState([createdRelation, ...currentMapState.relations]);
    const calls: string[] = [];
    let mapUpdater: ((current: StoryMapLoadState) => StoryMapLoadState) | null = null;
    const createRelation = vi.fn<
      [IpcRequest<'storyCodex:createRelation'>],
      Promise<IpcResponse<'storyCodex:createRelation'>>
    >();
    const persistProfiles = vi.fn(
      async (
        input: StoryHubRelationProfilePersistenceInput,
      ): Promise<StoryHubRelationProfilePersistenceResult> => {
        calls.push('persist');
        expect(input).toEqual({
          createRelation,
          profiles: selectedProfiles,
          projectId: 'project-1',
        });

        return {
          createdRelations: [createdRelation],
          successMessage: 'Создано связей: 1',
        };
      },
    );
    const prependRelations = vi.fn(
      (
        current: StoryMapLoadState,
        relations: readonly StoryCodexRelation[],
      ): StoryMapLoadState => {
        expect(current).toBe(currentMapState);
        expect(relations).toEqual([createdRelation]);
        return nextMapState;
      },
    );
    const setMapLoadState = vi.fn(
      (updater: (current: StoryMapLoadState) => StoryMapLoadState) => {
        calls.push('map:set');
        mapUpdater = updater;
      },
    );
    const setPipeline = vi.fn((state: unknown) => {
      calls.push(state === null ? 'pipeline:null' : `pipeline:${JSON.stringify(state)}`);
    });
    const setActionStatus = vi.fn((status: unknown) => {
      calls.push(`status:${JSON.stringify(status)}`);
    });
    const setIsBusy = vi.fn((isBusy: false) => {
      calls.push(`busy:${String(isBusy)}`);
    });

    await runStoryHubRelationProfilePersistenceFlow({
      createRelation,
      persistProfiles,
      prependRelations,
      profiles: selectedProfiles,
      projectId: 'project-1',
      setActionStatus,
      setIsBusy,
      setMapLoadState,
      setPipeline,
    });

    expect(calls).toEqual([
      'persist',
      'map:set',
      'pipeline:null',
      'status:{"message":"Создано связей: 1","tone":"success"}',
      'busy:false',
    ]);
    expect(mapUpdater?.(currentMapState)).toBe(nextMapState);
    expect(prependRelations).toHaveBeenCalledTimes(1);
  });

  it('applies relation failure state without updating map when persistence throws', async () => {
    const calls: string[] = [];
    const persistProfiles = vi.fn(async () => {
      calls.push('persist');
      throw new Error('relation database unavailable');
    });
    const setPipeline = vi.fn((state: unknown) => {
      calls.push(`pipeline:${JSON.stringify(state)}`);
    });
    const setIsBusy = vi.fn((isBusy: false) => {
      calls.push(`busy:${String(isBusy)}`);
    });
    const setMapLoadState = vi.fn();
    const setActionStatus = vi.fn();

    await runStoryHubRelationProfilePersistenceFlow({
      createRelation: vi.fn(),
      persistProfiles,
      profiles: [profile()],
      projectId: 'project-1',
      setActionStatus,
      setIsBusy,
      setMapLoadState,
      setPipeline,
    });

    expect(calls).toEqual([
      'persist',
      'pipeline:{"message":"Не удалось записать выбранные связи в кодекс.","stage":"error"}',
      'busy:false',
    ]);
    expect(setMapLoadState).not.toHaveBeenCalled();
    expect(setActionStatus).not.toHaveBeenCalled();
  });
});
