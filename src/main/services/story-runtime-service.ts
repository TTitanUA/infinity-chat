import {
  createMessageTraceRecorder,
  redactProviderSettingsForTrace,
  traceGraphToJson,
  type ChatContextAssemblyReport,
  type MessageTraceRecorder,
} from '@main/chat';
import { buildChatContextState } from '@main/chat/chat-context-state';
import { resolveRuntimeChatModel } from '@main/chat/runtime-model-selection';
import {
  createEstimatedTokenizerRuntime,
  type TokenCountResult,
  type TokenizerProfile,
  type TokenizerRuntime,
} from '@main/chat/tokenizer-runtime';
import { createId, nowIso } from '@main/db/ids';
import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type {
  MessageRow,
  ProjectRow,
  ProviderModelRow,
  SessionRow,
  StoryEntityRow,
  StorySubjectiveProposalRow,
  StorySubjectiveStateRow,
} from '@main/db/schema';
import type { MemoryExtractionPolicy } from '@main/memory/memory-extraction-policy';
import type { JournalService } from '@main/observability/journal-service';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import {
  conversationErrorToStreamError,
  runProviderConversation,
  type ConversationStreamEvent,
} from '@main/runtime/conversation-runner';
import { mapMessage } from './mappers';
import {
  ipcContracts,
  chatContextAssemblyReportDtoSchema,
  jsonValueSchema,
  tokenizerProfileSchema,
  type IpcRequest,
  type IpcResponse,
  type JsonValue,
} from '@shared/ipc';
import {
  validatePreparedStorySceneEntityRefs,
  validatePreparedStoryScene,
  validateStorySceneContext,
  type StoryRuntimeEntityRef,
} from '@main/story/story-runtime-context';
import { buildStoryCanonContext, type StoryCanonContext } from '@main/story/story-canon-context';
import type { StoryCanonSemanticRetriever } from '@main/story/story-canon-semantic-retriever';
import { buildStoryContextState } from '@main/story/story-context-state';
import { assembleStoryRuntimeContextWithReport } from '@main/story/story-runtime-assembly';
import {
  buildStoryAgenticWriterInstruction,
  hasStoryAgenticActors,
  readStoryAgenticActors,
  runStoryAgenticComposer,
  runStoryAgenticPlanner,
  type StoryAgenticPipelineFrame,
} from '@main/story/story-agentic-runtime';
import { parseMemorySettings } from '@shared/memory-settings';
import { splitStoryAgenticInput } from '@shared/story-agentic-input';
import {
  runStoryCharacterAgents,
  type RunStoryCharacterAgentsResult,
  type StoryCharacterAgentRunDebug,
} from '@main/story/story-character-agent-runner';
import {
  createPsycheSignalProposalDrafts,
  dedupeExtractorDraftsAgainstStorySubjectiveProposalDrafts,
  dedupeStorySubjectiveProposalDrafts,
} from '@main/story/story-psyche-signal-proposals';
import { createImageIntentProposalDrafts } from '@main/story/story-image-intent-proposals';
import { createImagePoiseProposalDrafts } from '@main/story/story-image-poise-proposals';
import { runStoryPlayerSelfReportProposalExtractor } from '@main/story/story-player-self-report-proposals';
import {
  runStorySubjectiveProposalExtractor,
  type StorySubjectiveProposalDraft,
} from '@main/story/story-subjective-proposal-extractor';
import {
  applyStorySubjectiveProposalQualityPolicy,
  createEmptyStorySubjectiveProposalQualitySummary,
} from '@main/story/story-subjective-proposal-quality-policy';
import { normalizeStorySubjectiveProposalDrafts } from '@main/story/story-subjective-draft-normalization';
import { extractStoryStateDelta } from '@main/story/story-state-delta-extractor';
import {
  createInitialStoryMechanicsState,
  storyMechanicsStateSchema,
  type StoryMechanicsState,
} from '@shared/story-state';
import { storySubjectiveValueSchema, type StorySubjectiveSource } from '@shared/story-subjective';
import { readCurrentThoughtLifecycle } from '@main/story/story-current-thought-lifecycle';
import { z } from 'zod';

export type StoryRuntimeEventEmitter = (event: ConversationStreamEvent) => void;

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

export type StoryRuntimeContextDependencies = {
  readonly memoryExtractionPolicy?: MemoryExtractionPolicy;
  readonly storyCanonSemanticRetriever?: StoryCanonSemanticRetriever;
  readonly tokenizerRuntime?: TokenizerRuntime;
  readonly traceMode?: 'production' | 'development';
};

type StoryRuntimeJournal = Pick<JournalService, 'record'> & Partial<Pick<JournalService, 'list'>>;

type StoryResponsePlan = {
  readonly modelSelection: NonNullable<Awaited<ReturnType<typeof resolveRuntimeChatModel>>>;
};

type RuntimeSubjectiveProposalDraft = StorySubjectiveProposalDraft & {
  readonly source?: StorySubjectiveSource;
};

const generatedStoryChoiceSchema = z.object({
  label: z.string().trim().min(1).max(120),
  actionText: z.string().trim().min(1).max(1200),
  tags: z.array(z.string().trim().min(1).max(80)).max(12).default([]),
  risk: z.string().trim().max(240).nullable().default(null),
  tone: z.string().trim().max(160).nullable().default(null),
  mechanicHooks: z.unknown().default({}),
  rationale: z.string().trim().max(1200).nullable().default(null),
});

const generatedStoryChoicesEnvelopeSchema = z.object({
  choices: z.array(generatedStoryChoiceSchema).min(1).max(6),
});

