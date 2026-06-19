import type {
  StoryHubReviewPipelineState,
  StoryHubSelectionGate,
} from './story-project-hub-selection-model';
import {
  applyStoryHubExtractionProfilePersistenceFailure,
  applyStoryHubExtractionProfilePersistenceResult,
} from './story-project-hub-extraction-actions';
import { prependStoryHubMapRelations, type StoryMapLoadState } from './story-project-hub-map-state';
import {
  type StoryHubRelationPerspectiveAuthor,
  type StoryHubRelationProfileCreator,
  type StoryHubRelationProfilePersistenceInput,
  type StoryHubRelationProfilePersistenceResult,
  persistStoryHubRelationProfiles,
} from './story-project-hub-relation-profile-persistence';
import type { StoryHubRelationProfile } from './story-project-hub-relation-profile-runner';

export const STORY_HUB_RELATION_PROFILE_PERSISTENCE_FAILURE_MESSAGE =
  'Не удалось записать выбранные связи в кодекс.';

type StoryHubRelationProfilePersistencePipelineErrorState = Extract<
  StoryHubSelectionGate<StoryHubRelationProfile>,
  { readonly status: 'empty' }
>['state'];
type StoryHubRelationProfilePersistencePipelineSetter = (
  state:
    | null
    | StoryHubRelationProfilePersistencePipelineErrorState
    | StoryHubReviewPipelineState<StoryHubRelationProfile>,
) => void;
type StoryHubRelationProfilePersistenceActionStatus = {
  readonly message: string;
  readonly tone: 'danger' | 'success' | 'warning';
};
type StoryHubRelationProfilePersistenceMapSetter = (
  updater: (current: StoryMapLoadState) => StoryMapLoadState,
) => void;
type StoryHubRelationProfileMapPrepend = (
  current: StoryMapLoadState,
  relations: StoryHubRelationProfilePersistenceResult['createdRelations'],
) => StoryMapLoadState;

export type StoryHubRelationProfilePersistenceFlowInput = {
  readonly authorPerspective?: StoryHubRelationPerspectiveAuthor;
  readonly createRelation: StoryHubRelationProfileCreator;
  readonly persistProfiles?: (
    input: StoryHubRelationProfilePersistenceInput,
  ) => Promise<StoryHubRelationProfilePersistenceResult>;
  readonly prependRelations?: StoryHubRelationProfileMapPrepend;
  readonly profiles: readonly StoryHubRelationProfile[];
  readonly projectId: string;
  readonly setActionStatus: (status: StoryHubRelationProfilePersistenceActionStatus) => void;
  readonly setIsBusy: (isBusy: false) => void;
  readonly setMapLoadState: StoryHubRelationProfilePersistenceMapSetter;
  readonly setPipeline: StoryHubRelationProfilePersistencePipelineSetter;
};

export async function runStoryHubRelationProfilePersistenceFlow({
  authorPerspective,
  createRelation,
  persistProfiles = persistStoryHubRelationProfiles,
  prependRelations = prependStoryHubMapRelations,
  profiles,
  projectId,
  setActionStatus,
  setIsBusy,
  setMapLoadState,
  setPipeline,
}: StoryHubRelationProfilePersistenceFlowInput): Promise<void> {
  try {
    const result = await persistProfiles({
      ...(authorPerspective === undefined ? {} : { authorPerspective }),
      createRelation,
      profiles,
      projectId,
    });

    setMapLoadState((current) => prependRelations(current, result.createdRelations));
    applyStoryHubExtractionProfilePersistenceResult(
      result.successMessage,
      setPipeline,
      setActionStatus,
    );
  } catch {
    applyStoryHubExtractionProfilePersistenceFailure(
      STORY_HUB_RELATION_PROFILE_PERSISTENCE_FAILURE_MESSAGE,
      setPipeline,
    );
  } finally {
    setIsBusy(false);
  }
}
