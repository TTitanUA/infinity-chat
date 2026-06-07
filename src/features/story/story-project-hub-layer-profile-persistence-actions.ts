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

export type StoryHubLayerProfilePersistenceFlowInput = {
  readonly config: StoryHubLayerExtractionConfig;
  readonly createEntity: StoryHubLayerProfileEntityCreator;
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