export function createStoryRuntimeService(
  repositories: Repositories,
  adapterRegistry: ProviderAdapterRegistry,
  journal?: StoryRuntimeJournal,
  contextDependencies: StoryRuntimeContextDependencies = {},
): StoryRuntimeService {
  return {
    async applySubjectiveProposal(input) {
      const parsed = ipcContracts['storyRuntime:applySubjectiveProposal'].input.parse(input);
      const { project, session } = await loadStorySceneContext(repositories, {
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
      });
      const proposal = await repositories.storySubjective.applyProposalAndUpdateAssistantMetadata({
        projectId: project.id,
        sessionId: session.id,
        proposalId: parsed.proposalId,
      });
      const state = await loadAppliedSubjectiveState(repositories, proposal);
      const assistantMessage = await loadSubjectiveProposalAssistantMessage(repositories, proposal);

      return {
        assistantMessage: assistantMessage === null ? null : mapMessage(assistantMessage),
        proposal: mapStorySubjectiveProposal(proposal),
        state: mapStorySubjectiveState(state),
      };
    },

    async approveSubjectiveProposal(input) {
      const parsed = ipcContracts['storyRuntime:approveSubjectiveProposal'].input.parse(input);
      const { project, session } = await loadStorySceneContext(repositories, {
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
      });
      const proposal = await repositories.storySubjective.resolveProposalAndUpdateAssistantMetadata(
        {
          projectId: project.id,
          sessionId: session.id,
          proposalId: parsed.proposalId,
          status: 'approved',
        },
      );
      const assistantMessage = await loadSubjectiveProposalAssistantMessage(repositories, proposal);

      return {
        assistantMessage: assistantMessage === null ? null : mapMessage(assistantMessage),
        proposal: mapStorySubjectiveProposal(proposal),
        state: null,
      };
    },

    async generateChoices(input) {
      const parsed = ipcContracts['storyRuntime:generateChoices'].input.parse(input);
      const { project, session } = await loadPreparedStoryScene(repositories, {
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
      });
      const assistantMessage = await repositories.messages.getMessage(parsed.assistantMessageId);

      if (
        assistantMessage === null ||
        assistantMessage.project_id !== project.id ||
        assistantMessage.session_id !== session.id
      ) {
        throw new RangeError('Сообщение ассистента недоступно.');
      }

      if (assistantMessage.role !== 'assistant' || assistantMessage.status !== 'complete') {
        throw new RangeError('Варианты можно генерировать только для завершенного ответа.');
      }

      const recentMessages = await repositories.messages.listRecentMessages(session.id, 100);

      if (recentMessages.some((message) => message.order_index > assistantMessage.order_index)) {
        throw new RangeError('Варианты можно генерировать только для последнего ответа нарратора.');
      }

      const responsePlan = await resolveStoryResponsePlan(repositories, project, session);
      const { provider, chatModel } = responsePlan.modelSelection;
      const adapter = adapterRegistry.get(provider.kind);
      const providerSettings = decodeJson<JsonValue>(provider.settings_json);
      const preparedSceneContext = validatePreparedStoryScene({ project, session });
      const storyEntities = await loadProjectStoryEntities(repositories, project);
      const storyEntityRefs = mapStoryEntityRefs(storyEntities);
      validatePreparedStorySceneEntityRefs({
        sceneSetup: preparedSceneContext.sceneSetup,
        storyEntityRefs,
      });
      const stateSnapshot = await loadOrCreateCurrentStoryStateSnapshot({
        repositories,
        project,
        session,
        stateContext: preparedSceneContext,
      });
      const state = storyMechanicsStateSchema.parse(stateSnapshot.state_json);
      const tokenizerRuntime =
        contextDependencies.tokenizerRuntime ?? createEstimatedTokenizerRuntime();
      const tokenizerProfile = resolveTokenizerProfile(chatModel);
      const storyCanonContext = await buildStoryCanonContext({
        repositories,
        project,
        session,
        entities: storyEntities,
        semanticQuery: buildChoiceStoryCanonSemanticQuery(recentMessages, assistantMessage),
        ...(contextDependencies.storyCanonSemanticRetriever === undefined
          ? {}
          : { semanticRetriever: contextDependencies.storyCanonSemanticRetriever }),
      });
      const choicePromptMessage = {
        role: 'user',
        content: buildStoryChoiceGenerationPrompt({
          assistantMessage,
          choiceCount: preparedSceneContext.projectSettings.choicesPerTurn,
        }),
      } as const satisfies ProviderChatMessage;
      const context = await assembleStoryRuntimeContextWithReport({
        project,
        session,
        recentMessages: recentMessages.slice(-50),
        selectedModelContextWindow: chatModel.context_window,
        tokenizerRuntime,
        tokenizerProfile,
        state,
        storyEntityRefs,
        storyCanonContextMessage: storyCanonContext.message,
        transientInstructionMessage: choicePromptMessage,
      });
      const rawText = await collectProviderText({
        adapter,
        providerId: provider.id,
        model: chatModel.provider_model_id,
        settings: providerSettings,
        messages: context.messages,
      });
      const choices = parseGeneratedStoryChoices(rawText, {
        choiceCount: preparedSceneContext.projectSettings.choicesPerTurn,
      });
      const createdAt = nowIso();
      const choiceDtos = choices.map((choice) => ({
        id: createId(),
        label: choice.label,
        actionText: choice.actionText,
        tags: choice.tags,
        risk: choice.risk,
        tone: choice.tone,
        mechanicHooks: normalizeChoiceMechanicHooks(choice.mechanicHooks),
        rationale: choice.rationale,
        createdAt,
      }));
      const metadata = readMessageMetadata(assistantMessage);
      const updatedAssistant = await repositories.messages.updateMessage({
        id: assistantMessage.id,
        metadata: mergeStoryChoicesMetadata(metadata, {
          sourceAssistantMessageId: assistantMessage.id,
          stateSnapshotId: resolveChoiceStateSnapshotId(metadata) ?? stateSnapshot.id,
          generatedAt: createdAt,
          rawText,
          choices: choiceDtos,
        }),
      });

      return {
        assistantMessage: mapMessage(updatedAssistant),
        choices: choiceDtos,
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
      const { project, session } = await loadStorySceneContext(repositories, {
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
      });
      const proposal = await repositories.storySubjective.resolveProposalAndUpdateAssistantMetadata(
        {
          projectId: project.id,
          sessionId: session.id,
          proposalId: parsed.proposalId,
          status: 'rejected',
        },
      );
      const assistantMessage = await loadSubjectiveProposalAssistantMessage(repositories, proposal);

      return {
        assistantMessage: assistantMessage === null ? null : mapMessage(assistantMessage),
        proposal: mapStorySubjectiveProposal(proposal),
        state: null,
      };
    },

    async listPendingSubjectiveProposals(input) {
      const parsed = ipcContracts['storyRuntime:listPendingSubjectiveProposals'].input.parse(input);
      const { project, session } = await loadStorySceneContext(repositories, {
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
      });
      const proposals = await repositories.storySubjective.listPendingProposals({
        projectId: project.id,
        sessionId: session.id,
      });

      if (proposals.length === 0) {
        return [];
      }

      const currentStates = await repositories.storySubjective.listStatesForHolders({
        projectId: project.id,
        sessionId: session.id,
        holderEntityIds: [...new Set(proposals.map((proposal) => proposal.holder_entity_id))],
      });

      return proposals.map((proposal) =>
        mapStorySubjectiveProposalWithApplyHint(
          proposal,
          currentStates.some((state) => isSubjectiveStateForProposal(state, proposal))
            ? 'overwrite'
            : 'create',
        ),
      );
    },

    async sendTurn(input, emit) {
      const parsed = ipcContracts['storyRuntime:sendTurn'].input.parse(input);
      const { project, session } = await loadPreparedStoryScene(repositories, {
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
      });
      const preparedSceneContext = validatePreparedStoryScene({ project, session });
      const storyEntities = await loadProjectStoryEntities(repositories, project);
      const storyEntityRefs = mapStoryEntityRefs(storyEntities);
      validatePreparedStorySceneEntityRefs({
        sceneSetup: preparedSceneContext.sceneSetup,
        storyEntityRefs,
      });
      const responsePlan = await resolveStoryResponsePlan(repositories, project, session);
      const tokenizerRuntime =
        contextDependencies.tokenizerRuntime ?? createEstimatedTokenizerRuntime();
      const tokenizerProfile = resolveTokenizerProfile(responsePlan.modelSelection.chatModel);
      const tokenCount = await safeCountTextWithProfile(tokenizerRuntime, {
        text: parsed.content,
        profile: tokenizerProfile,
      });
      const inputSplit = splitStoryAgenticInput(parsed.content);
      const runId = createId();
      const userMessage = await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: parsed.content,
        status: 'complete',
        metadata: {
          runId,
          story: {
            mode: 'interactive-story',
            inputSplit,
            turnKind: 'player-action',
            ...(parsed.selectedChoiceId === undefined
              ? {}
              : { selectedChoiceId: parsed.selectedChoiceId }),
          },
        },
        tokenCount: tokenCount?.tokens ?? null,
        requireStoryScenePlayable: true,
      });

      return createNarratorResponse({
        repositories,
        adapterRegistry,
        contextDependencies,
        project,
        session,
        userMessage,
        emit,
        responsePlan,
        runId,
        storyEntities,
        storyEntityRefs,
        ...(journal === undefined ? {} : { journal }),
      });
    },

    async rollbackToMessage(input, emit) {
      const parsed = ipcContracts['storyRuntime:rollbackToMessage'].input.parse(input);
      const { project, session } = await loadPreparedStoryScene(repositories, {
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
      });
      const targetMessage = await repositories.messages.getMessage(parsed.targetUserMessageId);

      if (
        targetMessage === null ||
        targetMessage.project_id !== project.id ||
        targetMessage.session_id !== session.id
      ) {
        throw new RangeError('Сообщение отката недоступно.');
      }

      if (targetMessage.role !== 'user' || targetMessage.status !== 'complete') {
        throw new RangeError('Откат возможен только к сообщению пользователя.');
      }

      const responsePlan = await resolveStoryResponsePlan(repositories, project, session);
      const tokenizerRuntime =
        contextDependencies.tokenizerRuntime ?? createEstimatedTokenizerRuntime();
      const tokenizerProfile = resolveTokenizerProfile(responsePlan.modelSelection.chatModel);
      const tokenCount = await safeCountTextWithProfile(tokenizerRuntime, {
        text: parsed.content,
        profile: tokenizerProfile,
      });
      const updatedUserMessage = await repositories.messages.updateMessageContent({
        id: targetMessage.id,
        sessionId: session.id,
        content: parsed.content,
        tokenCount: tokenCount?.tokens ?? null,
      });

      if (updatedUserMessage === null) {
        throw new RangeError('Сообщение отката недоступно.');
      }

      await repositories.messages.deleteMessagesAfter({
        sessionId: session.id,
        messageId: updatedUserMessage.id,
      });

      return createNarratorResponse({
        repositories,
        adapterRegistry,
        contextDependencies,
        project,
        session,
        userMessage: updatedUserMessage,
        emit,
        responsePlan,
        ...(journal === undefined ? {} : { journal }),
      });
    },

    async regenerateAssistantMessage(input, emit) {
      const parsed = ipcContracts['storyRuntime:regenerateAssistantMessage'].input.parse(input);
      const { project, session } = await loadPreparedStoryScene(repositories, {
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
      });
      const assistantMessage = await repositories.messages.getMessage(parsed.assistantMessageId);

      if (
        assistantMessage === null ||
        assistantMessage.project_id !== project.id ||
        assistantMessage.session_id !== session.id
      ) {
        throw new RangeError('Сообщение ассистента недоступно.');
      }

      if (assistantMessage.role !== 'assistant' || assistantMessage.status === 'streaming') {
        throw new RangeError('Перегенерация доступна только для ответа ассистента.');
      }

      const userMessage = await repositories.messages.findNearestCompleteUserBefore({
        sessionId: session.id,
        orderIndex: assistantMessage.order_index,
      });

      if (userMessage === null) {
        throw new RangeError('Для перегенерации не найдено сообщение пользователя.');
      }

      const responsePlan = await resolveStoryResponsePlan(repositories, project, session);

      await repositories.messages.deleteMessagesAfter({
        sessionId: session.id,
        messageId: userMessage.id,
      });

      return createNarratorResponse({
        repositories,
        adapterRegistry,
        contextDependencies,
        project,
        session,
        userMessage,
        emit,
        responsePlan,
        ...(journal === undefined ? {} : { journal }),
        ...(parsed.instructions === undefined || parsed.instructions.length === 0
          ? {}
          : { transientInstruction: parsed.instructions }),
      });
    },
  };
}

