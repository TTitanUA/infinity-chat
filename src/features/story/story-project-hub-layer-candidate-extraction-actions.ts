import {
  applyStoryHubExtractionCandidateFailure,
  applyStoryHubExtractionCandidateResult,
  createStoryHubExtractionFindingHandler,
} from './story-project-hub-extraction-actions';
import type { StoryCodexEntity } from './story-project-hub-map-model';
import {
  runStoryHubLayerCandidateExtraction,
  type StoryHubLayerCandidateExtractionInput,
  type StoryHubLayerCandidateExtractionResult,
  type StoryHubLayerCandidateSession,
} from './story-project-hub-layer-candidate-runner';
import type { StoryHubLayerExtractionConfig } from './story-project-hub-layer-extraction-config';
import type { StoryLayerExtractionCandidate } from './story-project-hub-layer-prompts';
import type {
  StoryHubSelectingPipelineState,
  StoryHubSelectionGate,
} from './story-project-hub-selection-model';

type StoryHubLayerCandidateExtractionErrorState = Extract<
  StoryHubSelectionGate<StoryLayerExtractionCandidate>,
  { readonly status: 'empty' }
>['state'];
type StoryHubLayerCandidateExtractionFindingState = {
  readonly message: string;
  readonly stage: 'finding';
};
type StoryHubLayerCandidateExtractionPipelineSetter = (
  state:
    | StoryHubLayerCandidateExtractionErrorState
    | StoryHubLayerCandidateExtractionFindingState
    | StoryHubSelectingPipelineState<StoryLayerExtractionCandidate>,
) => void;
type StoryHubLayerCandidateExtractionBusyResetter = (isBusy: false) => void;
type StoryHubLayerCandidateExtractionActionStatus = {
  readonly message: string;
  readonly tone: 'danger' | 'success' | 'warning';
};
type StoryHubLayerCandidateExtractionActionStatusSetter = (
  status: StoryHubLayerCandidateExtractionActionStatus,
) => void;
type StoryHubLayerCandidateExtractionRunner<TSession extends StoryHubLayerCandidateSession> = (
  input: StoryHubLayerCandidateExtractionInput<TSession>,
) => Promise<StoryHubLayerCandidateExtractionResult>;
type StoryHubLayerCandidateExtractionEntitiesSource =
  | readonly StoryCodexEntity[]
  | (() => Promise<readonly StoryCodexEntity[]>);

export type StoryHubLayerCandidateExtractionFlowInput<
  TSession extends StoryHubLayerCandidateSession,
> = Pick<
  StoryHubLayerCandidateExtractionInput<TSession>,
  | 'createLowPrecisionRuntimeSettings'
  | 'draftMarkdown'
  | 'ensureAssistantSession'
  | 'project'
  | 'projectId'
  | 'runConfig'
  | 'sendToolMessage'
  | 'updateSessionPrompt'
> & {
  readonly actionFailureMessage: string;
  readonly config: StoryHubLayerExtractionConfig;
  readonly entities: StoryHubLayerCandidateExtractionEntitiesSource;
  readonly getAssistantSettings: (input: {
    readonly chatKey: string;
    readonly projectId: string;
  }) => Promise<StoryHubLayerCandidateExtractionInput<TSession>['assistantSettings']>;
  readonly listSessions: (input: { readonly projectId: string }) => Promise<readonly TSession[]>;
  readonly pipelineFailureMessage: string;
  readonly runCandidateExtraction?: StoryHubLayerCandidateExtractionRunner<TSession>;
  readonly setActionStatus: StoryHubLayerCandidateExtractionActionStatusSetter;
  readonly setIsBusy: StoryHubLayerCandidateExtractionBusyResetter;
  readonly setPipeline: StoryHubLayerCandidateExtractionPipelineSetter;
};

export async function runStoryHubLayerCandidateExtractionFlow<
  TSession extends StoryHubLayerCandidateSession,
>({
  actionFailureMessage,
  config,
  createLowPrecisionRuntimeSettings,
  draftMarkdown,
  ensureAssistantSession,
  entities,
  getAssistantSettings,
  listSessions,
  pipelineFailureMessage,
  project,
  projectId,
  runCandidateExtraction = runStoryHubLayerCandidateExtraction,
  runConfig,
  sendToolMessage,
  setActionStatus,
  setIsBusy,
  setPipeline,
  updateSessionPrompt,
}: StoryHubLayerCandidateExtractionFlowInput<TSession>): Promise<void> {
  try {
    const [assistantSessions, assistantSettings, resolvedEntities] = await Promise.all([
      listSessions({ projectId }),
      getAssistantSettings({ chatKey: config.chatKey, projectId }),
      resolveStoryHubLayerCandidateExtractionEntities(entities),
    ]);

    const result = await runCandidateExtraction({
      assistantSettings,
      config,
      createLowPrecisionRuntimeSettings,
      draftMarkdown,
      ensureAssistantSession,
      entities: resolvedEntities,
      onValidationFindingMessage: createStoryHubExtractionFindingHandler(setPipeline),
      project,
      projectId,
      ...(runConfig === undefined ? {} : { runConfig }),
      sendToolMessage,
      sessions: assistantSessions,
      updateSessionPrompt,
    });

    applyStoryHubExtractionCandidateResult(result, setPipeline, setIsBusy, setActionStatus);
  } catch {
    applyStoryHubExtractionCandidateFailure(
      actionFailureMessage,
      pipelineFailureMessage,
      setPipeline,
      setIsBusy,
      setActionStatus,
    );
  }
}

async function resolveStoryHubLayerCandidateExtractionEntities(
  entities: StoryHubLayerCandidateExtractionEntitiesSource,
): Promise<readonly StoryCodexEntity[]> {
  return typeof entities === 'function' ? entities() : entities;
}
