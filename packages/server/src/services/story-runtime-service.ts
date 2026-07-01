import type { Repositories } from '@main/db/repositories';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import { mapMessage } from './mappers';
import { ipcContracts, type IpcRequest, type IpcResponse } from '@shared/ipc';
import type { StorySceneCheckpointsService } from './story-scene-checkpoints-service';
import {
  prepareStoryRegenerateAssistantTurn,
  prepareStoryRollbackTurn,
} from '@main/story/story-runtime-branching';
import {
  buildStoryCharacterSceneKnowledge,
  recallStoryCharacterMemories,
  type StoryCharacterSetupKnowledgeDependencies,
} from '@main/story/story-character-setup-knowledge';
import { generateStoryChoices } from '@main/story/story-runtime-choices';
import { getStoryRuntimeContextState } from '@main/story/story-runtime-context-state';
import {
  createStoryNarratorResponse,
  type StoryRuntimeContextDependencies,
  type StoryRuntimeEventEmitter,
  type StoryRuntimeJournal,
} from '@main/story/story-runtime-narrator-response';
import { prepareStorySendTurn } from '@main/story/story-runtime-send-turn';
import {
  createStoryTurnRegistry,
  StoryTurnCancelledError,
  storyTurnKey,
} from '@main/story/story-turn-cancellation';
import {
  applyStorySubjectiveProposal,
  approveStorySubjectiveProposal,
  listPendingStorySubjectiveProposals,
  rejectStorySubjectiveProposal,
} from '@main/story/story-runtime-subjective-proposals';

export type {
  StoryRuntimeContextDependencies,
  StoryRuntimeEventEmitter,
} from '@main/story/story-runtime-narrator-response';

type StoryRuntimeServiceDependencies = StoryRuntimeContextDependencies & {
  readonly storySceneCheckpoints?: Pick<StorySceneCheckpointsService, 'enqueueDueCheckpoint'>;
};

export type StoryRuntimeService = {
  applySubjectiveProposal(
    input: IpcRequest<'storyRuntime:applySubjectiveProposal'>,
  ): Promise<IpcResponse<'storyRuntime:applySubjectiveProposal'>>;
  approveSubjectiveProposal(
    input: IpcRequest<'storyRuntime:approveSubjectiveProposal'>,
  ): Promise<IpcResponse<'storyRuntime:approveSubjectiveProposal'>>;
  cancelTurn(
    input: IpcRequest<'storyRuntime:cancelTurn'>,
  ): Promise<IpcResponse<'storyRuntime:cancelTurn'>>;
  generateChoices(
    input: IpcRequest<'storyRuntime:generateChoices'>,
  ): Promise<IpcResponse<'storyRuntime:generateChoices'>>;
  getContextState(
    input: IpcRequest<'storyRuntime:getContextState'>,
  ): Promise<IpcResponse<'storyRuntime:getContextState'>>;
  getCharacterSceneKnowledge(
    input: IpcRequest<'storyRuntime:getCharacterSceneKnowledge'>,
  ): Promise<IpcResponse<'storyRuntime:getCharacterSceneKnowledge'>>;
  recallCharacterMemories(
    input: IpcRequest<'storyRuntime:recallCharacterMemories'>,
  ): Promise<IpcResponse<'storyRuntime:recallCharacterMemories'>>;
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
  playTurnSync(
    input: IpcRequest<'storyRuntime:playTurnSync'>,
  ): Promise<IpcResponse<'storyRuntime:sendTurn'>>;
};