async function createNarratorResponse(input: {
  readonly repositories: Repositories;
  readonly adapterRegistry: ProviderAdapterRegistry;
  readonly contextDependencies: StoryRuntimeContextDependencies;
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly userMessage: MessageRow;
  readonly emit: StoryRuntimeEventEmitter;
  readonly responsePlan?: StoryResponsePlan;
  readonly runId?: string;
  readonly journal?: StoryRuntimeJournal;
  readonly transientInstruction?: string;
  readonly storyEntities?: readonly StoryEntityRow[];
  readonly storyEntityRefs?: readonly StoryRuntimeEntityRef[];
}): Promise<IpcResponse<'storyRuntime:sendTurn'>> {
  const responsePlan =
    input.responsePlan ??
    (await resolveStoryResponsePlan(input.repositories, input.project, input.session));
  const { provider, chatModel } = responsePlan.modelSelection;
  const runId = input.runId ?? createId();
  const preparedSceneContext = validatePreparedStoryScene({
    project: input.project,
    session: input.session,
  });
  const inputSplit = splitStoryAgenticInput(input.userMessage.content);
  const agenticActors = readStoryAgenticActors(preparedSceneContext.sceneSetup);
  const isAgenticRuntime = hasStoryAgenticActors(preparedSceneContext.sceneSetup);
  const runtimeUserMessage = isAgenticRuntime
    ? ({
        ...input.userMessage,
        content: inputSplit.playerAction,
      } satisfies MessageRow)
    : input.userMessage;
  const stateBeforeSnapshot = await loadOrCreateCurrentStoryStateSnapshot({
    repositories: input.repositories,
    project: input.project,
    session: input.session,
    stateContext: preparedSceneContext,
  });
  const stateBefore = storyMechanicsStateSchema.parse(stateBeforeSnapshot.state_json);
  const assistantMetadata = {
    runId,
    providerId: provider.id,
    providerKind: provider.kind,
    modelId: chatModel.id,
    modelName: chatModel.display_name,
    providerModelId: chatModel.provider_model_id,
    story: { mode: 'interactive-story', turnKind: 'narrator' },
  };
  const assistantStreamingMessage =
    await input.repositories.messages.createStreamingAssistantMessage({
      projectId: input.project.id,
      sessionId: input.session.id,
      metadata: assistantMetadata,
      requireStoryScenePlayable: true,
    });
  const traceRecorder = createMessageTraceRecorder({
    mode: input.contextDependencies.traceMode ?? 'production',
    projectId: input.project.id,
    sessionId: input.session.id,
    runId,
    assistantMessageId: assistantStreamingMessage.id,
  });

  recordStoryTraceEdges(traceRecorder);
  recordStoryTraceUserInput(traceRecorder, input.userMessage);
  recordStoryTraceModelSelection(traceRecorder, {
    modelSelection: responsePlan.modelSelection,
    runId,
  });

  input.emit({
    type: 'started',
    runId,
    projectId: input.project.id,
    sessionId: input.session.id,
    userMessage: mapMessage(input.userMessage),
    assistantMessage: mapMessage(assistantStreamingMessage),
  });

  let adapter: ProviderAdapter;
  let providerMessages: ProviderChatMessage[];
  let tokenizerRuntime: TokenizerRuntime;
  let tokenizerProfile: TokenizerProfile;
  let providerSettings: JsonValue;
  let assistantMessageForRunner = assistantStreamingMessage;
  let storyEntityRefs: readonly StoryRuntimeEntityRef[];
  let agenticFrame: StoryAgenticPipelineFrame | null = null;
  let characterAgentIntents: RunStoryCharacterAgentsResult['intents'];

  try {
    adapter = input.adapterRegistry.get(provider.kind);
    const recentMessages = await input.repositories.messages.listRecentMessages(
      input.session.id,
      50,
    );
    providerSettings = decodeJson<JsonValue>(provider.settings_json);
    tokenizerRuntime =
      input.contextDependencies.tokenizerRuntime ?? createEstimatedTokenizerRuntime();
    tokenizerProfile = resolveTokenizerProfile(chatModel);
    const storyEntities =
      input.storyEntities ?? (await loadProjectStoryEntities(input.repositories, input.project));
    storyEntityRefs = input.storyEntityRefs ?? mapStoryEntityRefs(storyEntities);
    validatePreparedStorySceneEntityRefs({
      sceneSetup: preparedSceneContext.sceneSetup,
      storyEntityRefs,
    });
    const agenticPlanner = isAgenticRuntime
      ? await runStoryAgenticPlanner({
          adapter,
          providerId: provider.id,
          model: chatModel.provider_model_id,
          settings: providerSettings,
          project: input.project,
          session: input.session,
          sceneSetup: preparedSceneContext.sceneSetup,
          state: stateBefore,
          storyEntityRefs,
          inputSplit,
          actors: agenticActors,
        })
      : null;
    const sceneSetupForCharacterAgents = isAgenticRuntime
      ? {
          ...preparedSceneContext.sceneSetup,
          npcAgents: agenticActors
            .filter((actor) => actor.controller === 'ai-personal')
            .map((actor) => ({
              agentMode: 'manual' as const,
              enabled: true,
              entityId: actor.entityId,
            })),
        }
      : preparedSceneContext.sceneSetup;
    const characterAgents =
      isAgenticRuntime || preparedSceneContext.projectSettings.characterAgentsEnabled
        ? await runStoryCharacterAgents({
            repositories: input.repositories,
            adapter,
            providerId: provider.id,
            model: chatModel.provider_model_id,
            settings: providerSettings,
            project: input.project,
            session: input.session,
            userMessage: runtimeUserMessage,
            narratorAssistantMessageId: assistantStreamingMessage.id,
            turnRunId: runId,
            recentMessages: recentMessages.filter(
              (message) => message.id !== assistantStreamingMessage.id,
            ),
            sceneSetup: sceneSetupForCharacterAgents,
            state: stateBefore,
            storyEntityRefs,
          })
        : { intents: [], debugRuns: [] };
    characterAgentIntents = characterAgents.intents;
    if (agenticPlanner !== null) {
      const composer = await runStoryAgenticComposer({
        adapter,
        providerId: provider.id,
        model: chatModel.provider_model_id,
        settings: providerSettings,
        project: input.project,
        session: input.session,
        sceneSetup: preparedSceneContext.sceneSetup,
        storyEntityRefs,
        inputSplit,
        actors: agenticActors,
        planner: agenticPlanner,
        characterAgentIntents: characterAgents.intents,
      });
      agenticFrame = {
        input: inputSplit,
        actors: agenticActors,
        planner: agenticPlanner,
        composer,
      };
    }
    if (characterAgents.debugRuns.length > 0) {
      assistantMessageForRunner = await input.repositories.messages.updateMessage({
        id: assistantStreamingMessage.id,
        metadata: mergeStoryCharacterAgentsMetadata(
          readMessageMetadata(assistantStreamingMessage),
          characterAgents.debugRuns,
        ),
      });
    }
    if (agenticFrame !== null) {
      assistantMessageForRunner = await input.repositories.messages.updateMessage({
        id: assistantStreamingMessage.id,
        metadata: mergeStoryAgenticMetadata(readMessageMetadata(assistantMessageForRunner), {
          inputSplit,
          actors: agenticActors,
          planner: agenticFrame.planner,
          personalAgents: characterAgents.debugRuns,
          composer: agenticFrame.composer,
          writer: {
            status: 'pending',
            modelId: chatModel.id,
            providerModelId: chatModel.provider_model_id,
          },
        }),
      });
    }
    const storyCanonContext = await buildStoryCanonContext({
      repositories: input.repositories,
      project: input.project,
      session: input.session,
      entities: storyEntities,
      semanticQuery: buildTurnStoryCanonSemanticQuery(runtimeUserMessage),
      ...(input.contextDependencies.storyCanonSemanticRetriever === undefined
        ? {}
        : { semanticRetriever: input.contextDependencies.storyCanonSemanticRetriever }),
    });
    const agenticWriterInstructionMessage =
      agenticFrame === null
        ? null
        : ({
            role: 'user',
            content: buildStoryAgenticWriterInstruction(agenticFrame),
          } as const satisfies ProviderChatMessage);
    const transientInstructionMessage =
      input.transientInstruction === undefined && agenticWriterInstructionMessage === null
        ? null
        : ({
            role: 'user',
            content: [
              input.transientInstruction === undefined
                ? null
                : `Инструкция для перегенерации ответа: ${input.transientInstruction}`,
              agenticWriterInstructionMessage?.content,
            ]
              .filter((entry): entry is string => entry !== null && entry !== undefined)
              .join('\n\n'),
          } as const satisfies ProviderChatMessage);
    const recentMessagesForContext = isAgenticRuntime
      ? recentMessages.map((message) =>
          message.id === input.userMessage.id
            ? { ...message, content: getVisibleAgenticUserMessageContent(inputSplit) }
            : message,
        )
      : recentMessages;
    const context = await assembleStoryRuntimeContextWithReport({
      project: input.project,
      session: input.session,
      recentMessages: recentMessagesForContext,
      selectedModelContextWindow: chatModel.context_window,
      tokenizerRuntime,
      tokenizerProfile,
      state: stateBefore,
      characterAgentIntents: characterAgents.intents,
      storyEntityRefs,
      storyCanonContextMessage: storyCanonContext.message,
      ...(transientInstructionMessage === null ? {} : { transientInstructionMessage }),
    });
    providerMessages = context.messages;
    await recordStoryContextAssemblyJournal(input.journal, {
      project: input.project,
      session: input.session,
      providerId: provider.id,
      runId,
      modelSelection: responsePlan.modelSelection,
      report: context.report,
      storyCanonContext,
    });
    recordStoryTraceContextAssembly(traceRecorder, {
      modelSelection: responsePlan.modelSelection,
      report: context.report,
    });
    recordStoryTraceProviderRequest(traceRecorder, {
      messages: providerMessages,
      modelSelection: responsePlan.modelSelection,
      providerSettings,
      runId,
    });
  } catch (error) {
    const streamError = conversationErrorToStreamError(error);
    const currentAssistantMessage =
      (await input.repositories.messages.getMessage(assistantStreamingMessage.id)) ??
      assistantStreamingMessage;

    await input.repositories.messages.updateMessage({
      id: assistantStreamingMessage.id,
      content: currentAssistantMessage.content,
      status: 'error',
      metadata: {
        ...assistantMetadata,
        ...readMessageMetadata(currentAssistantMessage),
        runId,
        error: streamError,
      },
    });

    input.emit({
      type: 'failed',
      runId,
      projectId: input.project.id,
      sessionId: input.session.id,
      assistantMessageId: assistantStreamingMessage.id,
      error: streamError,
    });

    recordStoryTraceProviderError(traceRecorder, {
      error,
      partialContent: '',
      modelSelection: responsePlan.modelSelection,
      runId,
    });
    await persistTraceSafely(input.repositories, traceRecorder);

    throw error;
  }

  const result = await runProviderConversation({
    repositories: input.repositories,
    adapter,
    runId,
    userMessage: input.userMessage,
    assistantMessage: assistantMessageForRunner,
    providerInput: {
      providerId: provider.id,
      model: chatModel.provider_model_id,
      messages: providerMessages,
      settings: providerSettings,
    },
    tokenizerRuntime,
    tokenizerProfile,
    emit: input.emit,
    emitStarted: false,
    onProviderResponse: async ({ content }) => {
      recordStoryTraceProviderResponse(traceRecorder, {
        content,
        modelSelection: responsePlan.modelSelection,
        runId,
      });
      await persistTraceSafely(input.repositories, traceRecorder);
    },
    onProviderError: async ({ partialContent, streamError }) => {
      recordStoryTraceProviderError(traceRecorder, {
        error: streamError,
        partialContent,
        modelSelection: responsePlan.modelSelection,
        runId,
      });
      await persistTraceSafely(input.repositories, traceRecorder);
    },
  });
  let completedAssistantMessage =
    (await input.repositories.messages.getMessage(result.assistantMessage.id)) ??
    assistantStreamingMessage;
  if (agenticFrame !== null) {
    completedAssistantMessage = await input.repositories.messages.updateMessage({
      id: completedAssistantMessage.id,
      metadata: mergeStoryAgenticMetadata(readMessageMetadata(completedAssistantMessage), {
        inputSplit,
        actors: agenticActors,
        planner: agenticFrame.planner,
        composer: agenticFrame.composer,
        writer: {
          status: 'complete',
          modelId: chatModel.id,
          providerModelId: chatModel.provider_model_id,
          contentLength: completedAssistantMessage.content.length,
        },
      }),
    });
  }
  const assistantMessageWithSubjectiveProposals = await updateAssistantSubjectiveProposalMetadata({
    repositories: input.repositories,
    adapter,
    project: input.project,
    session: input.session,
    userMessage: runtimeUserMessage,
    assistantMessage: completedAssistantMessage,
    turnRunId: runId,
    storyEntityRefs: selectSceneStoryEntityRefs({
      sceneSetup: preparedSceneContext.sceneSetup,
      storyEntityRefs,
      agenticFrame,
    }),
    sceneSetup: preparedSceneContext.sceneSetup,
    agenticFrame,
    characterAgentIntents,
    providerId: provider.id,
    model: chatModel.provider_model_id,
    settings: providerSettings,
  });
  const assistantMessage = await updateAssistantMechanicsMetadata({
    repositories: input.repositories,
    adapter,
    project: input.project,
    session: input.session,
    userMessage: runtimeUserMessage,
    assistantMessage: assistantMessageWithSubjectiveProposals,
    stateBefore,
    stateBeforeSnapshotId: stateBeforeSnapshot.id,
    storyEntityRefs,
    providerId: provider.id,
    model: chatModel.provider_model_id,
    settings: providerSettings,
  });
  const memorySettings = parseMemorySettings(
    await input.repositories.appSettings.get('memorySettings'),
  );
  const memoryExtractionInput = {
    projectId: input.project.id,
    sessionId: input.session.id,
    runId,
    userMessageId: input.userMessage.id,
    assistantMessageId: assistantMessage.id,
    memoryEnabled:
      preparedSceneContext.projectSettings.memoryEnabled &&
      memorySettings.automaticExtractionEnabled,
    source: 'story-narrator-turn',
    candidateScopeType: 'session',
  } as const;

  void runStoryMemoryExtractionPolicySafely(
    input.contextDependencies.memoryExtractionPolicy,
    input.journal,
    memoryExtractionInput,
  );

  return {
    ...result,
    assistantMessage: mapMessage(assistantMessage),
  };
}

