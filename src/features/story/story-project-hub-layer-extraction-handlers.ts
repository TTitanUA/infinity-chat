import {
  startStoryHubExtractionCandidateDiscovery,
  startStoryHubExtractionCandidateExpansion,
  startStoryHubExtractionProfilePersistence,
} from './story-project-hub-extraction-actions';
import {
  runStoryHubLayerCandidateExtractionFlow,
  type StoryHubLayerCandidateExtractionFlowInput,
} from './story-project-hub-layer-candidate-extraction-actions';
import type {
  StoryHubLayerCandidateSession,
  StoryHubLayerCandidateExtractionInput,
} from './story-project-hub-layer-candidate-runner';
import type { StoryHubLayerExtractionConfig } from './story-project-hub-layer-extraction-config';
import {
  runStoryHubLayerProfileExpansionFlow,
  type StoryHubLayerProfileExpansionFlowInput,
} from './story-project-hub-layer-profile-expansion-actions';
import {
  runStoryHubLayerProfilePersistenceFlow,
  type StoryHubLayerProfilePersistenceFlowInput,
} from './story-project-hub-layer-profile-persistence-actions';
import type {
  StoryHubLayerProfile,
  StoryHubLayerProfileSession,
} from './story-project-hub-layer-profile-runner';
import type { StoryLayerExtractionCandidate } from './story-project-hub-layer-prompts';
import type { StoryProject } from './story-project-hub-layer-prompt-utils';
import type { StoryCodexEntity } from './story-project-hub-map-model';
import type { StoryMapLoadState } from './story-project-hub-map-state';
import type {
  StoryHubExpandingPipelineState,
  StoryHubReviewPipelineState,
  StoryHubSelectingPipelineState,
  StoryHubSelectionGate,
} from './story-project-hub-selection-model';

type StoryHubLayerExtractionErrorState<TItem> = Extract<
  StoryHubSelectionGate<TItem>,
  { readonly status: 'empty' }
>['state'];
type StoryHubLayerExtractionFindingState = {
  readonly message: string;
  readonly stage: 'finding';
};
type StoryHubLayerExtractionPipelineState =
  | StoryHubExpandingPipelineState<StoryLayerExtractionCandidate>
  | StoryHubLayerExtractionErrorState<StoryHubLayerProfile>
  | StoryHubLayerExtractionFindingState
  | StoryHubReviewPipelineState<StoryHubLayerProfile>
  | StoryHubSelectingPipelineState<StoryLayerExtractionCandidate>;
type StoryHubLayerExtractionSelectingState = Extract<
  StoryHubLayerExtractionPipelineState,
  { readonly stage: 'selecting' }
>;
type StoryHubLayerExtractionReviewState = Extract<
  StoryHubLayerExtractionPipelineState,
  { readonly stage: 'review' }
>;
type StoryHubLayerExtractionPipelineSetter = (
  state: StoryHubLayerExtractionPipelineState | null,
) => void;
type StoryHubLayerExtractionBusySetter = (isBusy: boolean) => void;
type StoryHubLayerExtractionActionStatus = {
  readonly message: string;
  readonly tone: 'danger' | 'success' | 'warning';
};
type StoryHubLayerExtractionActionStatusSetter = (
  status: StoryHubLayerExtractionActionStatus | null,
) => void;
type StoryHubLayerExtractionMapSetter = (
  updater: (current: StoryMapLoadState) => StoryMapLoadState,
) => void;
type StoryHubLayerExtractionEntitiesSource =
  | readonly StoryCodexEntity[]
  | (() => Promise<readonly StoryCodexEntity[]>);
type StoryHubLayerCandidateDiscoveryStarter = typeof startStoryHubExtractionCandidateDiscovery;
type StoryHubLayerCandidateExpansionStarter = (
  state: StoryHubLayerExtractionSelectingState,
  emptyMessage: string,
  setPipeline: StoryHubLayerExtractionPipelineSetter,
  setIsBusy: StoryHubLayerExtractionBusySetter,
) => readonly StoryLayerExtractionCandidate[] | null;
type StoryHubLayerProfilePersistenceStarter = (
  state: StoryHubLayerExtractionReviewState,
  emptyMessage: string,
  setPipeline: StoryHubLayerExtractionPipelineSetter,
  setIsBusy: StoryHubLayerExtractionBusySetter,
) => readonly StoryHubLayerProfile[] | null;
type StoryHubLayerCandidateFlowRunner<TSession extends StoryHubLayerCandidateSession> = (
  input: StoryHubLayerCandidateExtractionFlowInput<TSession>,
) => Promise<void>;
type StoryHubLayerProfileExpansionFlowRunner<TSession extends StoryHubLayerProfileSession> = (
  input: StoryHubLayerProfileExpansionFlowInput<TSession>,
) => Promise<void>;
type StoryHubLayerProfilePersistenceFlowRunner = (
  input: StoryHubLayerProfilePersistenceFlowInput,
) => Promise<void>;

export type StoryHubLayerExtractionHandlerMessages = {
  readonly actionFailure: string;
  readonly candidateSelectionEmpty: string;
  readonly draftEmpty: string;
  readonly pipelineFailure: string;
  readonly profileSelectionEmpty: string;
};

export type StoryHubLayerExtractionHandlers = {
  readonly continueExtraction: () => Promise<void>;
  readonly createFromDraft: () => Promise<void>;
  readonly createSelectedProfiles: () => Promise<void>;
};

export type StoryHubLayerExtractionHandlersInput<
  TSession extends StoryHubLayerCandidateSession & StoryHubLayerProfileSession,
