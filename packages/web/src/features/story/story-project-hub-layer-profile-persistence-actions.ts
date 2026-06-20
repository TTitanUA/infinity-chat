import type { StoryHubLayerExtractionConfig } from './story-project-hub-layer-extraction-config';
import {
  type StoryHubLayerProfileEntityCreator,
  type StoryHubLayerProfilePersistenceInput,
  type StoryHubLayerProfilePersistenceResult,
  persistStoryHubLayerProfiles,
} from './story-project-hub-layer-profile-persistence';
import type { StoryHubLayerProfile } from './story-project-hub-layer-profile-runner';
import { prependStoryHubMapEntities, type StoryMapLoadState } from './story-project-hub-map-state';
import {
  applyStoryHubExtractionProfilePersistenceFailure,
  applyStoryHubExtractionProfilePersistenceResult,
} from './story-project-hub-extraction-actions';
import type {
  StoryHubReviewPipelineState,
  StoryHubSelectionGate,
} from './story-project-hub-selection-model';

type StoryHubLayerProfilePersistencePipelineErrorState = Extract<
  StoryHubSelectionGate<StoryHubLayerProfile>,
  { readonly status: 'empty' }
>['state'];
type StoryHubLayerProfilePersistencePipelineSetter = (
  state:
    | null
    | StoryHubLayerProfilePersistencePipelineErrorState
    | StoryHubReviewPipelineState<StoryHubLayerProfile>,
) => void;
type StoryHubLayerProfilePersistenceActionStatus = {
  readonly message: string;
  readonly tone: 'danger' | 'success' | 'warning';
};
type StoryHubLayerProfilePersistenceMapSetter = (
  updater: (current: StoryMapLoadState) => StoryMapLoadState,
) => void;
type StoryHubLayerProfileMapPrepend = (
  current: StoryMapLoadState,
  entities: StoryHubLayerProfilePersistenceResult['createdEntities'],
) => StoryMapLoadState;

export type StoryHubLayerCharacterAgentEnabler = (input: {
  readonly entityId: string;
  readonly displayName: string;
}) => Promise<void>;

export type StoryHubLayerProfilePersistenceFlowInput = {
  readonly config: StoryHubLayerExtractionConfig;
  readonly createEntity: StoryHubLayerProfileEntityCreator;
  // Извлечённым персонажам сразу заводим персонажного агента (enabled), чтобы их можно было выбрать
  // как AI-актёров без ручного похода в редактор. Только для kind=character; ошибки не валят персист.
  readonly enableCharacterAgent?: StoryHubLayerCharacterAgentEnabler;
  readonly persistProfiles?: (
    input: StoryHubLayerProfilePersistenceInput,
  ) => Promise<StoryHubLayerProfilePersistenceResult>;
  readonly prependEntities?: StoryHubLayerProfileMapPrepend;
  readonly profiles: readonly StoryHubLayerProfile[];
  readonly projectId: string;
  readonly setActionStatus: (status: StoryHubLayerProfilePersistenceActionStatus) => void;
  readonly setIsBusy: (isBusy: false) => void;
  readonly setMapLoadState: StoryHubLayerProfilePersistenceMapSetter;
  readonly setPipeline: StoryHubLayerProfilePersistencePipelineSetter;
};

export async function runStoryHubLayerProfilePersistenceFlow({
  config,
  createEntity,
  enableCharacterAgent,
  persistProfiles = persistStoryHubLayerProfiles,
  prependEntities = prependStoryHubMapEntities,
  profiles,
  projectId,
  setActionStatus,
  setIsBusy,
  setMapLoadState,
  setPipeline,
}: StoryHubLayerProfilePersistenceFlowInput): Promise<void> {
  try {
    const result = await persistProfiles({
      config,
      createEntity,
      profiles,
      projectId,
    });

    if (config.profileKindId === 'character' && enableCharacterAgent !== undefined) {
      await enableCharacterAgentsForCreatedEntities(result.createdEntities, enableCharacterAgent);
    }

    setMapLoadState((current) => prependEntities(current, result.createdEntities));
    applyStoryHubExtractionProfilePersistenceResult(
      result.successMessage,
      setPipeline,
      setActionStatus,
    );
  } catch {
    applyStoryHubExtractionProfilePersistenceFailure(config.persistFailureMessage, setPipeline);
  } finally {
    setIsBusy(false);
  }
}

// Best-effort: персонаж уже создан в кодексе, поэтому сбой включения агента не должен ронять
// успешный персист. Включаем параллельно, displayName = метка-имя сущности.
async function enableCharacterAgentsForCreatedEntities(
  createdEntities: StoryHubLayerProfilePersistenceResult['createdEntities'],
  enableCharacterAgent: StoryHubLayerCharacterAgentEnabler,
): Promise<void> {
  await Promise.all(
    createdEntities.map(async (entity) => {
      try {
        await enableCharacterAgent({ entityId: entity.id, displayName: entity.label });
      } catch {
        // Молча игнорируем — агента всегда можно включить вручную в редакторе персонажа.
      }
    }),
  );
}
