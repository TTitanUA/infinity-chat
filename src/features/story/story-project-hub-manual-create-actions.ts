import type { IpcRequest, IpcResponse } from '@shared/ipc';
import {
  createDefaultStoryEntityLabel,
  createDefaultStorySceneTitle,
  getStoryLayerProfileKindId,
  type StoryCodexEntity,
  type StoryHubLayerId,
  type StoryHubSession,
} from './story-project-hub-map-model';
import {
  prependStoryHubMapEntity,
  prependStoryHubMapSession,
  type StoryMapLoadState,
} from './story-project-hub-map-state';

type StoryHubManualCreateActionStatus = {
  readonly message: string;
  readonly tone: 'danger' | 'success' | 'warning';
};
type StoryHubManualCreateBusySetter = (isCreating: boolean) => void;
type StoryHubManualCreateActionStatusSetter = (
  status: StoryHubManualCreateActionStatus | null,
) => void;
type StoryHubManualCreateMapStateSetter = (
  updater: (current: StoryMapLoadState) => StoryMapLoadState,
) => void;
type StoryHubManualCreateSelectedNodeSetter = (nodeId: string) => void;

export async function runStoryHubManualCreateFlow({
  createEntity,
  createScene,
  entities,
  isCreatingEntity,
  layerId,
  openCreatedScene,
  projectId,
  sessions,
  setActionStatus,
  setIsCreatingEntity,
  setMapLoadState,
  setSelectedNodeId,
}: {
  readonly createEntity: (
    input: IpcRequest<'storyCodex:createEntity'>,
  ) => Promise<IpcResponse<'storyCodex:createEntity'>>;
  readonly createScene: (
    input: IpcRequest<'storyScenes:create'>,
  ) => Promise<IpcResponse<'storyScenes:create'>>;
  readonly entities: readonly StoryCodexEntity[];
  readonly isCreatingEntity: boolean;
  readonly layerId: StoryHubLayerId;
  readonly openCreatedScene: (sceneId: string) => void;
  readonly projectId: string;
  readonly sessions: readonly StoryHubSession[];
  readonly setActionStatus: StoryHubManualCreateActionStatusSetter;
  readonly setIsCreatingEntity: StoryHubManualCreateBusySetter;
  readonly setMapLoadState: StoryHubManualCreateMapStateSetter;
  readonly setSelectedNodeId: StoryHubManualCreateSelectedNodeSetter;
}): Promise<void> {
  if (layerId === 'scenes') {
    await createStoryHubScene({
      createScene,
      isCreatingEntity,
      openCreatedScene,
      projectId,
      sessions,
      setActionStatus,
      setIsCreatingEntity,
      setMapLoadState,
    });
    return;
  }

  await createStoryHubLayerEntity({
    createEntity,
    entities,
    isCreatingEntity,
    layerId,
    projectId,
    setActionStatus,
    setIsCreatingEntity,
    setMapLoadState,
    setSelectedNodeId,
  });
}

async function createStoryHubScene({
  createScene,
  isCreatingEntity,
  openCreatedScene,
  projectId,
  sessions,
  setActionStatus,
  setIsCreatingEntity,
  setMapLoadState,
}: {
  readonly createScene: (
    input: IpcRequest<'storyScenes:create'>,
  ) => Promise<IpcResponse<'storyScenes:create'>>;
  readonly isCreatingEntity: boolean;
  readonly openCreatedScene: (sceneId: string) => void;
  readonly projectId: string;
  readonly sessions: readonly StoryHubSession[];
  readonly setActionStatus: StoryHubManualCreateActionStatusSetter;
  readonly setIsCreatingEntity: StoryHubManualCreateBusySetter;
  readonly setMapLoadState: StoryHubManualCreateMapStateSetter;
}): Promise<void> {
  if (isCreatingEntity) {
    return;
  }

  setIsCreatingEntity(true);
  setActionStatus(null);

  try {
    const created = await createScene({
      projectId,
      title: createDefaultStorySceneTitle(sessions),
    });

    setMapLoadState((current) => prependStoryHubMapSession(current, created));
    setActionStatus({
      message: `${created.title} создана.`,
      tone: 'success',
    });
    openCreatedScene(created.id);
  } catch {
    setActionStatus({
      message: 'Не удалось создать сцену.',
      tone: 'danger',
    });
  } finally {
    setIsCreatingEntity(false);
  }
}

async function createStoryHubLayerEntity({
  createEntity,
  entities,
  isCreatingEntity,
  layerId,
  projectId,
  setActionStatus,
  setIsCreatingEntity,
  setMapLoadState,
  setSelectedNodeId,
}: {
  readonly createEntity: (
    input: IpcRequest<'storyCodex:createEntity'>,
  ) => Promise<IpcResponse<'storyCodex:createEntity'>>;
  readonly entities: readonly StoryCodexEntity[];
  readonly isCreatingEntity: boolean;
  readonly layerId: StoryHubLayerId;
  readonly projectId: string;
  readonly setActionStatus: StoryHubManualCreateActionStatusSetter;
  readonly setIsCreatingEntity: StoryHubManualCreateBusySetter;
  readonly setMapLoadState: StoryHubManualCreateMapStateSetter;
  readonly setSelectedNodeId: StoryHubManualCreateSelectedNodeSetter;
}): Promise<void> {
  const kindId = getStoryLayerProfileKindId(layerId);

  if (!kindId || isCreatingEntity) {
    setActionStatus({
      message: 'Создание пока доступно для персонажей, групп, локаций и канона.',
      tone: 'warning',
    });
    return;
  }

  const label = createDefaultStoryEntityLabel(kindId, entities);

  setIsCreatingEntity(true);
  setActionStatus(null);

  try {
    const created = await createEntity({
      attributes: { name: label },
      kindId,
      label,
      projectId,
      summary: '',
      visibility: 'assistant-visible',
    });

    setMapLoadState((current) => prependStoryHubMapEntity(current, created));
    setSelectedNodeId(created.id);
    setActionStatus({
      message: `${created.label} создан.`,
      tone: 'success',
    });
  } catch {
    setActionStatus({
      message: 'Не удалось создать сущность слоя.',
      tone: 'danger',
    });
  } finally {
    setIsCreatingEntity(false);
  }
}
