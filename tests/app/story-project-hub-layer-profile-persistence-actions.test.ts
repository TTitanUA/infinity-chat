import { describe, expect, it, vi } from 'vitest';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import { getStoryHubLayerExtractionConfig } from '@features/story/story-project-hub-layer-extraction-config';
import { runStoryHubLayerProfilePersistenceFlow } from '@features/story/story-project-hub-layer-profile-persistence-actions';
import type {
  StoryHubLayerProfilePersistenceInput,
  StoryHubLayerProfilePersistenceResult,
} from '@features/story/story-project-hub-layer-profile-persistence';
import type { StoryHubLayerProfile } from '@features/story/story-project-hub-layer-profile-runner';
import type { StoryCodexEntity } from '@features/story/story-project-hub-map-model';
import type { StoryMapLoadState } from '@features/story/story-project-hub-map-state';

const profile = (overrides: Partial<StoryHubLayerProfile> = {}): StoryHubLayerProfile => ({
  attributes: { name: 'Алиса', profileStatus: 'candidate' },
  candidateId: 'candidate-alice',
  label: 'Алиса',
  profileProse: 'Алиса держит конфликт сцены.',
  summary: 'Главная героиня сцены.',
  ...overrides,
});

const storyEntity = (
  overrides: Partial<IpcResponse<'storyCodex:createEntity'>> = {},
): IpcResponse<'storyCodex:createEntity'> => ({
  attributes: {},
  createdAt: '2026-06-07T00:00:00.000Z',
  id: 'entity-alice',
  kindId: 'character',
  label: 'Алиса',
  projectId: 'project-1',
  refSlug: 'CH_ALICE_1',
  status: 'active',
  summary: 'Главная героиня сцены.',
  updatedAt: '2026-06-07T00:00:00.000Z',
  visibility: 'assistant-visible',
  ...overrides,
});

const mapState = (entities: readonly StoryCodexEntity[] = []): StoryMapLoadState => ({
  entities,
  relations: [],
  sessions: [],
  status: 'loaded',
});