async function runStoryMemoryExtractionPolicySafely(
  memoryExtractionPolicy: MemoryExtractionPolicy | undefined,
  journal: StoryRuntimeJournal | undefined,
  input: Parameters<MemoryExtractionPolicy['afterAssistantCompletion']>[0],
): Promise<void> {
  if (memoryExtractionPolicy === undefined) {
    return;
  }

  try {
    await memoryExtractionPolicy.afterAssistantCompletion(input);
  } catch (error) {
    await recordJournalSafely(journal, {
      level: 'warn',
      source: 'job',
      area: 'story',
      event: 'story.memory_extraction_policy.failed',
      message: 'Memory extraction policy failed after story narrator turn.',
      projectId: input.projectId,
      sessionId: input.sessionId,
      runId: input.runId,
      details: {
        projectId: input.projectId,
        sessionId: input.sessionId,
        runId: input.runId,
        userMessageId: input.userMessageId,
        assistantMessageId: input.assistantMessageId,
        memoryEnabled: input.memoryEnabled,
      },
      error: storyErrorToJournalError(error),
    });
  }
}

async function recordStoryContextAssemblyJournal(
  journal: StoryRuntimeJournal | undefined,
  input: {
    readonly project: ProjectRow;
    readonly session: SessionRow;
    readonly providerId: string;
    readonly runId: string;
    readonly modelSelection: StoryResponsePlan['modelSelection'];
    readonly report: ChatContextAssemblyReport;
    readonly storyCanonContext: StoryCanonContext;
  },
): Promise<void> {
  await recordJournalSafely(journal, {
    level: 'info',
    source: 'main',
    area: 'story',
    event: 'story.context_assembled',
    message: 'Assembled story context for provider request.',
    projectId: input.project.id,
    sessionId: input.session.id,
    providerId: input.providerId,
    runId: input.runId,
    details: {
      modelId: input.modelSelection.chatModel.id,
      providerModelId: input.modelSelection.chatModel.provider_model_id,
      storyCanon: {
        entityCount: input.storyCanonContext.entityCount,
        eventCount: input.storyCanonContext.eventCount,
        relationCount: input.storyCanonContext.relationCount,
        included: input.storyCanonContext.message !== null,
      },
      totalInputTokens: input.report.totalInputTokens,
      segmentCount: input.report.segments.length,
      decisionCount: input.report.decisions.length,
    },
    payload: input.report,
  });
}

