import {
  applyStoryHubExtractionExpansionFailure,
  applyStoryHubExtractionExpansionResult,
  createStoryHubExtractionProgressHandler,
} from './story-project-hub-extraction-actions';
import type { StoryHubLayerExtractionConfig } from './story-project-hub-layer-extraction-config';
import {
  runStoryHubLayerProfileExpansion,
  type StoryHubLayerProfile,
  type StoryHubLayerProfileExpansionInput,
  type StoryHubLayerProfileExpansionResult,
  type StoryHubLayerProfileSession,
} from './story-project-hub-layer-profile-runner';
import type { StoryLayerExtractionCandidate } from './story-project-hub-layer-prompts';
import type {
  StoryHubExpandingPipelineState,
  StoryHubReviewPipelineState,
  StoryHubSelectionGate,
} from './story-project-hub-selection-model';

type StoryHubLayerProfileExpansionErrorState = Extract<
  StoryHubSelectionGate<StoryHubLayerProfile>,
  { readonly status: 'empty' }
>['state'];
type StoryHubLayerProfileExpansionPipelineState = {
  readonly candidates: readonly StoryLayerExtractionCandidate[];
  readonly selectedIds: readonly string[];
};
type StoryHubLayerProfileExpansionPipelineSetter = (
  state:
    | StoryHubLayerProfileExpansionErrorState
    | StoryHubExpandingPipelineState<StoryLayerExtractionCandidate>
    | StoryHubReviewPipelineState<StoryHubLayerProfile>,
) => void;
type StoryHubLayerProfileExpansionBusyResetter = (isBusy: false) => void;
type StoryHubLayerProfileExpansionRunner<TSession extends StoryHubLayerProfileSession> = (
  input: StoryHubLayerProfileExpansionInput<TSession>,
) => Promise<StoryHubLayerProfileExpansionResult>;

export type StoryHubLayerProfileExpansionFlowInput<TSession extends StoryHubLayerProfileSession> =
  Pick<
    StoryHubLayerProfileExpansionInput<TSession>,
    | 'createCreativeRuntimeSettings'
    | 'createLowPrecisionRuntimeSettings'
    | 'draftMarkdown'
    | 'ensureAssistantSession'
    | 'project'
    | 'projectId'
    | 'selectedCandidates'
    | 'sendToolMessage'
    | 'updateSessionPrompt'
  > & {
    readonly config: StoryHubLayerExtractionConfig;
    readonly getAssistantSettings: (input: {
      readonly chatKey: string;
      readonly projectId: string;
    }) => Promise<StoryHubLayerProfileExpansionInput<TSession>['assistantSettings']>;
    readonly listProfileFields: (input: {
      readonly kindId: StoryHubLayerExtractionConfig['profileKindId'];
      readonly projectId: string;
    }) => Promise<StoryHubLayerProfileExpansionInput<TSession>['profileFields']>;
    readonly listSessions: (input: { readonly projectId: string }) => Promise<readonly TSession[]>;
    readonly pipelineState: StoryHubLayerProfileExpansionPipelineState;
    readonly runProfileExpansion?: StoryHubLayerProfileExpansionRunner<TSession>;
    readonly setIsBusy: StoryHubLayerProfileExpansionBusyResetter;
    readonly setPipeline: StoryHubLayerProfileExpansionPipelineSetter;
  };

export async function runStoryHubLayerProfileExpansionFlow<
  TSession extends StoryHubLayerProfileSession,
>({
  config,
  createCreativeRuntimeSettings,
  createLowPrecisionRuntimeSettings,
  draftMarkdown,
  ensureAssistantSession,
  getAssistantSettings,
  listProfileFields,
  listSessions,
  pipelineState,
  project,
  projectId,
  runProfileExpansion = runStoryHubLayerProfileExpansion,
  selectedCandidates,
  sendToolMessage,
  setIsBusy,
  setPipeline,
  updateSessionPrompt,
}: StoryHubLayerProfileExpansionFlowInput<TSession>): Promise<void> {
  try {
    const [assistantSessions, assistantSettings, profileFields] = await Promise.all([
      listSessions({ projectId }),
      getAssistantSettings({ chatKey: config.chatKey, projectId }),
      listProfileFields({ kindId: config.profileKindId, projectId }),
    ]);

    const result = await runProfileExpansion({
      assistantSettings,
      config,
      createCreativeRuntimeSettings,
      createLowPrecisionRuntimeSettings,
      draftMarkdown,
      ensureAssistantSession,
      onProgress: createStoryHubExtractionProgressHandler(pipelineState, setPipeline),
      profileFields,
      project,
      projectId,
      selectedCandidates,
      sendToolMessage,
      sessions: assistantSessions,
      updateSessionPrompt,
    });

    applyStoryHubExtractionExpansionResult(result, setPipeline, setIsBusy);
  } catch {
    applyStoryHubExtractionExpansionFailure(config.profileFailureMessage, setPipeline, setIsBusy);
  }
}