export function createStoryRuntimeService(
  repositories: Repositories,
  adapterRegistry: ProviderAdapterRegistry,
  journal?: StoryRuntimeJournal,
  contextDependencies: StoryRuntimeServiceDependencies = {},
): StoryRuntimeService {
  // По одному активному ходу на сессию; «Стоп» обрывает его (см. story-turn-cancellation).
  const turnRegistry = createStoryTurnRegistry();

  const knowledgeDependencies: StoryCharacterSetupKnowledgeDependencies = {
    repositories,
    ...(contextDependencies.storyCanonSemanticRetriever === undefined
      ? {}
      : { storyCanonSemanticRetriever: contextDependencies.storyCanonSemanticRetriever }),
    ...(contextDependencies.storyReranker === undefined
      ? {}
      : { storyReranker: contextDependencies.storyReranker }),
  };

  // Общее тело хода для `sendTurn` (стриминговый emit) и `playTurnSync` (no-op emit,
  // синхронный JSON-ответ): планировщик → НПС-агенты → писатель → извлечение, включая
  // регистрацию в `turnRegistry` (отмена «Стоп») и постановку scene-checkpoint.
  async function executeSendTurn(
    input: IpcRequest<'storyRuntime:sendTurn'>,
    emit: StoryRuntimeEventEmitter,
  ): Promise<IpcResponse<'storyRuntime:sendTurn'>> {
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

    try {
      const result = await turnRegistry.run(
        storyTurnKey(parsed.projectId, parsed.sessionId),
        (signal) =>
          createStoryNarratorResponse({
            repositories,
            adapterRegistry,
            contextDependencies,
            project: preparedTurn.project,
            session: preparedTurn.session,
            userMessage: preparedTurn.userMessage,
            emit,
            signal,
            responsePlan: preparedTurn.responsePlan,
            runId: preparedTurn.runId,
            storyEntities: preparedTurn.storyEntities,
            storyEntityRefs: preparedTurn.storyEntityRefs,
            ...(journal === undefined ? {} : { journal }),
          }),
      );

      await enqueueStorySceneCheckpointSafely(contextDependencies.storySceneCheckpoints, journal, {
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
        runId: result.runId,
      });

      return result;
    } catch (error) {
      if (error instanceof StoryTurnCancelledError) {
        // Полный откат: недописанный ответ уже удалён в createStoryNarratorResponse, убираем и
        // только что созданный ход игрока — он вернётся в поле ввода на клиенте.
        await repositories.messages.deleteMessage({
          id: preparedTurn.userMessage.id,
          sessionId: parsed.sessionId,
        });
      }

      throw error;
    }
  }

  return {
    async cancelTurn(input) {
      const parsed = ipcContracts['storyRuntime:cancelTurn'].input.parse(input);

      return { cancelled: turnRegistry.cancel(storyTurnKey(parsed.projectId, parsed.sessionId)) };
    },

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
      return getStoryRuntimeContextState({
        repositories,
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
        contextDependencies,
        ...(journal === undefined ? {} : { journal }),
      });
    },

    async getCharacterSceneKnowledge(input) {
      const parsed = ipcContracts['storyRuntime:getCharacterSceneKnowledge'].input.parse(input);

      return buildStoryCharacterSceneKnowledge({
        dependencies: knowledgeDependencies,
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
        entityId: parsed.entityId,
        sceneEntityIds: parsed.sceneEntityIds,
        presentEntityIds: parsed.presentEntityIds,
        seedQuery: parsed.seedQuery,
      });
    },

    async recallCharacterMemories(input) {
      const parsed = ipcContracts['storyRuntime:recallCharacterMemories'].input.parse(input);

      return recallStoryCharacterMemories({
        dependencies: knowledgeDependencies,
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
        query: parsed.query,
      });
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
      return executeSendTurn(input, emit);
    },

    async playTurnSync(input) {
      const parsed = ipcContracts['storyRuntime:playTurnSync'].input.parse(input);
      return executeSendTurn(parsed, () => {});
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

      return turnRegistry.run(storyTurnKey(parsed.projectId, parsed.sessionId), (signal) =>
        createStoryNarratorResponse({
          repositories,
          adapterRegistry,
          contextDependencies,
          project: preparedTurn.project,
          session: preparedTurn.session,
          userMessage: preparedTurn.userMessage,
          emit,
          signal,
          responsePlan: preparedTurn.responsePlan,
          ...(journal === undefined ? {} : { journal }),
        }),
      );
    },

    async regenerateAssistantMessage(input, emit) {
      const parsed = ipcContracts['storyRuntime:regenerateAssistantMessage'].input.parse(input);
      const preparedTurn = await prepareStoryRegenerateAssistantTurn({
        repositories,
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
        assistantMessageId: parsed.assistantMessageId,
      });

      return turnRegistry.run(storyTurnKey(parsed.projectId, parsed.sessionId), (signal) =>
        createStoryNarratorResponse({
          repositories,
          adapterRegistry,
          contextDependencies,
          project: preparedTurn.project,
          session: preparedTurn.session,
          userMessage: preparedTurn.userMessage,
          emit,
          signal,
          responsePlan: preparedTurn.responsePlan,
          ...(journal === undefined ? {} : { journal }),
          ...(parsed.instructions === undefined || parsed.instructions.length === 0
            ? {}
            : { transientInstruction: parsed.instructions }),
        }),
      );
    },
  };
}

async function enqueueStorySceneCheckpointSafely(
  storySceneCheckpoints: Pick<StorySceneCheckpointsService, 'enqueueDueCheckpoint'> | undefined,
  journal: StoryRuntimeJournal | undefined,
  input: {
    readonly projectId: string;
    readonly sessionId: string;
    readonly runId: string;
  },
): Promise<void> {
  if (storySceneCheckpoints === undefined) {
    return;
  }

  try {
    await storySceneCheckpoints.enqueueDueCheckpoint({
      projectId: input.projectId,
      sessionId: input.sessionId,
    });
  } catch (error) {
    await journal?.record({
      level: 'warn',
      source: 'main',
      area: 'story',
      event: 'story.scene.checkpoint.enqueue.failed',
      message: 'Story scene checkpoint enqueue failed.',
      projectId: input.projectId,
      sessionId: input.sessionId,
      runId: input.runId,
      error,
    });
  }
}