function recordStoryTraceEdges(recorder: MessageTraceRecorder): void {
  recorder.addEdge('userInput', 'modelSelection');
  recorder.addEdge('modelSelection', 'contextAssembly');
  recorder.addEdge('contextAssembly', 'providerRequest');
}

function recordStoryTraceUserInput(recorder: MessageTraceRecorder, userMessage: MessageRow): void {
  recorder.recordNode({
    id: 'userInput',
    kind: 'userInput',
    title: 'Story player action',
    status: 'success',
    details: {
      messageId: userMessage.id,
      contentLength: userMessage.content.length,
      orderIndex: userMessage.order_index,
    },
    payload: {
      content: userMessage.content,
    },
  });
}

function recordStoryTraceModelSelection(
  recorder: MessageTraceRecorder,
  input: {
    readonly modelSelection: StoryResponsePlan['modelSelection'];
    readonly runId: string;
  },
): void {
  const { chatModel, provider, source } = input.modelSelection;

  recorder.recordNode({
    id: 'modelSelection',
    kind: 'modelSelection',
    title: 'Story model selection',
    status: 'success',
    details: {
      providerId: provider.id,
      providerKind: provider.kind,
      modelId: chatModel.id,
      modelName: chatModel.display_name,
      providerModelId: chatModel.provider_model_id,
      modelSource: source,
      runId: input.runId,
    },
  });
}

function recordStoryTraceContextAssembly(
  recorder: MessageTraceRecorder,
  input: {
    readonly modelSelection: StoryResponsePlan['modelSelection'];
    readonly report: ChatContextAssemblyReport;
  },
): void {
  recorder.recordNode({
    id: 'contextAssembly',
    kind: 'contextAssembly',
    title: 'Story context assembly',
    status: 'success',
    details: {
      modelId: input.modelSelection.chatModel.id,
      providerModelId: input.modelSelection.chatModel.provider_model_id,
      totalInputTokens: input.report.totalInputTokens,
      inputBudget: input.report.inputBudget,
      tokenizerSource: input.report.source,
      segmentCount: input.report.segments.length,
      decisionCount: input.report.decisions.length,
      storyCanonIncluded: input.report.segments.some(
        (segment) => segment.id === 'storyCanon' && segment.included,
      ),
    },
    payload: input.report,
  });
}

function recordStoryTraceProviderRequest(
  recorder: MessageTraceRecorder,
  input: {
    readonly messages: readonly ProviderChatMessage[];
    readonly modelSelection: StoryResponsePlan['modelSelection'];
    readonly providerSettings: JsonValue;
    readonly runId: string;
  },
): void {
  const { chatModel, provider, source } = input.modelSelection;

  recorder.recordNode({
    id: 'providerRequest',
    kind: 'providerRequest',
    title: 'Story provider request',
    status: 'success',
    details: {
      providerId: provider.id,
      providerKind: provider.kind,
      modelId: chatModel.id,
      modelName: chatModel.display_name,
      providerModelId: chatModel.provider_model_id,
      modelSource: source,
      messageCount: input.messages.length,
      storyCanonRedacted: input.messages.some(isStoryCanonProviderMessage),
      runId: input.runId,
    },
    payload: {
      providerId: provider.id,
      providerKind: provider.kind,
      modelId: chatModel.id,
      modelName: chatModel.display_name,
      providerModelId: chatModel.provider_model_id,
      model: chatModel.provider_model_id,
      runId: input.runId,
      messages: redactStoryCanonProviderMessagesForTrace(input.messages),
      settings: redactProviderSettingsForTrace(input.providerSettings),
    },
  });
}

function recordStoryTraceProviderResponse(
  recorder: MessageTraceRecorder,
  input: {
    readonly content: string;
    readonly modelSelection: StoryResponsePlan['modelSelection'];
    readonly runId: string;
  },
): void {
  recorder.addEdge('providerRequest', 'providerResponse');
  recorder.recordNode({
    id: 'providerResponse',
    kind: 'providerResponse',
    title: 'Story provider response',
    status: 'success',
    details: {
      providerId: input.modelSelection.provider.id,
      providerKind: input.modelSelection.provider.kind,
      modelId: input.modelSelection.chatModel.id,
      modelName: input.modelSelection.chatModel.display_name,
      providerModelId: input.modelSelection.chatModel.provider_model_id,
      modelSource: input.modelSelection.source,
      contentLength: input.content.length,
      runId: input.runId,
    },
    payload: {
      content: input.content,
    },
  });
}

function recordStoryTraceProviderError(
  recorder: MessageTraceRecorder,
  input: {
    readonly error: unknown;
    readonly partialContent: string;
    readonly modelSelection: StoryResponsePlan['modelSelection'];
    readonly runId: string;
  },
): void {
  recorder.addEdge('providerRequest', 'providerError');
  recorder.recordNode({
    id: 'providerError',
    kind: 'providerError',
    title: 'Story provider error',
    status: 'error',
    details: {
      message: formatErrorMessage(input.error),
      providerId: input.modelSelection.provider.id,
      providerKind: input.modelSelection.provider.kind,
      modelId: input.modelSelection.chatModel.id,
      modelName: input.modelSelection.chatModel.display_name,
      providerModelId: input.modelSelection.chatModel.provider_model_id,
      modelSource: input.modelSelection.source,
      partialContentLength: input.partialContent.length,
      runId: input.runId,
    },
    payload: {
      partialContent: input.partialContent,
    },
  });
}

function redactStoryCanonProviderMessagesForTrace(
  messages: readonly ProviderChatMessage[],
): ProviderChatMessage[] {
  return messages.map((message) =>
    isStoryCanonProviderMessage(message)
      ? { ...message, content: '[redacted:story-canon]' }
      : message,
  );
}

function isStoryCanonProviderMessage(message: ProviderChatMessage): boolean {
  return message.role === 'system' && message.content.startsWith('Story canon context:');
}

async function persistTraceSafely(
  repositories: Repositories,
  recorder: MessageTraceRecorder,
): Promise<void> {
  const graph = recorder.graph();

  if (graph === null) {
    return;
  }

  try {
    await repositories.messageTraces.upsertTrace({
      projectId: graph.projectId,
      sessionId: graph.sessionId,
      assistantMessageId: graph.assistantMessageId,
      runId: graph.runId,
      graph: traceGraphToJson(graph),
    });
  } catch {
    // Trace persistence is diagnostic-only and must never affect story runtime behavior.
  }
}

async function recordJournalSafely(
  journal: StoryRuntimeJournal | undefined,
  input: Parameters<StoryRuntimeJournal['record']>[0],
): Promise<void> {
  try {
    await journal?.record(input);
  } catch {
    // Journal writes are diagnostic-only.
  }
}

async function collectProviderText(input: {
  readonly adapter: ProviderAdapter;
  readonly providerId: string;
  readonly model: string;
  readonly messages: readonly ProviderChatMessage[];
  readonly settings: JsonValue;
}): Promise<string> {
  const completion = await input.adapter.completeChat({
    providerId: input.providerId,
    model: input.model,
    messages: input.messages,
    settings: input.settings,
    signal: new AbortController().signal,
  });

  return completion.content;
}

function buildStoryChoiceGenerationPrompt(input: {
  readonly assistantMessage: MessageRow;
  readonly choiceCount: number;
}): string {
  const choiceCount = normalizeChoiceCount(input.choiceCount);

  return [
    'Сгенерируй варианты следующего действия игрока для интерактивной истории.',
    'Это отдельный служебный запрос: не продолжай прозу, не пересказывай сцену, не добавляй mechanics/debug в видимый текст.',
    `Верни строго JSON без markdown, формат: {"choices":[{"label":"...","actionText":"...","tags":["..."],"risk":null,"tone":"...","mechanicHooks":{},"rationale":"..."}]}.`,
    `Нужно ${choiceCount} вариантов. Варианты должны быть короткими, применимыми как действие игрока, и не детерминировать исход сцены.`,
    `sourceAssistantMessageId: ${input.assistantMessage.id}`,
    '',
    'Narrator prose:',
    input.assistantMessage.content,
  ].join('\n');
}

