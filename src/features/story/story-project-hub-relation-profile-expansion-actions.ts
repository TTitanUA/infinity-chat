import {
  applyStoryHubExtractionExpansionFailure,
  applyStoryHubExtractionExpansionResult,
  createStoryHubExtractionProgressHandler,
} from './story-project-hub-extraction-actions';
import type { StoryCodexEntity } from './story-project-hub-map-model';
import {
  runStoryHubRelationProfileExpansion,
  type StoryHubRelationProfile,
  type StoryHubRelationProfileExpansionInput,
  type StoryHubRelationProfileExpansionResult,
  type StoryHubRelationProfileSession,
} from './story-project-hub-relation-profile-runner';
import { STORY_RELATIONS_CHAT_KEY } from './story-project-hub-relation-tools';
import type {
  StoryHubExpandingPipelineState,
  StoryHubReviewPipelineState,
  StoryHubSelectionGate,
} from './story-project-hub-selection-model';
import type { RelationExtractionCandidate } from './story-relation-ai-tools';

type StoryHubRelationProfileExpansionErrorState = Extract<
  StoryHubSelectionGate<StoryHubRelationProfile>,
  { readonly status: 'empty' }
>['state'];
type StoryHubRelationProfileExpansionPipelineState = {
  readonly candidates: readonly RelationExtractionCandidate[];
  readonly selectedIds: readonly string[];
};
type StoryHubRelationProfileExpansionPipelineSetter = (
  state:
    | StoryHubRelationProfileExpansionErrorState
    | StoryHubExpandingPipelineState<RelationExtractionCandidate>
    | StoryHubReviewPipelineState<StoryHubRelationProfile>,
) => void;
type StoryHubRelationProfileExpansionBusyResetter = (isBusy: false) => void;
type StoryHubRelationProfileExpansionRunner<TSession extends StoryHubRelationProfileSession> = (
  input: StoryHubRelationProfileExpansionInput<TSession>,
) => Promise<StoryHubRelationProfileExpansionResult>;

export type StoryHubRelationProfileExpansionFlowInput<
  TSession extends StoryHubRelationProfileSession,
> = Pick<
  StoryHubRelationProfileExpansionInput<TSession>,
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
  readonly entities: readonly StoryCodexEntity[];
  readonly getAssistantSettings: (input: {
    readonly chatKey: string;
    readonly projectId: string;
  }) => Promise<StoryHubRelationProfileExpansionInput<TSession>['assistantSettings']>;
  readonly listSessions: (input: { readonly projectId: string }) => Promise<readonly TSession[]>;
  readonly pipelineState: StoryHubRelationProfileExpansionPipelineState;
  readonly runProfileExpansion?: StoryHubRelationProfileExpansionRunner<TSession>;
  readonly setIsBusy: StoryHubRelationProfileExpansionBusyResetter;
  readonly setPipeline: StoryHubRelationProfileExpansionPipelineSetter;
};

export async function runStoryHubRelationProfileExpansionFlow<
  TSession extends StoryHubRelationProfileSession,
>({
  createCreativeRuntimeSettings,
  createLowPrecisionRuntimeSettings,
  draftMarkdown,
  ensureAssistantSession,
  entities,
  getAssistantSettings,
  listSessions,
  pipelineState,
  project,
  projectId,
  runProfileExpansion = runStoryHubRelationProfileExpansion,
  selectedCandidates,
  sendToolMessage,
  setIsBusy,
  setPipeline,
  updateSessionPrompt,
}: StoryHubRelationProfileExpansionFlowInput<TSession>): Promise<void> {
  try {
    const [assistantSessions, assistantSettings] = await Promise.all([
      listSessions({ projectId }),
      getAssistantSettings({ chatKey: STORY_RELATIONS_CHAT_KEY, projectId }),
    ]);

    const result = await runProfileExpansion({
      assistantSettings,
      createCreativeRuntimeSettings,
      createLowPrecisionRuntimeSettings,
      draftMarkdown,
      ensureAssistantSession,
      entities,
      onProgress: createStoryHubExtractionProgressHandler(pipelineState, setPipeline),
      project,
      projectId,
      selectedCandidates,
      sendToolMessage,
      sessions: assistantSessions,
      updateSessionPrompt,
    });

    applyStoryHubExtractionExpansionResult(result, setPipeline, setIsBusy);
  } catch {
    applyStoryHubExtractionExpansionFailure(
      'Не удалось подготовить профили связей.',
      setPipeline,
      setIsBusy,
    );
  }
}
