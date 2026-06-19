import type { RelationExtractionCandidate } from './story-relation-ai-tools';
import {
  applyStoryHubExtractionCandidateFailure,
  applyStoryHubExtractionCandidateResult,
  createStoryHubExtractionFindingHandler,
  startStoryHubExtractionCandidateDiscovery,
} from './story-project-hub-extraction-actions';
import type { StoryCodexEntity, StoryCodexRelation } from './story-project-hub-map-model';
import {
  runStoryHubRelationCandidateExtraction,
  type StoryHubRelationCandidateExtractionInput,
  type StoryHubRelationCandidateExtractionResult,
  type StoryHubRelationCandidateSession,
} from './story-project-hub-relation-candidate-runner';
import {
  STORY_RELATIONS_CHAT_KEY,
  getRelationToolConfig,
  getRelationToolMissingEntitiesMessage,
  type RelationToolId,
} from './story-project-hub-relation-tools';
import type {
  StoryHubSelectingPipelineState,
  StoryHubSelectionGate,
} from './story-project-hub-selection-model';

const STORY_HUB_RELATION_EMPTY_DRAFT_MESSAGE = 'Сначала заполните черновик истории.';
const STORY_HUB_RELATION_MIN_ENTITY_MESSAGE = 'Для связей нужно хотя бы две сущности в кодексе.';
const STORY_HUB_RELATION_ACTION_FAILURE_MESSAGE = 'Не удалось создать связи из черновика.';
const STORY_HUB_RELATION_PIPELINE_FAILURE_MESSAGE = 'Не удалось найти связи в черновике.';

/**
 * Pre-flight gate for relation extraction: returns a warning message when the chosen tool cannot
 * run (too few entities, missing endpoint kinds, empty draft), or null when extraction may start.
 * Used to decide whether to open the config modal at all.
 */
export function getStoryHubRelationExtractionWarning({
  draftMarkdown,
  entities,
  toolId,
}: {
  readonly draftMarkdown: string;
  readonly entities: readonly StoryCodexEntity[];
  readonly toolId: RelationToolId;
}): string | null {
  const activeEntities = entities.filter((entity) => entity.status === 'active');

  if (activeEntities.length < 2) {
    return STORY_HUB_RELATION_MIN_ENTITY_MESSAGE;
  }

  const missingEntitiesMessage = getRelationToolMissingEntitiesMessage(
    activeEntities,
    getRelationToolConfig(toolId),
  );

  if (missingEntitiesMessage !== null) {
    return missingEntitiesMessage;
  }

  if (draftMarkdown.trim().length === 0) {
    return STORY_HUB_RELATION_EMPTY_DRAFT_MESSAGE;
  }

  return null;
}

type StoryHubRelationCandidateExtractionErrorState = Extract<
  StoryHubSelectionGate<RelationExtractionCandidate>,
  { readonly status: 'empty' }
>['state'];
type StoryHubRelationCandidateExtractionFindingState = {
  readonly message: string;
  readonly stage: 'finding';
};
type StoryHubRelationCandidateExtractionPipelineSetter = (
  state:
    | StoryHubRelationCandidateExtractionErrorState
    | StoryHubRelationCandidateExtractionFindingState
    | StoryHubSelectingPipelineState<RelationExtractionCandidate>,
) => void;
type StoryHubRelationCandidateExtractionBusySetter = (isBusy: boolean) => void;
type StoryHubRelationCandidateExtractionActionStatus = {
  readonly message: string;
  readonly tone: 'danger' | 'success' | 'warning';
};
type StoryHubRelationCandidateExtractionActionStatusSetter = (
  status: StoryHubRelationCandidateExtractionActionStatus | null,
) => void;
type StoryHubRelationCandidateExtractionRunner<TSession extends StoryHubRelationCandidateSession> =
  (
    input: StoryHubRelationCandidateExtractionInput<TSession>,
  ) => Promise<StoryHubRelationCandidateExtractionResult>;

export type StoryHubRelationCandidateExtractionFlowInput<
  TSession extends StoryHubRelationCandidateSession,