> = {
  readonly config: StoryHubLayerExtractionConfig;
  readonly createCreativeRuntimeSettings: StoryHubLayerProfileExpansionFlowInput<TSession>['createCreativeRuntimeSettings'];
  readonly createEntity: StoryHubLayerProfilePersistenceFlowInput['createEntity'];
  readonly createLowPrecisionRuntimeSettings: StoryHubLayerCandidateExtractionFlowInput<TSession>['createLowPrecisionRuntimeSettings'];
  readonly draftMarkdown: string;
  readonly ensureAssistantSession: StoryHubLayerCandidateExtractionFlowInput<TSession>['ensureAssistantSession'];
  readonly entities: StoryHubLayerExtractionEntitiesSource;
  readonly getAssistantSettings: StoryHubLayerCandidateExtractionFlowInput<TSession>['getAssistantSettings'];
  readonly isBusy: boolean;
  readonly listProfileFields: StoryHubLayerProfileExpansionFlowInput<TSession>['listProfileFields'];
  readonly listSessions: StoryHubLayerCandidateExtractionFlowInput<TSession>['listSessions'];
  readonly messages: StoryHubLayerExtractionHandlerMessages;
  readonly pipeline: StoryHubLayerExtractionPipelineState | null;
  readonly project: StoryProject;
  readonly projectId: string;
  readonly runCandidateExtractionFlow?: StoryHubLayerCandidateFlowRunner<TSession>;
  readonly runProfileExpansionFlow?: StoryHubLayerProfileExpansionFlowRunner<TSession>;
  readonly runProfilePersistenceFlow?: StoryHubLayerProfilePersistenceFlowRunner;
  readonly sendToolMessage: StoryHubLayerCandidateExtractionInput<TSession>['sendToolMessage'];
  readonly setActionStatus: StoryHubLayerExtractionActionStatusSetter;
  readonly setIsBusy: StoryHubLayerExtractionBusySetter;
  readonly setMapLoadState: StoryHubLayerExtractionMapSetter;
  readonly setPipeline: StoryHubLayerExtractionPipelineSetter;
  readonly startCandidateDiscovery?: StoryHubLayerCandidateDiscoveryStarter;
  readonly startCandidateExpansion?: StoryHubLayerCandidateExpansionStarter;
  readonly startProfilePersistence?: StoryHubLayerProfilePersistenceStarter;
  readonly updateSessionPrompt: StoryHubLayerCandidateExtractionFlowInput<TSession>['updateSessionPrompt'];
};

export function createStoryHubLayerExtractionHandlers<
  TSession extends StoryHubLayerCandidateSession & StoryHubLayerProfileSession,
>({
  config,
  createCreativeRuntimeSettings,
  createEntity,
  createLowPrecisionRuntimeSettings,
  draftMarkdown,
  ensureAssistantSession,
  entities,
  getAssistantSettings,
  isBusy,
  listProfileFields,
  listSessions,
  messages,
  pipeline,
  project,
  projectId,
  runCandidateExtractionFlow = runStoryHubLayerCandidateExtractionFlow<TSession>,
  runProfileExpansionFlow = runStoryHubLayerProfileExpansionFlow<TSession>,
  runProfilePersistenceFlow = runStoryHubLayerProfilePersistenceFlow,
  sendToolMessage,
  setActionStatus,
  setIsBusy,
  setMapLoadState,
  setPipeline,
  startCandidateDiscovery = startStoryHubExtractionCandidateDiscovery,
  startCandidateExpansion = startStoryHubExtractionCandidateExpansion,
  startProfilePersistence = startStoryHubExtractionProfilePersistence,
  updateSessionPrompt,
}: StoryHubLayerExtractionHandlersInput<TSession>): StoryHubLayerExtractionHandlers {
  return {
    continueExtraction: async (): Promise<void> => {
      if (pipeline?.stage !== 'selecting') {
        return;
      }

      const selectedCandidates = startCandidateExpansion(
        pipeline,
        messages.candidateSelectionEmpty,
        setPipeline,
        setIsBusy,
      );

      if (selectedCandidates === null) {
        return;
      }

      await runProfileExpansionFlow({
        config,
        createCreativeRuntimeSettings,
        createLowPrecisionRuntimeSettings,
        draftMarkdown,
        ensureAssistantSession,
        getAssistantSettings,
        listProfileFields,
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
    createFromDraft: async (): Promise<void> => {
      if (isBusy) {
        return;
      }

      const shouldStart = startCandidateDiscovery({
        draftMarkdown,
        emptyDraftMessage: messages.draftEmpty,
        findingMessage: config.findingMessage,
        setActionStatus,
        setIsBusy,
        setPipeline,
      });

      if (!shouldStart) {
        return;
      }

      await runCandidateExtractionFlow({
        actionFailureMessage: messages.actionFailure,
        config,
        createLowPrecisionRuntimeSettings,
        draftMarkdown,
        ensureAssistantSession,
        entities,
        getAssistantSettings,
        listSessions,
        pipelineFailureMessage: messages.pipelineFailure,
        project,
        projectId,
        sendToolMessage,
        setActionStatus,
        setIsBusy,
        setPipeline,
        updateSessionPrompt,
      });
    },
    createSelectedProfiles: async (): Promise<void> => {
      if (pipeline?.stage !== 'review') {
        return;
      }

      const selectedProfiles = startProfilePersistence(
        pipeline,
        messages.profileSelectionEmpty,
        setPipeline,
        setIsBusy,
      );

      if (selectedProfiles === null) {
        return;
      }

      await runProfilePersistenceFlow({
        config,
        createEntity,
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
