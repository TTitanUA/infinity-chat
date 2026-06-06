import type { ChatContextAssemblyReport } from '@main/chat';
import { buildChatContextState } from '@main/chat/chat-context-state';
import { createEstimatedTokenizerRuntime } from '@main/chat/tokenizer-runtime';
import type { Repositories } from '@main/db/repositories';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import { mapMessage } from './mappers';
import {
  ipcContracts,
  chatContextAssemblyReportDtoSchema,
  type IpcRequest,
  type IpcResponse,
} from '@shared/ipc';
import {
  validatePreparedStorySceneEntityRefs,
  validatePreparedStoryScene,
} from '@main/story/story-runtime-context';
import { buildStoryCanonContext } from '@main/story/story-canon-context';
import { buildStoryContextState } from '@main/story/story-context-state';
import {
  prepareStoryRegenerateAssistantTurn,
  prepareStoryRollbackTurn,
} from '@main/story/story-runtime-branching';
import { generateStoryChoices } from '@main/story/story-runtime-choices';
import {
  createStoryNarratorResponse,
  type StoryRuntimeContextDependencies,
  type StoryRuntimeEventEmitter,
  type StoryRuntimeJournal,
} from '@main/story/story-runtime-narrator-response';
import { prepareStorySendTurn } from '@main/story/story-runtime-send-turn';
import {
  applyStorySubjectiveProposal,
  approveStorySubjectiveProposal,
  listPendingStorySubjectiveProposals,
  rejectStorySubjectiveProposal,
} from '@main/story/story-runtime-subjective-proposals';
import {
  loadStorySceneContext,
  loadProjectStoryEntities,
  mapStoryEntityRefs,
  resolveStoryResponsePlan,
  resolveTokenizerProfile,
} from '@main/story/story-runtime-setup';
import { loadCurrentOrInitialStoryStatePreview } from '@main/story/story-runtime-state';

export type {
  StoryRuntimeContextDependencies,
  StoryRuntimeEventEmitter,
} from '@main/story/story-runtime-narrator-response';

export type StoryRuntimeService = {
  applySubjectiveProposal(
    input: IpcRequest<'storyRuntime:applySubjectiveProposal'>,
  ): Promise<IpcResponse<'storyRuntime:applySubjectiveProposal'>>;
  approveSubjectiveProposal(
    input: IpcRequest<'storyRuntime:approveSubjectiveProposal'>,
  ): Promise<IpcResponse<'storyRuntime:approveSubjectiveProposal'>>;
  generateChoices(
    input: IpcRequest<'storyRuntime:generateChoices'>,
  ): Promise<IpcResponse<'storyRuntime:generateChoices'>>;
  getContextState(
    input: IpcRequest<'storyRuntime:getContextState'>,
  ): Promise<IpcResponse<'storyRuntime:getContextState'>>;
  listPendingSubjectiveProposals(
    input: IpcRequest<'storyRuntime:listPendingSubjectiveProposals'>,
  ): Promise<IpcResponse<'storyRuntime:listPendingSubjectiveProposals'>>;
  rejectSubjectiveProposal(
    input: IpcRequest<'storyRuntime:rejectSubjectiveProposal'>,
  ): Promise<IpcResponse<'storyRuntime:rejectSubjectiveProposal'>>;
  regenerateAssistantMessage(
    input: IpcRequest<'storyRuntime:regenerateAssistantMessage'>,
    emit: StoryRuntimeEventEmitter,
  ): Promise<IpcResponse<'storyRuntime:regenerateAssistantMessage'>>;
  rollbackToMessage(
    input: IpcRequest<'storyRuntime:rollbackToMessage'>,
    emit: StoryRuntimeEventEmitter,
  ): Promise<IpcResponse<'storyRuntime:rollbackToMessage'>>;
  sendTurn(
    input: IpcRequest<'storyRuntime:sendTurn'>,
    emit: StoryRuntimeEventEmitter,
  ): Promise<IpcResponse<'storyRuntime:sendTurn'>>;
};