> = Pick<
  StoryHubRelationCandidateExtractionInput<TSession>,
  | 'createLowPrecisionRuntimeSettings'
  | 'draftMarkdown'
  | 'ensureAssistantSession'
  | 'project'
  | 'projectId'
  | 'runConfig'
  | 'sendToolMessage'
  | 'updateSessionPrompt'
> & {
  readonly entities: readonly StoryCodexEntity[];
  readonly getAssistantSettings: (input: {
    readonly chatKey: string;
    readonly projectId: string;
  }) => Promise<StoryHubRelationCandidateExtractionInput<TSession>['assistantSettings']>;
  readonly isBusy: boolean;
  readonly listSessions: (input: { readonly projectId: string }) => Promise<readonly TSession[]>;
  readonly relations: readonly StoryCodexRelation[];
  readonly runCandidateExtraction?: StoryHubRelationCandidateExtractionRunner<TSession>;
  readonly setActionStatus: StoryHubRelationCandidateExtractionActionStatusSetter;
  readonly setIsBusy: StoryHubRelationCandidateExtractionBusySetter;
  readonly setPipeline: StoryHubRelationCandidateExtractionPipelineSetter;
  readonly toolId: RelationToolId;
};

export async function runStoryHubRelationCandidateExtractionFlow<
  TSession extends StoryHubRelationCandidateSession,
>({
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
  runCandidateExtraction = runStoryHubRelationCandidateExtraction,
  runConfig,
  sendToolMessage,
  setActionStatus,
  setIsBusy,
  setPipeline,
  toolId,
  updateSessionPrompt,
}: StoryHubRelationCandidateExtractionFlowInput<TSession>): Promise<void> {
  if (isBusy) {
    return;
  }

  const relationTool = getRelationToolConfig(toolId);
  const activeEntities = entities.filter((entity) => entity.status === 'active');

  if (activeEntities.length < 2) {
    setActionStatus({ message: STORY_HUB_RELATION_MIN_ENTITY_MESSAGE, tone: 'warning' });
    return;
  }

  const missingEntitiesMessage = getRelationToolMissingEntitiesMessage(
    activeEntities,
    relationTool,
  );

  if (missingEntitiesMessage !== null) {
    setActionStatus({ message: missingEntitiesMessage, tone: 'warning' });
    return;
  }

  const shouldStart = startStoryHubExtractionCandidateDiscovery({
    draftMarkdown,
    emptyDraftMessage: STORY_HUB_RELATION_EMPTY_DRAFT_MESSAGE,
    findingMessage: `Ищу связи: ${relationTool.buttonLabel.toLowerCase()}.`,
    setActionStatus,
    setIsBusy: (value) => setIsBusy(value),
    setPipeline,
  });

  if (!shouldStart) {
    return;
  }

  try {
    const [assistantSessions, assistantSettings] = await Promise.all([
      listSessions({ projectId }),
      getAssistantSettings({ chatKey: STORY_RELATIONS_CHAT_KEY, projectId }),
    ]);
    const result = await runCandidateExtraction({
      assistantSettings,
      createLowPrecisionRuntimeSettings,
      draftMarkdown,
      ensureAssistantSession,
      entities: activeEntities,
      onFindingMessage: createStoryHubExtractionFindingHandler(setPipeline),
      project,
      projectId,
      relationTool,
      relations,
      ...(runConfig === undefined ? {} : { runConfig }),
      sendToolMessage,
      sessions: assistantSessions,
      updateSessionPrompt,
    });

    applyStoryHubExtractionCandidateResult(
      result,
      setPipeline,
      (value) => setIsBusy(value),
      setActionStatus,
    );
  } catch {
    applyStoryHubExtractionCandidateFailure(
      STORY_HUB_RELATION_ACTION_FAILURE_MESSAGE,
      STORY_HUB_RELATION_PIPELINE_FAILURE_MESSAGE,
      setPipeline,
      (value) => setIsBusy(value),
      setActionStatus,
    );
  }
}
