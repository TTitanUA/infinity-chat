import type { ChatContextAssemblyReport } from '@main/chat';
import { buildChatContextState } from '@main/chat/chat-context-state';
import {
  createEstimatedTokenizerRuntime,
  type TokenizerRuntime,
} from '@main/chat/tokenizer-runtime';
import type { Repositories } from '@main/db/repositories';
import type { JournalService } from '@main/observability/journal-service';
import { chatContextAssemblyReportDtoSchema, type IpcResponse } from '@shared/ipc';
import { buildStoryCanonContext } from './story-canon-context';
import type { StoryCanonSemanticRetriever } from './story-canon-semantic-retriever';
import { buildStoryContextState } from './story-context-state';
import {
  validatePreparedStoryScene,
  validatePreparedStorySceneEntityRefs,
} from './story-runtime-context';
import {
  loadProjectStoryEntities,
  loadStorySceneContext,
  mapStoryEntityRefs,
  resolveStoryResponsePlan,
  resolveTokenizerProfile,
} from './story-runtime-setup';
import {
  buildStoryRuntimeProfileContext,
  collectStoryProfileContextSceneEntityIds,
  loadStoryRuntimeProfileFields,
} from './story-runtime-profile-context';
import { loadCurrentOrInitialStoryStatePreview } from './story-runtime-state';
import { projectStoryMessagesForPublicTranscript } from './story-message-projection';

export type StoryRuntimeContextStateDependencies = {
  readonly storyCanonSemanticRetriever?: StoryCanonSemanticRetriever;
  readonly tokenizerRuntime?: TokenizerRuntime;
};

export type StoryRuntimeContextStateJournal = Partial<Pick<JournalService, 'list'>>;

export async function getStoryRuntimeContextState(input: {
  readonly repositories: Repositories;
  readonly projectId: string;
  readonly sessionId: string;
  readonly contextDependencies?: StoryRuntimeContextStateDependencies;
  readonly journal?: StoryRuntimeContextStateJournal;
}): Promise<IpcResponse<'storyRuntime:getContextState'>> {
  const { project, session } = await loadStorySceneContext(input.repositories, {
    projectId: input.projectId,
    sessionId: input.sessionId,
  });
  const responsePlan = await resolveStoryResponsePlan(input.repositories, project, session);
  const recentMessages = await input.repositories.messages.listRecentMessages(session.id, 50);
  const tokenizerRuntime =
    input.contextDependencies?.tokenizerRuntime ?? createEstimatedTokenizerRuntime();
  const tokenizerProfile = resolveTokenizerProfile(responsePlan.modelSelection.chatModel);

  try {
    const preparedSceneContext = validatePreparedStoryScene({ project, session });
    const state = await loadCurrentOrInitialStoryStatePreview({
      repositories: input.repositories,
      project,
      session,
      stateContext: preparedSceneContext,
    });
    const storyEntities = await loadProjectStoryEntities(input.repositories, project);
    const storyEntityRefs = mapStoryEntityRefs(storyEntities);
    const storyProfileFields = await loadStoryRuntimeProfileFields({
      kindIds: storyEntities.map((entity) => entity.kind_id),
      projectId: project.id,
      repositories: input.repositories,
    });
    const storyProfileContext = buildStoryRuntimeProfileContext({
      entities: storyEntities,
      profileFields: storyProfileFields,
      sceneEntityIds: collectStoryProfileContextSceneEntityIds(preparedSceneContext.sceneSetup),
    });

    validatePreparedStorySceneEntityRefs({
      sceneSetup: preparedSceneContext.sceneSetup,
      storyEntityRefs,
    });

    const storyCanonContext = await buildStoryCanonContext({
      repositories: input.repositories,
      project,
      session,
      entities: storyEntities,
      ...(input.contextDependencies?.storyCanonSemanticRetriever === undefined
        ? {}
        : { semanticRetriever: input.contextDependencies.storyCanonSemanticRetriever }),
    });
    const latestAssemblyReport = await loadLatestStoryContextAssemblyReport(input.journal, {
      projectId: project.id,
      sessionId: session.id,
    });

    return buildStoryContextState({
      modelSelection: responsePlan.modelSelection,
      project,
      session,
      recentMessages: projectStoryMessagesForPublicTranscript(recentMessages),
      tokenizerRuntime,
      tokenizerProfile,
      state,
      storyEntityRefs,
      storyProfileContext,
      storyCanonContextMessage: storyCanonContext.message,
      latestAssemblyReport,
    });
  } catch (error) {
    if (isStoryEntityReferenceRuntimeError(error)) {
      throw error;
    }

    if (!(error instanceof RangeError)) {
      throw error;
    }

    return buildChatContextState({
      modelSelection: responsePlan.modelSelection,
      project,
      session,
      recentMessages,
      tokenizerRuntime,
      tokenizerProfile,
    });
  }
}

async function loadLatestStoryContextAssemblyReport(
  journal: StoryRuntimeContextStateJournal | undefined,
  input: {
    readonly projectId: string;
    readonly sessionId: string;
  },
): Promise<ChatContextAssemblyReport | null> {
  if (journal?.list === undefined) {
    return null;
  }

  try {
    const entries = await journal.list({
      projectId: input.projectId,
      sessionId: input.sessionId,
      areas: ['story'],
      limit: 20,
    });
    const payload = entries.find((entry) => entry.event === 'story.context_assembled')?.payload;
    const parsed = chatContextAssemblyReportDtoSchema.safeParse(payload);

    return parsed.success ? (parsed.data as ChatContextAssemblyReport) : null;
  } catch {
    return null;
  }
}

function isStoryEntityReferenceRuntimeError(error: unknown): boolean {
  return (
    error instanceof RangeError &&
    /story entity/i.test(error.message) &&
    (/\bref_slug\b/i.test(error.message) || /\bid\b/i.test(error.message))
  );
}
