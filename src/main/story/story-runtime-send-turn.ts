import {
  createEstimatedTokenizerRuntime,
  type TokenizerRuntime,
} from '@main/chat/tokenizer-runtime';
import { createId } from '@main/db/ids';
import type { Repositories } from '@main/db/repositories';
import type { MessageRow, ProjectRow, SessionRow, StoryEntityRow } from '@main/db/schema';
import { splitStoryAgenticInput } from '@shared/story-agentic-input';
import {
  validatePreparedStoryScene,
  validatePreparedStorySceneEntityRefs,
  type StoryRuntimeEntityRef,
} from './story-runtime-context';
import {
  loadPreparedStoryScene,
  loadProjectStoryEntities,
  mapStoryEntityRefs,
  resolveStoryResponsePlan,
  resolveTokenizerProfile,
  safeCountTextWithProfile,
  type StoryRuntimeResponsePlan,
} from './story-runtime-setup';

export type StorySendTurnResponsePlan = StoryRuntimeResponsePlan;

export type PreparedStorySendTurn = {
  readonly project: ProjectRow;
  readonly responsePlan: StorySendTurnResponsePlan;
  readonly runId: string;
  readonly session: SessionRow;
  readonly storyEntities: readonly StoryEntityRow[];
  readonly storyEntityRefs: readonly StoryRuntimeEntityRef[];
  readonly userMessage: MessageRow;
};

export type PrepareStorySendTurnInput = {
  readonly content: string;
  readonly projectId: string;
  readonly repositories: Repositories;
  readonly selectedChoiceId?: string;
  readonly sessionId: string;
  readonly tokenizerRuntime?: TokenizerRuntime;
};

export async function prepareStorySendTurn(
  input: PrepareStorySendTurnInput,
): Promise<PreparedStorySendTurn> {
  const { project, session } = await loadPreparedStoryScene(input.repositories, {
    projectId: input.projectId,
    sessionId: input.sessionId,
  });
  const preparedSceneContext = validatePreparedStoryScene({ project, session });
  const storyEntities = await loadProjectStoryEntities(input.repositories, project);
  const storyEntityRefs = mapStoryEntityRefs(storyEntities);

  validatePreparedStorySceneEntityRefs({
    sceneSetup: preparedSceneContext.sceneSetup,
    storyEntityRefs,
  });

  const responsePlan = await resolveStoryResponsePlan(input.repositories, project, session);
  const tokenizerRuntime = input.tokenizerRuntime ?? createEstimatedTokenizerRuntime();
  const tokenizerProfile = resolveTokenizerProfile(responsePlan.modelSelection.chatModel);
  const tokenCount = await safeCountTextWithProfile(tokenizerRuntime, {
    text: input.content,
    profile: tokenizerProfile,
  });
  const inputSplit = splitStoryAgenticInput(input.content);
  const runId = createId();
  const userMessage = await input.repositories.messages.appendMessage({
    projectId: project.id,
    sessionId: session.id,
    role: 'user',
    content: input.content,
    status: 'complete',
    metadata: {
      runId,
      story: {
        mode: 'interactive-story',
        inputSplit,
        turnKind: 'player-action',
        ...(input.selectedChoiceId === undefined
          ? {}
          : { selectedChoiceId: input.selectedChoiceId }),
      },
    },
    tokenCount: tokenCount?.tokens ?? null,
    requireStoryScenePlayable: true,
  });

  return {
    project,
    responsePlan,
    runId,
    session,
    storyEntities,
    storyEntityRefs,
    userMessage,
  };
}
