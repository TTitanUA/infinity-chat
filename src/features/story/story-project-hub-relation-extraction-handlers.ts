import {
  startStoryHubExtractionCandidateExpansion,
  startStoryHubExtractionProfilePersistence,
} from './story-project-hub-extraction-actions';
import type { StoryCodexEntity, StoryCodexRelation } from './story-project-hub-map-model';
import type { StoryMapLoadState } from './story-project-hub-map-state';
import {
  runStoryHubRelationCandidateExtractionFlow,
  type StoryHubRelationCandidateExtractionFlowInput,
} from './story-project-hub-relation-candidate-extraction-actions';
import type { StoryHubRelationCandidateSession } from './story-project-hub-relation-candidate-runner';
import {
  runStoryHubRelationProfileExpansionFlow,
  type StoryHubRelationProfileExpansionFlowInput,
} from './story-project-hub-relation-profile-expansion-actions';
import {
  runStoryHubRelationProfilePersistenceFlow,
  type StoryHubRelationProfilePersistenceFlowInput,
} from './story-project-hub-relation-profile-persistence-actions';
import type {
  StoryHubRelationProfile,
  StoryHubRelationProfileSession,
} from './story-project-hub-relation-profile-runner';
import type { RelationToolId } from './story-project-hub-relation-tools';
import type {
  StoryHubExpandingPipelineState,
  StoryHubReviewPipelineState,
  StoryHubSelectingPipelineState,
  StoryHubSelectionGate,
} from './story-project-hub-selection-model';
import type { RelationExtractionCandidate } from './story-relation-ai-tools';

type StoryHubRelationExtractionErrorState<TItem> = Extract<
  StoryHubSelectionGate<TItem>,
  { readonly status: 'empty' }
>['state'];
type StoryHubRelationExtractionFindingState = {
  readonly message: string;
  readonly stage: 'finding';
};
type StoryHubRelationExtractionPipelineState =
  | StoryHubExpandingPipelineState<RelationExtractionCandidate>
  | StoryHubRelationExtractionErrorState<RelationExtractionCandidate>
  | StoryHubRelationExtractionErrorState<StoryHubRelationProfile>
  | StoryHubRelationExtractionFindingState
  | StoryHubReviewPipelineState<StoryHubRelationProfile>
  | StoryHubSelectingPipelineState<RelationExtractionCandidate>;
type StoryHubRelationExtractionSelectingState = Extract<
  StoryHubRelationExtractionPipelineState,
  { readonly stage: 'selecting' }
>;
type StoryHubRelationExtractionReviewState = Extract<
  StoryHubRelationExtractionPipelineState,
  { readonly stage: 'review' }
>;
type StoryHubRelationExtractionPipelineSetter = (
  state: StoryHubRelationExtractionPipelineState | null,
) => void;
type StoryHubRelationExtractionBusySetter = (isBusy: boolean) => void;
type StoryHubRelationExtractionActionStatus = {
  readonly message: string;
  readonly tone: 'danger' | 'success' | 'warning';
};
type StoryHubRelationExtractionActionStatusSetter = (
  status: StoryHubRelationExtractionActionStatus | null,
) => void;
type StoryHubRelationExtractionMapSetter = (
  updater: (current: StoryMapLoadState) => StoryMapLoadState,
) => void;
type StoryHubRelationCandidateExpansionStarter = (
  state: StoryHubRelationExtractionSelectingState,
  emptyMessage: string,
  setPipeline: StoryHubRelationExtractionPipelineSetter,
  setIsBusy: StoryHubRelationExtractionBusySetter,
) => readonly RelationExtractionCandidate[] | null;
type StoryHubRelationProfilePersistenceStarter = (
  state: StoryHubRelationExtractionReviewState,
  emptyMessage: string,
  setPipeline: StoryHubRelationExtractionPipelineSetter,
  setIsBusy: StoryHubRelationExtractionBusySetter,
) => readonly StoryHubRelationProfile[] | null;
type StoryHubRelationCandidateFlowRunner<TSession extends StoryHubRelationCandidateSession> = (
  input: StoryHubRelationCandidateExtractionFlowInput<TSession>,
) => Promise<void>;
type StoryHubRelationProfileExpansionFlowRunner<TSession extends StoryHubRelationProfileSession> = (
  input: StoryHubRelationProfileExpansionFlowInput<TSession>,
) => Promise<void>;
type StoryHubRelationProfilePersistenceFlowRunner = (
  input: StoryHubRelationProfilePersistenceFlowInput,
) => Promise<void>;

export type StoryHubRelationExtractionHandlers = {
  readonly continueExtraction: () => Promise<void>;
  readonly createFromDraft: (toolId: RelationToolId) => Promise<void>;
  readonly createSelectedProfiles: () => Promise<void>;
};

export type StoryHubRelationExtractionHandlersInput<
  TSession extends StoryHubRelationCandidateSession & StoryHubRelationProfileSession,