function parseGeneratedStoryChoices(
  rawText: string,
  input: { readonly choiceCount: number },
): z.output<typeof generatedStoryChoiceSchema>[] {
  const json = parseJsonObjectFromProviderText(rawText);
  const parsed = generatedStoryChoicesEnvelopeSchema.parse(json);
  const choiceCount = normalizeChoiceCount(input.choiceCount);

  return parsed.choices.slice(0, choiceCount);
}

function parseJsonObjectFromProviderText(rawText: string): unknown {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/iu)?.[1]?.trim();
  const firstBraceIndex = trimmed.indexOf('{');
  const lastBraceIndex = trimmed.lastIndexOf('}');
  const braced =
    firstBraceIndex >= 0 && lastBraceIndex > firstBraceIndex
      ? trimmed.slice(firstBraceIndex, lastBraceIndex + 1)
      : undefined;
  const candidates = [fenced, trimmed, braced].filter(
    (candidate): candidate is string => candidate !== undefined && candidate.length > 0,
  );

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      // Try the next extraction strategy.
    }
  }

  throw new RangeError('Модель не вернула корректный JSON с вариантами действий.');
}

function normalizeChoiceCount(value: number): number {
  if (!Number.isFinite(value)) {
    return 3;
  }

  return Math.min(Math.max(Math.floor(value), 1), 4);
}

function normalizeChoiceMechanicHooks(value: unknown): JsonValue {
  const parsed = jsonValueSchema.safeParse(value);

  return parsed.success ? parsed.data : {};
}

function mergeStoryChoicesMetadata(
  metadata: Record<string, unknown>,
  choices: Record<string, unknown>,
): Record<string, unknown> {
  const story = isRecord(metadata.story) ? metadata.story : {};

  return {
    ...metadata,
    story: {
      ...story,
      choices,
    },
  };
}

function mergeStoryCharacterAgentsMetadata(
  metadata: Record<string, unknown>,
  runs: readonly StoryCharacterAgentRunDebug[],
): Record<string, unknown> {
  const story = isRecord(metadata.story) ? metadata.story : {};

  return {
    ...metadata,
    story: {
      ...story,
      characterAgents: { runs },
    },
  };
}

function mergeStoryAgenticMetadata(
  metadata: Record<string, unknown>,
  agentic: Record<string, unknown>,
): Record<string, unknown> {
  const story = isRecord(metadata.story) ? metadata.story : {};
  const currentAgentic = isRecord(story.agentic) ? story.agentic : {};

  return {
    ...metadata,
    story: {
      ...story,
      agentic: {
        ...currentAgentic,
        ...agentic,
      },
    },
  };
}