export function createStoryRuntimeService(
  repositories: Repositories,
  adapterRegistry: ProviderAdapterRegistry,
  journal?: StoryRuntimeJournal,
  contextDependencies: StoryRuntimeContextDependencies = {},
): StoryRuntimeService {
  return {
    async applySubjectiveProposal(input) {
      const parsed = ipcContracts['storyRuntime:applySubjectiveProposal'].input.parse(input);
      const result = await applyStorySubjectiveProposal({
        repositories,
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
        proposalId: parsed.proposalId,
      });

      return {
        assistantMessage:
          result.assistantMessage === null ? null : mapMessage(result.assistantMessage),
        proposal: result.proposal,
        state: result.state,
      };
    },

    async approveSubjectiveProposal(input) {
      const parsed = ipcContracts['storyRuntime:approveSubjectiveProposal'].input.parse(input);
      const result = await approveStorySubjectiveProposal({
        repositories,
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
        proposalId: parsed.proposalId,
      });

      return {
        assistantMessage:
          result.assistantMessage === null ? null : mapMessage(result.assistantMessage),
        proposal: result.proposal,
        state: result.state,
      };
    },

    async generateChoices(input) {
      const parsed = ipcContracts['storyRuntime:generateChoices'].input.parse(input);
      const result = await generateStoryChoices({
        repositories,
        adapterRegistry,
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
        assistantMessageId: parsed.assistantMessageId,
        ...(contextDependencies.tokenizerRuntime === undefined
          ? {}
          : { tokenizerRuntime: contextDependencies.tokenizerRuntime }),
        ...(contextDependencies.storyCanonSemanticRetriever === undefined
          ? {}
          : { storyCanonSemanticRetriever: contextDependencies.storyCanonSemanticRetriever }),
      });

      return {
        assistantMessage: mapMessage(result.assistantMessage),
        choices: result.choices,
      };
    },

    async getContextState(input) {
      const parsed = ipcContracts['storyRuntime:getContextState'].input.parse(input);
      const { project, session } = await loadStorySceneContext(repositories, {
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
      });
      const modelSelection = await resolveStoryResponsePlan(repositories, project, session);
      const recentMessages = await repositories.messages.listRecentMessages(session.id, 50);
      const tokenizerRuntime =
        contextDependencies.tokenizerRuntime ?? createEstimatedTokenizerRuntime();
      const tokenizerProfile = resolveTokenizerProfile(modelSelection.modelSelection.chatModel);

      try {
        const preparedSceneContext = validatePreparedStoryScene({ project, session });
        const state = await loadCurrentOrInitialStoryStatePreview({
          repositories,
          project,
          session,
          stateContext: preparedSceneContext,
        });
        const storyEntities = await loadProjectStoryEntities(repositories, project);
        const storyEntityRefs = mapStoryEntityRefs(storyEntities);
        validatePreparedStorySceneEntityRefs({
          sceneSetup: preparedSceneContext.sceneSetup,
          storyEntityRefs,
        });
        const storyCanonContext = await buildStoryCanonContext({
          repositories,
          project,
          session,
          entities: storyEntities,
        });
        const latestAssemblyReport = await loadLatestStoryContextAssemblyReport(journal, {
          projectId: project.id,
          sessionId: session.id,
        });

        return buildStoryContextState({
          modelSelection: modelSelection.modelSelection,
          project,
          session,
          recentMessages,
          tokenizerRuntime,
          tokenizerProfile,
          state,
          storyEntityRefs,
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
          modelSelection: modelSelection.modelSelection,
          project,
          session,
          recentMessages,
          tokenizerRuntime,
          tokenizerProfile,
        });
      }
    },

    async rejectSubjectiveProposal(input) {
      const parsed = ipcContracts['storyRuntime:rejectSubjectiveProposal'].input.parse(input);
      const result = await rejectStorySubjectiveProposal({
        repositories,
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
        proposalId: parsed.proposalId,
      });

      return {
        assistantMessage:
          result.assistantMessage === null ? null : mapMessage(result.assistantMessage),
        proposal: result.proposal,
        state: result.state,
      };
    },

    async listPendingSubjectiveProposals(input) {
      const parsed = ipcContracts['storyRuntime:listPendingSubjectiveProposals'].input.parse(input);
      return listPendingStorySubjectiveProposals({
        repositories,
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
      });
    },

    async sendTurn(input, emit) {
      const parsed = ipcContracts['storyRuntime:sendTurn'].input.parse(input);
      const preparedTurn = await prepareStorySendTurn({
        repositories,
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
        content: parsed.content,
        ...(parsed.selectedChoiceId === undefined
          ? {}
          : { selectedChoiceId: parsed.selectedChoiceId }),
        ...(contextDependencies.tokenizerRuntime === undefined
          ? {}
          : { tokenizerRuntime: contextDependencies.tokenizerRuntime }),
      });

      return createStoryNarratorResponse({
        repositories,
        adapterRegistry,
        contextDependencies,
        project: preparedTurn.project,
        session: preparedTurn.session,
        userMessage: preparedTurn.userMessage,
        emit,
        responsePlan: preparedTurn.responsePlan,
        runId: preparedTurn.runId,
        storyEntities: preparedTurn.storyEntities,
        storyEntityRefs: preparedTurn.storyEntityRefs,
        ...(journal === undefined ? {} : { journal }),
      });
    },

    async rollbackToMessage(input, emit) {
      const parsed = ipcContracts['storyRuntime:rollbackToMessage'].input.parse(input);
      const preparedTurn = await prepareStoryRollbackTurn({
        repositories,
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
        targetUserMessageId: parsed.targetUserMessageId,
        content: parsed.content,
        ...(contextDependencies.tokenizerRuntime === undefined
          ? {}
          : { tokenizerRuntime: contextDependencies.tokenizerRuntime }),
      });

      return createStoryNarratorResponse({
        repositories,
        adapterRegistry,
        contextDependencies,
        project: preparedTurn.project,
        session: preparedTurn.session,
        userMessage: preparedTurn.userMessage,
        emit,
        responsePlan: preparedTurn.responsePlan,
        ...(journal === undefined ? {} : { journal }),
      });
    },

    async regenerateAssistantMessage(input, emit) {
      const parsed = ipcContracts['storyRuntime:regenerateAssistantMessage'].input.parse(input);
      const preparedTurn = await prepareStoryRegenerateAssistantTurn({
        repositories,
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
        assistantMessageId: parsed.assistantMessageId,
      });

      return createStoryNarratorResponse({
        repositories,
        adapterRegistry,
        contextDependencies,
        project: preparedTurn.project,
        session: preparedTurn.session,
        userMessage: preparedTurn.userMessage,
        emit,
        responsePlan: preparedTurn.responsePlan,
        ...(journal === undefined ? {} : { journal }),
        ...(parsed.instructions === undefined || parsed.instructions.length === 0
          ? {}
          : { transientInstruction: parsed.instructions }),
      });
    },
  };
}

async function loadLatestStoryContextAssemblyReport(
  journal: StoryRuntimeJournal | undefined,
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