> = {
  readonly authorPerspective?: StoryHubRelationProfilePersistenceFlowInput['authorPerspective'];
  readonly createCreativeRuntimeSettings: StoryHubRelationProfileExpansionFlowInput<TSession>['createCreativeRuntimeSettings'];
  readonly createLowPrecisionRuntimeSettings: StoryHubRelationCandidateExtractionFlowInput<TSession>['createLowPrecisionRuntimeSettings'];
  readonly createRelation: StoryHubRelationProfilePersistenceFlowInput['createRelation'];
  readonly draftMarkdown: string;
  readonly ensureAssistantSession: StoryHubRelationCandidateExtractionFlowInput<TSession>['ensureAssistantSession'];
  readonly entities: readonly StoryCodexEntity[];
  readonly getAssistantSettings: StoryHubRelationCandidateExtractionFlowInput<TSession>['getAssistantSettings'];
  readonly isBusy: boolean;
  readonly listSessions: StoryHubRelationCandidateExtractionFlowInput<TSession>['listSessions'];
  readonly pipeline: StoryHubRelationExtractionPipelineState | null;
  readonly project: StoryHubRelationCandidateExtractionFlowInput<TSession>['project'];
  readonly projectId: string;
  readonly relations: readonly StoryCodexRelation[];
  readonly runCandidateExtractionFlow?: StoryHubRelationCandidateFlowRunner<TSession>;
  readonly runProfileExpansionFlow?: StoryHubRelationProfileExpansionFlowRunner<TSession>;
  readonly runProfilePersistenceFlow?: StoryHubRelationProfilePersistenceFlowRunner;
  readonly sendToolMessage: StoryHubRelationCandidateExtractionFlowInput<TSession>['sendToolMessage'];
  readonly setActionStatus: StoryHubRelationExtractionActionStatusSetter;
  readonly setIsBusy: StoryHubRelationExtractionBusySetter;
  readonly setMapLoadState: StoryHubRelationExtractionMapSetter;
  readonly setPipeline: StoryHubRelationExtractionPipelineSetter;
  readonly startCandidateExpansion?: StoryHubRelationCandidateExpansionStarter;
  readonly startProfilePersistence?: StoryHubRelationProfilePersistenceStarter;
  readonly updateSessionPrompt: StoryHubRelationCandidateExtractionFlowInput<TSession>['updateSessionPrompt'];
};

export function createStoryHubRelationExtractionHandlers<
  TSession extends StoryHubRelationCandidateSession & StoryHubRelationProfileSession,
>({
  createCreativeRuntimeSettings,
  createLowPrecisionRuntimeSettings,
  createRelation,
  draftMarkdown,
  ensureAssistantSession,
  entities,
  getAssistantSettings,
  isBusy,
  listSessions,
  pipeline,
  project,
  projectId,
  relations,
  runCandidateExtractionFlow = runStoryHubRelationCandidateExtractionFlow<TSession>,
  runProfileExpansionFlow = runStoryHubRelationProfileExpansionFlow<TSession>,
  runProfilePersistenceFlow = runStoryHubRelationProfilePersistenceFlow,
  sendToolMessage,
  setActionStatus,
  setIsBusy,
  setMapLoadState,
  setPipeline,
  startCandidateExpansion = startStoryHubExtractionCandidateExpansion,
  startProfilePersistence = startStoryHubExtractionProfilePersistence,
  updateSessionPrompt,
  authorPerspective,
}: StoryHubRelationExtractionHandlersInput<TSession>): StoryHubRelationExtractionHandlers {
  return {
    continueExtraction: async (): Promise<void> => {
      if (pipeline?.stage !== 'selecting') {
        return;
      }

      const selectedCandidates = startCandidateExpansion(
        pipeline,
        'Выберите хотя бы одну связь.',
        setPipeline,
        setIsBusy,
      );

      if (selectedCandidates === null) {
        return;
      }

      await runProfileExpansionFlow({
        createCreativeRuntimeSettings,
        createLowPrecisionRuntimeSettings,
        draftMarkdown,
        ensureAssistantSession,
        entities,
        getAssistantSettings,
        listSessions,
        pipelineState: pipeline,
        project,
        projectId,
        selectedCandidates,
        sendToolMessage,
        setIsBusy,
        setPipeline,
        updateSessionPrompt,
      });
    },
    createFromDraft: async (toolId): Promise<void> => {
      await runCandidateExtractionFlow({
        createLowPrecisionRuntimeSettings,
        draftMarkdown,
        ensureAssistantSession,
        entities,
        getAssistantSettings,
        isBusy,
        listSessions,
        project,
        projectId,
        relations,
        sendToolMessage,
        setActionStatus,
        setIsBusy,
        setPipeline,
        toolId,
        updateSessionPrompt,
      });
    },
    createSelectedProfiles: async (): Promise<void> => {
      if (pipeline?.stage !== 'review') {
        return;
      }

      const selectedProfiles = startProfilePersistence(
        pipeline,
        'Выберите хотя бы одну связь.',
        setPipeline,
        setIsBusy,
      );

      if (selectedProfiles === null) {
        return;
      }

      await runProfilePersistenceFlow({
        ...(authorPerspective === undefined ? {} : { authorPerspective }),
        createRelation,
        profiles: selectedProfiles,
        projectId,
        setActionStatus,
        setIsBusy,
        setMapLoadState,
        setPipeline,
      });
    },
  };
}