function resolveChoiceStateSnapshotId(metadata: Record<string, unknown>): string | null {
  if (!isRecord(metadata.story) || !isRecord(metadata.story.mechanics)) {
    return null;
  }

  const stateAfterSnapshotId = metadata.story.mechanics.stateAfterSnapshotId;

  return typeof stateAfterSnapshotId === 'string' && stateAfterSnapshotId.length > 0
    ? stateAfterSnapshotId
    : null;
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

async function loadOrCreateCurrentStoryStateSnapshot(input: {
  readonly repositories: Repositories;
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly stateContext: {
    readonly projectSettings: ReturnType<typeof validatePreparedStoryScene>['projectSettings'];
    readonly sceneSetup: ReturnType<typeof validatePreparedStoryScene>['sceneSetup'];
  };
}) {
  const currentSnapshot = await input.repositories.storyState.getCurrentSnapshot({
    projectId: input.project.id,
    sessionId: input.session.id,
  });

  if (currentSnapshot !== null) {
    return currentSnapshot;
  }

  return input.repositories.storyState.getOrCreateInitialSnapshot({
    projectId: input.project.id,
    sessionId: input.session.id,
    projectSettings: input.stateContext.projectSettings,
    sceneSetup: input.stateContext.sceneSetup,
  });
}

async function loadProjectStoryEntities(
  repositories: Repositories,
  project: ProjectRow,
): Promise<StoryEntityRow[]> {
  return repositories.storyCodex.listEntities({ projectId: project.id });
}

function mapStoryEntityRefs(rows: readonly StoryEntityRow[]): StoryRuntimeEntityRef[] {
  return rows.map(mapStoryEntityRef);
}

function mapStoryEntityRef(row: StoryEntityRow): StoryRuntimeEntityRef {
  const refSlug = row.ref_slug.trim();

  if (refSlug.length === 0) {
    throw new RangeError(`Story entity is missing ref_slug: ${row.id}.`);
  }

  return {
    id: row.id,
    kindId: row.kind_id,
    label: row.label,
    refSlug,
  };
}

async function loadSubjectiveProposalAssistantMessage(
  repositories: Repositories,
  proposal: StorySubjectiveProposalRow,
): Promise<MessageRow | null> {
  if (proposal.assistant_message_id === null) {
    return null;
  }

  const assistantMessage = await repositories.messages.getMessage(proposal.assistant_message_id);

  if (
    assistantMessage === null ||
    assistantMessage.project_id !== proposal.project_id ||
    assistantMessage.session_id !== proposal.session_id ||
    assistantMessage.role !== 'assistant'
  ) {
    throw new RangeError('Сообщение ассистента для subjective proposal недоступно.');
  }

  return assistantMessage;
}

async function loadAppliedSubjectiveState(
  repositories: Repositories,
  proposal: StorySubjectiveProposalRow,
): Promise<StorySubjectiveStateRow> {
  const states = await repositories.storySubjective.listStatesForHolders({
    projectId: proposal.project_id,
    sessionId: proposal.session_id,
    holderEntityIds: [proposal.holder_entity_id],
  });
  const state = states.find((candidate) => isSubjectiveStateForProposal(candidate, proposal));

  if (state === undefined) {
    throw new RangeError('Applied subjective state is unavailable.');
  }

  return state;
}

function isSubjectiveStateForProposal(
  state: StorySubjectiveStateRow,
  proposal: StorySubjectiveProposalRow,
): boolean {
  return (
    state.project_id === proposal.project_id &&
    state.session_id === proposal.session_id &&
    state.holder_entity_id === proposal.holder_entity_id &&
    state.target_entity_id === proposal.target_entity_id &&
    state.kind === proposal.kind &&
    state.state_key === proposal.state_key
  );
}

function mapStorySubjectiveProposal(
  row: StorySubjectiveProposalRow,
): IpcResponse<'storyRuntime:applySubjectiveProposal'>['proposal'] {
  return {
    id: row.id,
    projectId: row.project_id,
    sessionId: row.session_id,
    holderEntityId: row.holder_entity_id,
    targetEntityId: row.target_entity_id,
    kind: row.kind,
    stateKey: row.state_key,
    proposedValue: storySubjectiveValueSchema.parse(row.proposed_value_json),
    sourceMessageId: row.source_message_id,
    turnRunId: row.turn_run_id,
    userMessageId: row.user_message_id,
    assistantMessageId: row.assistant_message_id,
    source: row.source,
    rationale: row.rationale,
    status: row.status,
    createdAt: mapStoryRuntimeTimestamp(row.created_at),
    resolvedAt: mapNullableStoryRuntimeTimestamp(row.resolved_at),
  };
}

function mapStorySubjectiveProposalWithApplyHint(
  row: StorySubjectiveProposalRow,
  effect: NonNullable<
    IpcResponse<'storyRuntime:listPendingSubjectiveProposals'>[number]['applyHint']
  >['effect'],
): IpcResponse<'storyRuntime:listPendingSubjectiveProposals'>[number] {
  return {
    ...mapStorySubjectiveProposal(row),
    applyHint: { effect },
  };
}

function mapStorySubjectiveState(
  row: StorySubjectiveStateRow,
): NonNullable<IpcResponse<'storyRuntime:applySubjectiveProposal'>['state']> {
  return {
    id: row.id,
    projectId: row.project_id,
    sessionId: row.session_id,
    holderEntityId: row.holder_entity_id,
    targetEntityId: row.target_entity_id,
    kind: row.kind,
    stateKey: row.state_key,
    value: storySubjectiveValueSchema.parse(row.value_json),
    sourceMessageId: row.source_message_id,
    source: row.source,
    createdAt: mapStoryRuntimeTimestamp(row.created_at),
    updatedAt: mapStoryRuntimeTimestamp(row.updated_at),
  };
}

function mapStoryRuntimeTimestamp(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

function mapNullableStoryRuntimeTimestamp(value: Date | string | null): string | null {
  return value === null ? null : mapStoryRuntimeTimestamp(value);
}

function isStoryEntityReferenceRuntimeError(error: unknown): boolean {
  return (
    error instanceof RangeError &&
    /story entity/i.test(error.message) &&
    (/\bref_slug\b/i.test(error.message) || /\bid\b/i.test(error.message))
  );
}

async function loadCurrentOrInitialStoryStatePreview(input: {
  readonly repositories: Repositories;
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly stateContext: {
    readonly projectSettings: ReturnType<typeof validatePreparedStoryScene>['projectSettings'];
    readonly sceneSetup: ReturnType<typeof validatePreparedStoryScene>['sceneSetup'];
  };
}): Promise<StoryMechanicsState> {
  const currentSnapshot = await input.repositories.storyState.getCurrentSnapshot({
    projectId: input.project.id,
    sessionId: input.session.id,
  });

  if (currentSnapshot !== null) {
    return storyMechanicsStateSchema.parse(currentSnapshot.state_json);
  }

  return createInitialStoryMechanicsState({
    projectSettings: input.stateContext.projectSettings,
    sceneSetup: input.stateContext.sceneSetup,
  });
}

async function updateAssistantSubjectiveProposalMetadata(input: {
  readonly repositories: Repositories;
  readonly adapter: ProviderAdapter;
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly userMessage: MessageRow;
  readonly assistantMessage: MessageRow;
  readonly turnRunId: string;
  readonly storyEntityRefs: readonly StoryRuntimeEntityRef[];
  readonly sceneSetup: ReturnType<typeof validatePreparedStoryScene>['sceneSetup'];
  readonly agenticFrame: StoryAgenticPipelineFrame | null;
  readonly characterAgentIntents: RunStoryCharacterAgentsResult['intents'];
  readonly providerId: string;
  readonly model: string;
  readonly settings: JsonValue;
}): Promise<MessageRow> {
  let subjectiveProposalQuality = createEmptyStorySubjectiveProposalQualitySummary();

  if (input.agenticFrame === null) {
    return input.repositories.messages.updateMessage({
      id: input.assistantMessage.id,
      metadata: mergeStorySubjectiveProposalsMetadata(readMessageMetadata(input.assistantMessage), {
        status: 'skipped',
        items: [],
        quality: subjectiveProposalQuality,
      }),
    });
  }

  try {
    const holderEntityIds = collectAgenticHolderEntityIds(input.agenticFrame);
    const presentEntityIds = collectAgenticPresentEntityIds({
      frame: input.agenticFrame,
      sceneSetup: input.sceneSetup,
    });
    const subjectiveRowHolderEntityIds = collectAgenticSubjectiveRowHolderEntityIds({
      holderEntityIds,
      presentEntityIds,
    });
    const currentSubjectiveRows = await input.repositories.storySubjective.listStatesForHolders({
      projectId: input.project.id,
      sessionId: input.session.id,
      holderEntityIds: subjectiveRowHolderEntityIds,
    });
    const extractorSubjectiveRows = filterStorySubjectiveRowsForHolders(
      currentSubjectiveRows,
      holderEntityIds,
    );
    const playerSelfReportDrafts = normalizeStorySubjectiveProposalDrafts(
      await runStoryPlayerSelfReportProposalExtractor({
        adapter: input.adapter,
        providerId: input.providerId,
        model: input.model,
        settings: input.settings,
        projectId: input.project.id,
        sessionId: input.session.id,
        storyEntityRefs: input.storyEntityRefs,
        frame: input.agenticFrame,
      }),
    );
    const signalDrafts = normalizeStorySubjectiveProposalDrafts(
      createPsycheSignalProposalDrafts({
        characterAgentIntents: input.characterAgentIntents,
        storyEntityRefs: input.storyEntityRefs,
        holderEntityIds,
      }),
    );
    const imageIntentDrafts = normalizeStorySubjectiveProposalDrafts(
      createImageIntentProposalDrafts({
        characterAgentIntents: input.characterAgentIntents,
        storyEntityRefs: input.storyEntityRefs,
        holderEntityIds,
        presentEntityIds,
      }),
    );
    const imagePoiseDrafts = normalizeStorySubjectiveProposalDrafts(
      createImagePoiseProposalDrafts({
        characterAgentIntents: input.characterAgentIntents,
        storyEntityRefs: input.storyEntityRefs,
        holderEntityIds,
        presentEntityIds,
        currentSubjectiveRows,
      }),
    );
    const deterministicDrafts = dedupeStorySubjectiveProposalDrafts([
      ...playerSelfReportDrafts,
      ...signalDrafts,
      ...imageIntentDrafts,
      ...imagePoiseDrafts,
    ]);
    subjectiveProposalQuality =
      applyStorySubjectiveProposalQualityPolicy(deterministicDrafts).quality;
    const extractorDrafts = normalizeStorySubjectiveProposalDrafts(
      await runStorySubjectiveProposalExtractor({
        adapter: input.adapter,
        providerId: input.providerId,
        model: input.model,
        settings: input.settings,
        projectId: input.project.id,
        sessionId: input.session.id,
        storyEntityRefs: input.storyEntityRefs,
        presentEntityIds,
        frame: input.agenticFrame,
        characterAgentIntents: input.characterAgentIntents,
        finalAssistantText: input.assistantMessage.content,
        currentSubjectiveRows: extractorSubjectiveRows,
      }),
    );
    const drafts: RuntimeSubjectiveProposalDraft[] = [
      ...deterministicDrafts,
      ...dedupeExtractorDraftsAgainstStorySubjectiveProposalDrafts(
        extractorDrafts,
        deterministicDrafts,
      ),
    ];
    const policyResult = applyStorySubjectiveProposalQualityPolicy(drafts);
    subjectiveProposalQuality = policyResult.quality;
    const qualityDrafts = policyResult.drafts as RuntimeSubjectiveProposalDraft[];

    const result = await input.repositories.storySubjective.createProposalsForAssistantMessage({
      projectId: input.project.id,
      sessionId: input.session.id,
      assistantMessageId: input.assistantMessage.id,
      proposals: qualityDrafts.map((draft) => ({
        holderEntityId: draft.holderEntityId,
        targetEntityId: draft.targetEntityId,
        kind: draft.kind,
        stateKey: draft.stateKey,
        proposedValue: draft.proposedValue,
        turnRunId: input.turnRunId,
        userMessageId: input.userMessage.id,
        assistantMessageId: input.assistantMessage.id,
        source: draft.source ?? 'extractor',
        rationale: draft.rationale,
      })),
      buildAssistantMetadata: (proposals) =>
        mergeStorySubjectiveProposalsMetadata(readMessageMetadata(input.assistantMessage), {
          status: 'ok',
          items: proposals.map(toSubjectiveProposalMetadataItem),
          quality: subjectiveProposalQuality,
        }),
    });

    return result.assistantMessage;
  } catch {
    return input.repositories.messages.updateMessage({
      id: input.assistantMessage.id,
      metadata: mergeStorySubjectiveProposalsMetadata(readMessageMetadata(input.assistantMessage), {
        status: 'error',
        items: [],
        error: 'Subjective proposal extraction failed.',
        quality: subjectiveProposalQuality,
      }),
    });
  }
}

function collectAgenticHolderEntityIds(frame: StoryAgenticPipelineFrame): string[] {
  return [...new Set(frame.actors.map((actor) => actor.entityId))];
}

function collectAgenticSubjectiveRowHolderEntityIds(input: {
  readonly holderEntityIds: readonly string[];
  readonly presentEntityIds: readonly string[];
}): string[] {
  return [...new Set([...input.holderEntityIds, ...input.presentEntityIds])];
}

function filterStorySubjectiveRowsForHolders(
  rows: readonly StorySubjectiveStateRow[],
  holderEntityIds: readonly string[],
): StorySubjectiveStateRow[] {
  const allowedHolderEntityIds = new Set(holderEntityIds);

  return rows.filter((row) => allowedHolderEntityIds.has(row.holder_entity_id));
}

function collectAgenticPresentEntityIds(input: {
  readonly frame: StoryAgenticPipelineFrame;
  readonly sceneSetup: ReturnType<typeof validatePreparedStoryScene>['sceneSetup'];
}): string[] {
  return [
    ...new Set([
      ...input.sceneSetup.participants,
      ...input.frame.actors.map((actor) => actor.entityId),
    ]),
  ];
}

function getVisibleAgenticUserMessageContent(
  inputSplit: StoryAgenticPipelineFrame['input'],
): string {
  if (inputSplit.playerAction.trim().length > 0) {
    return inputSplit.playerAction;
  }

  if (inputSplit.playerSelfReport.trim().length > 0) {
    return inputSplit.oocDirective.trim().length > 0
      ? '[player self-report and OOC directive only]'
      : '[player self-report only]';
  }

  return '[OOC directive only]';
}

function toSubjectiveProposalMetadataItem(proposal: StorySubjectiveProposalRow) {
  const proposedValue = isRecord(proposal.proposed_value_json) ? proposal.proposed_value_json : {};
  const summary = typeof proposedValue.summary === 'string' ? proposedValue.summary : '';
  const confidence =
    typeof proposedValue.confidence === 'number' && Number.isFinite(proposedValue.confidence)
      ? proposedValue.confidence
      : proposal.confidence;
  const currentThoughtLifecycle =
    proposal.kind === 'currentThought' ? readCurrentThoughtLifecycle(proposedValue) : null;

  return {
    id: proposal.id,
    holderEntityId: proposal.holder_entity_id,
    targetEntityId: proposal.target_entity_id,
    kind: proposal.kind,
    stateKey: proposal.state_key,
    summary,
    confidence,
    source: proposal.source,
    status: proposal.status,
    ...(currentThoughtLifecycle === null ? {} : { currentThoughtLifecycle }),
    ...(proposal.rationale.length === 0 ? {} : { rationale: proposal.rationale }),
  };
}

function selectSceneStoryEntityRefs(input: {
  readonly sceneSetup: ReturnType<typeof validatePreparedStoryScene>['sceneSetup'];
  readonly storyEntityRefs: readonly StoryRuntimeEntityRef[];
  readonly agenticFrame: StoryAgenticPipelineFrame | null;
}): StoryRuntimeEntityRef[] {
  const sceneEntityIds = new Set([
    ...input.sceneSetup.participants,
    ...input.sceneSetup.npcAgents.map((agent) => agent.entityId),
    ...input.sceneSetup.references.storyEntityIds,
    ...(input.agenticFrame?.actors.map((actor) => actor.entityId) ?? []),
  ]);

  return input.storyEntityRefs.filter((ref) => sceneEntityIds.has(ref.id));
}

function mergeStorySubjectiveProposalsMetadata(
  metadata: Record<string, unknown>,
  subjectiveProposals: Record<string, unknown>,
): Record<string, unknown> {
  const story = isRecord(metadata.story) ? metadata.story : {};

  return {
    ...metadata,
    story: {
      ...story,
      subjectiveProposals,
    },
  };
}

async function updateAssistantMechanicsMetadata(input: {
  readonly repositories: Repositories;
  readonly adapter: ProviderAdapter;
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly userMessage: MessageRow;
  readonly assistantMessage: MessageRow;
  readonly stateBefore: StoryMechanicsState;
  readonly stateBeforeSnapshotId: string;
  readonly storyEntityRefs: readonly StoryRuntimeEntityRef[];
  readonly providerId: string;
  readonly model: string;
  readonly settings: JsonValue;
}): Promise<MessageRow> {
  const metadata = readMessageMetadata(input.assistantMessage);
  const extraction = await extractStoryStateDelta({
    adapter: input.adapter,
    projectId: input.project.id,
    sessionId: input.session.id,
    providerId: input.providerId,
    model: input.model,
    settings: input.settings,
    currentState: input.stateBefore,
    storyEntityRefs: input.storyEntityRefs,
    userAction: input.userMessage.content,
    narratorProse: input.assistantMessage.content,
  });

  if (!extraction.ok) {
    return input.repositories.messages.updateMessage({
      id: input.assistantMessage.id,
      metadata: mergeStoryMechanicsMetadata(metadata, {
        stateBeforeSnapshotId: input.stateBeforeSnapshotId,
        error: extraction.error,
        extractionRawText: extraction.rawText,
      }),
    });
  }

  try {
    const applyResult = await input.repositories.storyState.applyDelta({
      projectId: input.project.id,
      sessionId: input.session.id,
      userMessageId: input.userMessage.id,
      assistantMessageId: input.assistantMessage.id,
      baseSnapshotId: input.stateBeforeSnapshotId,
      delta: extraction.delta,
    });

    return input.repositories.messages.updateMessage({
      id: input.assistantMessage.id,
      metadata: mergeStoryMechanicsMetadata(metadata, {
        stateBeforeSnapshotId: input.stateBeforeSnapshotId,
        deltaId: applyResult.delta.id,
        stateAfterSnapshotId: applyResult.snapshot.id,
        delta: applyResult.applyResult.appliedDelta,
        rejectedChanges: applyResult.applyResult.rejectedChanges,
        extractionRawText: extraction.rawText,
      }),
    });
  } catch (error) {
    return input.repositories.messages.updateMessage({
      id: input.assistantMessage.id,
      metadata: mergeStoryMechanicsMetadata(metadata, {
        stateBeforeSnapshotId: input.stateBeforeSnapshotId,
        error: `Mechanics delta application failed: ${formatErrorMessage(error)}`,
        extractionRawText: extraction.rawText,
      }),
    });
  }
}

function mergeStoryMechanicsMetadata(
  metadata: Record<string, unknown>,
  mechanics: Record<string, unknown>,
): Record<string, unknown> {
  const story = isRecord(metadata.story) ? metadata.story : {};

  return {
    ...metadata,
    story: {
      ...story,
      mechanics,
    },
  };
}

async function loadStorySceneContext(
  repositories: Repositories,
  input: {
    readonly projectId: string;
    readonly sessionId: string;
  },
): Promise<{ readonly project: ProjectRow; readonly session: SessionRow }> {
  const project = await repositories.projects.getProject(input.projectId);
  const session = await repositories.sessions.getSession(input.sessionId);

  if (!project || !session || session.project_id !== project.id) {
    throw new RangeError('Проект или сессия недоступны.');
  }

  validateStorySceneContext({ project, session });

  return { project, session };
}

async function loadPreparedStoryScene(
  repositories: Repositories,
  input: {
    readonly projectId: string;
    readonly sessionId: string;
  },
): Promise<{ readonly project: ProjectRow; readonly session: SessionRow }> {
  const project = await repositories.projects.getProject(input.projectId);
  const session = await repositories.sessions.getSession(input.sessionId);

  if (!project || !session || session.project_id !== project.id) {
    throw new RangeError('Проект или сессия недоступны.');
  }

  validatePreparedStoryScene({ project, session });

  return { project, session };
}

async function resolveStoryResponsePlan(
  repositories: Repositories,
  project: ProjectRow,
  session: SessionRow,
): Promise<StoryResponsePlan> {
  const modelSelection = await resolveRuntimeChatModel({ repositories, project, session });

  if (!modelSelection) {
    throw new RangeError('Для проекта не выбрана модель чата.');
  }

  return { modelSelection };
}

function readMessageMetadata(message: MessageRow): Record<string, unknown> {
  const metadata = decodeJson<unknown>(message.metadata_json);

  if (!isRecord(metadata)) {
    return {};
  }

  return metadata;
}

function buildTurnStoryCanonSemanticQuery(userMessage: MessageRow): string {
  return userMessage.content;
}

function buildChoiceStoryCanonSemanticQuery(
  recentMessages: readonly MessageRow[],
  assistantMessage: MessageRow,
): string {
  const previousUserMessage = [...recentMessages]
    .reverse()
    .find(
      (message) =>
        message.role === 'user' &&
        message.status === 'complete' &&
        message.order_index < assistantMessage.order_index,
    );

  return [previousUserMessage?.content, assistantMessage.content].filter(Boolean).join('\n');
}

function formatErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }

  return String(error);
}

function storyErrorToJournalError(error: unknown): Record<string, unknown> {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
    };
  }

  return {
    message: String(error),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function resolveTokenizerProfile(chatModel: ProviderModelRow): TokenizerProfile {
  const profile = tokenizerProfileSchema
    .catch({ kind: 'estimated' })
    .parse(decodeJson<unknown>(chatModel.tokenizer_profile_json));

  if (profile.kind === 'estimated') {
    return profile;
  }

  return {
    kind: 'hf',
    tokenizerId: profile.tokenizerId,
    ...(profile.revision === undefined ? {} : { revision: profile.revision }),
    localOnly: profile.localOnly,
    trustRemoteCode: profile.trustRemoteCode,
    chatTemplate: profile.chatTemplate,
  };
}

async function safeCountTextWithProfile(
  tokenizerRuntime: TokenizerRuntime,
  input: {
    readonly text: string;
    readonly profile: TokenizerProfile;
  },
): Promise<TokenCountResult | null> {
  try {
    return await tokenizerRuntime.countText({
      text: input.text,
      profile: input.profile,
    });
  } catch {
    try {
      return await createEstimatedTokenizerRuntime().countText({
        text: input.text,
        profile: input.profile,
      });
    } catch {
      return null;
    }
  }
}