describe('story-project-hub-layer-profile-persistence-actions', () => {
  it('persists selected profiles, prepends created entities and applies success state', async () => {
    const config = getStoryHubLayerExtractionConfig('characters');
    const selectedProfiles = [profile()];
    const createdEntity = storyEntity();
    const currentMapState = mapState([
      storyEntity({
        id: 'entity-existing',
        label: 'Марко',
        refSlug: 'CH_MARKO_1',
        summary: 'Существующий герой.',
      }),
    ]);
    const nextMapState = mapState([createdEntity, ...currentMapState.entities]);
    const calls: string[] = [];
    let mapUpdater: ((current: StoryMapLoadState) => StoryMapLoadState) | null = null;
    const createEntity = vi.fn<
      [IpcRequest<'storyCodex:createEntity'>],
      Promise<IpcResponse<'storyCodex:createEntity'>>
    >();
    const persistProfiles = vi.fn(
      async (
        input: StoryHubLayerProfilePersistenceInput,
      ): Promise<StoryHubLayerProfilePersistenceResult> => {
        calls.push('persist');
        expect(input).toEqual({
          config,
          createEntity,
          profiles: selectedProfiles,
          projectId: 'project-1',
        });

        return {
          createdEntities: [createdEntity],
          successMessage: 'Создано персонажей: 1',
        };
      },
    );
    const prependEntities = vi.fn(
      (current: StoryMapLoadState, entities: readonly StoryCodexEntity[]): StoryMapLoadState => {
        expect(current).toBe(currentMapState);
        expect(entities).toEqual([createdEntity]);
        return nextMapState;
      },
    );
    const setMapLoadState = vi.fn((updater: (current: StoryMapLoadState) => StoryMapLoadState) => {
      calls.push('map:set');
      mapUpdater = updater;
    });
    const setPipeline = vi.fn((state: unknown) => {
      calls.push(state === null ? 'pipeline:null' : `pipeline:${JSON.stringify(state)}`);
    });
    const setActionStatus = vi.fn((status: unknown) => {
      calls.push(`status:${JSON.stringify(status)}`);
    });
    const setIsBusy = vi.fn((isBusy: false) => {
      calls.push(`busy:${String(isBusy)}`);
    });

    await runStoryHubLayerProfilePersistenceFlow({
      config,
      createEntity,
      persistProfiles,
      prependEntities,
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
      'status:{"message":"Создано персонажей: 1","tone":"success"}',
      'busy:false',
    ]);
    expect(mapUpdater?.(currentMapState)).toBe(nextMapState);
    expect(prependEntities).toHaveBeenCalledTimes(1);
  });

  it('applies failure state without updating map when persistence throws', async () => {
    const config = getStoryHubLayerExtractionConfig('locations');
    const calls: string[] = [];
    const persistProfiles = vi.fn(async () => {
      calls.push('persist');
      throw new Error('database unavailable');
    });
    const setPipeline = vi.fn((state: unknown) => {
      calls.push(`pipeline:${JSON.stringify(state)}`);
    });
    const setIsBusy = vi.fn((isBusy: false) => {
      calls.push(`busy:${String(isBusy)}`);
    });
    const setMapLoadState = vi.fn();
    const setActionStatus = vi.fn();

    await runStoryHubLayerProfilePersistenceFlow({
      config,
      createEntity: vi.fn(),
      persistProfiles,
      profiles: [profile({ label: 'Старый парк', summary: 'Локация у реки.' })],
      projectId: 'project-1',
      setActionStatus,
      setIsBusy,
      setMapLoadState,
      setPipeline,
    });

    expect(calls).toEqual([
      'persist',
      'pipeline:{"message":"Не удалось записать выбранные локации в кодекс.","stage":"error"}',
      'busy:false',
    ]);
    expect(setMapLoadState).not.toHaveBeenCalled();
    expect(setActionStatus).not.toHaveBeenCalled();
  });

  it('auto-enables a character agent for each extracted character entity', async () => {
    const config = getStoryHubLayerExtractionConfig('characters');
    const createdEntities = [
      storyEntity({ id: 'entity-alice', label: 'Алиса' }),
      storyEntity({ id: 'entity-marko', label: 'Марко', refSlug: 'CH_MARKO_1' }),
    ];
    const enableCharacterAgent = vi.fn(async () => {});

    await runStoryHubLayerProfilePersistenceFlow({
      config,
      createEntity: vi.fn(),
      enableCharacterAgent,
      persistProfiles: async () => ({ createdEntities, successMessage: 'Создано персонажей: 2' }),
      prependEntities: (current) => current,
      profiles: [profile()],
      projectId: 'project-1',
      setActionStatus: vi.fn(),
      setIsBusy: vi.fn(),
      setMapLoadState: vi.fn(),
      setPipeline: vi.fn(),
    });

    expect(enableCharacterAgent).toHaveBeenCalledTimes(2);
    expect(enableCharacterAgent).toHaveBeenCalledWith({
      entityId: 'entity-alice',
      displayName: 'Алиса',
      goals: [],
      boundaries: [],
    });
    expect(enableCharacterAgent).toHaveBeenCalledWith({
      entityId: 'entity-marko',
      displayName: 'Марко',
      goals: [],
      boundaries: [],
    });
  });

  it('seeds agent goals from the extracted goals attribute and boundaries from fears', async () => {
    const config = getStoryHubLayerExtractionConfig('characters');
    const createdEntities = [
      storyEntity({
        id: 'entity-alice',
        label: 'Алиса',
        attributes: {
          name: 'Алиса',
          goals: 'вернуть близость с братом; понять тайну деревни',
          fears: 'быть отвергнутой\nнавредить семье; навредить семье',
        },
      }),
    ];
    const enableCharacterAgent = vi.fn(async () => {});

    await runStoryHubLayerProfilePersistenceFlow({
      config,
      createEntity: vi.fn(),
      enableCharacterAgent,
      persistProfiles: async () => ({ createdEntities, successMessage: 'Создано персонажей: 1' }),
      prependEntities: (current) => current,
      profiles: [profile()],
      projectId: 'project-1',
      setActionStatus: vi.fn(),
      setIsBusy: vi.fn(),
      setMapLoadState: vi.fn(),
      setPipeline: vi.fn(),
    });

    expect(enableCharacterAgent).toHaveBeenCalledWith({
      entityId: 'entity-alice',
      displayName: 'Алиса',
      goals: ['вернуть близость с братом', 'понять тайну деревни'],
      // Дубли и переводы строки схлопываются.
      boundaries: ['быть отвергнутой', 'навредить семье'],
    });
  });

  it('does not enable character agents for non-character layers', async () => {
    const config = getStoryHubLayerExtractionConfig('locations');
    const enableCharacterAgent = vi.fn(async () => {});

    await runStoryHubLayerProfilePersistenceFlow({
      config,
      createEntity: vi.fn(),
      enableCharacterAgent,
      persistProfiles: async () => ({
        createdEntities: [storyEntity({ kindId: 'location', label: 'Старый парк' })],
        successMessage: 'Создано локаций: 1',
      }),
      prependEntities: (current) => current,
      profiles: [profile({ label: 'Старый парк' })],
      projectId: 'project-1',
      setActionStatus: vi.fn(),
      setIsBusy: vi.fn(),
      setMapLoadState: vi.fn(),
      setPipeline: vi.fn(),
    });

    expect(enableCharacterAgent).not.toHaveBeenCalled();
  });
});
