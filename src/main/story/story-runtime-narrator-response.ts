import {
  createEstimatedTokenizerRuntime,
  type TokenizerProfile,
  type TokenizerRuntime,
} from '@main/chat/tokenizer-runtime';
import { createId } from '@main/db/ids';
import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type { MessageRow, ProjectRow, SessionRow, StoryEntityRow } from '@main/db/schema';
import type { MemoryExtractionPolicy } from '@main/memory/memory-extraction-policy';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import {
  conversationErrorToStreamError,
  runProviderConversation,
  type ConversationStreamEvent,
} from '@main/runtime/conversation-runner';
import { mapMessage } from '@main/services/mappers';
import type { IpcResponse, JsonValue } from '@shared/ipc';
import { parseMemorySettings } from '@shared/memory-settings';
import type { StoryAgenticInputSplit } from '@shared/story-agentic-input';
import { storyMechanicsStateSchema, type StoryMechanicsState } from '@shared/story-state';
import { buildStoryCanonContext } from './story-canon-context';
import type { StoryCanonSemanticRetriever } from './story-canon-semantic-retriever';
import {
  buildStoryAgenticWriterInstruction,
  hasStoryAgenticActors,
  readStoryAgenticActors,
  runStoryAgenticComposer,
  runStoryAgenticPlanner,
  selectFocusedCharacterAgentEntityIds,
  type StoryAgenticPipelineFrame,
  type StoryAgenticRecentContext,
} from './story-agentic-runtime';
import {
  runStoryCharacterAgents,
  type RunStoryCharacterAgentsResult,
  type StoryCharacterAgentRunDebug,
} from './story-character-agent-runner';
import {
  validatePreparedStoryScene,
  validatePreparedStorySceneEntityRefs,
  type StoryRuntimeEntityRef,
} from './story-runtime-context';
import { assembleStoryRuntimeContextWithReport } from './story-runtime-assembly';
import {
  buildStoryRuntimeProfileContext,
  collectStoryProfileContextSceneEntityIds,
  loadStoryRuntimeProfileFields,
} from './story-runtime-profile-context';
import {
  loadProjectStoryEntities,
  mapStoryEntityRefs,
  resolveStoryResponsePlan,
  resolveTokenizerProfile,
  type StoryRuntimeResponsePlan,
} from './story-runtime-setup';
import { loadOrCreateCurrentStoryStateSnapshot } from './story-runtime-state';
import { updateStoryNarratorSubjectiveProposalMetadata } from './story-runtime-narrator-subjective';
import { updateStoryV2SubjectiveProposalMetadata } from './story-runtime-narrator-subjective-v2';
import {
  createStoryNarratorTraceRecorder,
  persistStoryTraceSafely,
  recordStoryTraceContextAssembly,
  recordStoryTraceProviderError,
  recordStoryTraceProviderRequest,
  recordStoryTraceProviderResponse,
} from './story-runtime-narrator-trace';
import {
  recordStoryContextAssemblyJournal,
  recordStoryMemoryExtractionPolicyFailureJournal,
  recordStorySceneContinuityFailureJournal,
  recordStorySceneExtractV2FailureJournal,
  type StoryRuntimeJournal,
} from './story-runtime-narrator-journal';
import {
  buildStorySceneContinuityDelta,
  extractStorySceneContinuity,
} from './story-scene-continuity-extractor';
import {
  buildStorySceneStateDelta,
  extractStorySceneState,
} from './story-scene-extract';
import type { StoryReranker } from './story-reranker';
import { prepareStoryV2Turn } from './story-turn-v2-prepare';
import {
  toStoryPublicPlayerStimulus,
  type StoryPublicPlayerStimulus,
} from '@shared/story-turn-firewall';
import type {
  StoryNpcPrivateProposal,
  StoryNpcPublicOutput,
  StorySceneSharedMemory,
} from '@shared/story-scene-memory';
import { validateStoryNarratorOutput } from './story-runtime-narrator-output-guardrails';
import { updateStoryNarrativeQualityMetadata } from './story-runtime-narrator-quality-metadata';
import {
  projectStoryMessagesForPublicTranscript,
  projectStoryUserInput,
} from './story-message-projection';

export type StoryRuntimeEventEmitter = (event: ConversationStreamEvent) => void;

export type StoryRuntimeContextDependencies = {
  readonly memoryExtractionPolicy?: MemoryExtractionPolicy;
  readonly storyCanonSemanticRetriever?: StoryCanonSemanticRetriever;
  readonly storyReranker?: StoryReranker;
  readonly tokenizerRuntime?: TokenizerRuntime;
  readonly traceMode?: 'production' | 'development';
};

export type { StoryRuntimeJournal } from './story-runtime-narrator-journal';

type StoryResponsePlan = StoryRuntimeResponsePlan;

type StoryV2PostTurnContext = {
  readonly shared: StorySceneSharedMemory;
  readonly stimulus: StoryPublicPlayerStimulus;
  readonly npcPublicOutputs: readonly StoryNpcPublicOutput[];
  readonly npcPrivateProposals: readonly StoryNpcPrivateProposal[];
  readonly entityLabels: ReadonlyMap<string, string>;
  readonly turnIndex: number;
};

export async function createStoryNarratorResponse(input: {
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
  const inputProjection = projectStoryUserInput(input.userMessage.content);
  const inputSplit: StoryAgenticInputSplit = {
    rawInput: inputProjection.rawInput,
    playerAction: inputProjection.playerAction,
    playerSelfReport: inputProjection.playerSelfReport,
    oocDirective: inputProjection.oocDirective,
  };
  const agenticActors = readStoryAgenticActors(preparedSceneContext.sceneSetup);
  const isAgenticRuntime = hasStoryAgenticActors(preparedSceneContext.sceneSetup);
  // Turn-loop v2 owns the agentic (NPC) path when a reranker is wired; the legacy
  // planner -> character-agents -> composer path stays only as the fallback.
  const useV2 = isAgenticRuntime && input.contextDependencies.storyReranker !== undefined;
  const runtimeUserMessage = {
    ...input.userMessage,
    content: inputProjection.publicTranscript,
  } satisfies MessageRow;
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
  const traceRecorder = createStoryNarratorTraceRecorder({
    traceMode: input.contextDependencies.traceMode ?? 'production',
    projectId: input.project.id,
    sessionId: input.session.id,
    runId,
    assistantMessageId: assistantStreamingMessage.id,
    userMessage: input.userMessage,
    modelSelection: responsePlan.modelSelection,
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
  let storyProfileContext: string | null;
  let agenticFrame: StoryAgenticPipelineFrame | null = null;
  let characterAgentIntents: RunStoryCharacterAgentsResult['intents'];
  let v2PostTurnContext: StoryV2PostTurnContext | null = null;

  try {
    adapter = input.adapterRegistry.get(provider.kind);
    const recentMessages = await input.repositories.messages.listRecentMessages(
      input.session.id,
      50,
    );
    const publicRecentMessages = projectStoryMessagesForPublicTranscript(recentMessages);
    const agenticRecentContext = isAgenticRuntime
      ? buildStoryAgenticRecentContext({
          recentMessages,
          publicRecentMessages,
          currentAssistantMessageId: assistantStreamingMessage.id,
        })
      : undefined;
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
    const storyProfileFields = await loadStoryRuntimeProfileFields({
      kindIds: storyEntities.map((entity) => entity.kind_id),
      projectId: input.project.id,
      repositories: input.repositories,
    });

    storyProfileContext = buildStoryRuntimeProfileContext({
      entities: storyEntities,
      profileFields: storyProfileFields,
      sceneEntityIds: collectStoryProfileContextSceneEntityIds(preparedSceneContext.sceneSetup),
    });
    const v2Result =
      useV2 && input.contextDependencies.storyReranker !== undefined
        ? await prepareStoryV2Turn({
            repositories: input.repositories,
            adapter,
            providerId: provider.id,
            model: chatModel.provider_model_id,
            settings: providerSettings,
            reranker: input.contextDependencies.storyReranker,
            project: input.project,
            session: input.session,
            sceneSetup: preparedSceneContext.sceneSetup,
            state: stateBefore,
            storyEntityRefs,
            inputSplit,
            publicRecentMessages,
            currentAssistantMessageId: assistantStreamingMessage.id,
            recentTranscript: agenticRecentContext?.recentTranscriptDigest ?? '',
          })
        : null;
    if (v2Result !== null) {
      // Carry the v2 turn context out of the try so the background extracts (steps 9a/9b) can
      // write the scene state back to the snapshot and the NPC psyche into the review queue once
      // the prose is finalized.
      v2PostTurnContext = {
        shared: v2Result.debug.sceneState,
        stimulus: toStoryPublicPlayerStimulus(inputSplit),
        npcPublicOutputs: v2Result.npcPublicOutputs,
        npcPrivateProposals: v2Result.npcPrivateProposals,
        entityLabels: new Map(storyEntityRefs.map((ref) => [ref.id, ref.label])),
        turnIndex: stateBefore.scene.beats?.length ?? 0,
      };
    }
    const agenticPlanner =
      !useV2 && isAgenticRuntime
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
            storyProfileContext,
            ...(agenticRecentContext === undefined
              ? {}
              : { recentContext: agenticRecentContext }),
          })
        : null;
    const focusedAgentEntityIds =
      agenticPlanner === null
        ? null
        : selectFocusedCharacterAgentEntityIds({
            actors: agenticActors,
            focusActors: agenticPlanner.focusActors,
            playerAction: inputSplit.playerAction,
            storyEntityRefs,
          });
    const isFocusedAgentEntityId = (entityId: string): boolean =>
      focusedAgentEntityIds === null || focusedAgentEntityIds.includes(entityId);
    const sceneSetupForCharacterAgents = isAgenticRuntime
      ? {
          ...preparedSceneContext.sceneSetup,
          // Gate which personal actors get a full hidden agent pass this turn:
          // non-focused NPCs stay present in the scene but skip their own pass.
          actors: preparedSceneContext.sceneSetup.actors.filter(
            (actor) =>
              actor.controller !== 'ai-personal' || isFocusedAgentEntityId(actor.entityId),
          ),
          npcAgents: agenticActors
            .filter((actor) => actor.controller === 'ai-personal')
            .filter((actor) => isFocusedAgentEntityId(actor.entityId))
            .map((actor) => ({
              agentMode: 'manual' as const,
              enabled: true,
              entityId: actor.entityId,
            })),
        }
      : preparedSceneContext.sceneSetup;
    const characterAgents =
      !useV2 &&
      (isAgenticRuntime || preparedSceneContext.projectSettings.characterAgentsEnabled)
        ? await runStoryCharacterAgents({
            repositories: input.repositories,
            adapter,
            // v1 hidden character-agent passes intentionally share the narrator response-plan model.
            providerId: provider.id,
            model: chatModel.provider_model_id,
            settings: providerSettings,
            project: input.project,
            session: input.session,
            userMessage: runtimeUserMessage,
            narratorAssistantMessageId: assistantStreamingMessage.id,
            turnRunId: runId,
            recentMessages: publicRecentMessages.filter(
              (message) => message.id !== assistantStreamingMessage.id,
            ),
            sceneSetup: sceneSetupForCharacterAgents,
            state: stateBefore,
            storyProfileContext,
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
        storyProfileContext,
        ...(agenticRecentContext === undefined
          ? {}
          : { recentContext: agenticRecentContext }),
      });
      agenticFrame = {
        input: inputSplit,
        actors: agenticActors,
        planner: agenticPlanner,
        composer,
        storyProfileContext,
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
    if (v2Result !== null) {
      assistantMessageForRunner = await input.repositories.messages.updateMessage({
        id: assistantStreamingMessage.id,
        metadata: mergeStoryV2Metadata(readMessageMetadata(assistantMessageForRunner), {
          ...v2Result.debug,
          beatHint: v2Result.beatHint,
          writer: {
            ...v2Result.debug.writer,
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
      v2Result !== null
        ? ({
            role: 'user',
            content: v2Result.writerTurnInstruction,
          } as const satisfies ProviderChatMessage)
        : agenticFrame === null
          ? null
          : ({
              role: 'user',
              content: buildStoryAgenticWriterInstruction(agenticFrame),
            } as const satisfies ProviderChatMessage);
    const directorOocInstruction =
      agenticWriterInstructionMessage !== null || inputProjection.directorOoc.trim().length === 0
        ? null
        : `Режиссерская инструкция пользователя для текущего хода: ${inputProjection.directorOoc}`;
    const transientInstructionMessage =
      input.transientInstruction === undefined &&
      agenticWriterInstructionMessage === null &&
      directorOocInstruction === null
        ? null
        : ({
            role: 'user',
            content: [
              input.transientInstruction === undefined
                ? null
                : `Инструкция для перегенерации ответа: ${input.transientInstruction}`,
              directorOocInstruction,
              agenticWriterInstructionMessage?.content,
            ]
              .filter((entry): entry is string => entry !== null && entry !== undefined)
              .join('\n\n'),
          } as const satisfies ProviderChatMessage);
    const context = await assembleStoryRuntimeContextWithReport({
      project: input.project,
      session: input.session,
      // v2 feeds the writer a single prior message inside the turn instruction, so the
      // bulk recent-transcript window is suppressed to keep per-turn input near-constant.
      recentMessages: v2Result !== null ? [] : publicRecentMessages,
      selectedModelContextWindow: chatModel.context_window,
      tokenizerRuntime,
      tokenizerProfile,
      state: stateBefore,
      characterAgentIntents: characterAgents.intents,
      storyEntityRefs,
      storyProfileContext,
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
    await persistStoryTraceSafely(input.repositories, traceRecorder);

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
      await persistStoryTraceSafely(input.repositories, traceRecorder);
    },
    onProviderError: async ({ partialContent, streamError }) => {
      recordStoryTraceProviderError(traceRecorder, {
        error: streamError,
        partialContent,
        modelSelection: responsePlan.modelSelection,
        runId,
      });
      await persistStoryTraceSafely(input.repositories, traceRecorder);
    },
    validateCompletedContent: validateCompletedStoryNarratorContent,
  });
  let completedAssistantMessage =
    (await input.repositories.messages.getMessage(result.assistantMessage.id)) ??
    assistantStreamingMessage;
  completedAssistantMessage = await updateStoryNarrativeQualityMetadata({
    repositories: input.repositories,
    assistantMessage: completedAssistantMessage,
  });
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
  if (useV2) {
    completedAssistantMessage = await input.repositories.messages.updateMessage({
      id: completedAssistantMessage.id,
      metadata: mergeStoryV2Metadata(readMessageMetadata(completedAssistantMessage), {
        writer: {
          status: 'complete',
          modelId: chatModel.id,
          providerModelId: chatModel.provider_model_id,
          contentLength: completedAssistantMessage.content.length,
        },
      }),
    });
  }
  const assistantMessageWithSubjectiveProposals =
    useV2 && v2PostTurnContext !== null
      ? // v2 pass 9b: NPC durable psyche is extracted from the FINAL PROSE (the v2 agent returns
        // only public output), review-gated through the same machinery as the legacy path.
        await updateStoryV2SubjectiveProposalMetadata({
          repositories: input.repositories,
          adapter,
          providerId: provider.id,
          model: chatModel.provider_model_id,
          settings: providerSettings,
          project: input.project,
          session: input.session,
          userMessage: input.userMessage,
          assistantMessage: completedAssistantMessage,
          turnRunId: runId,
          storyEntityRefs,
          holderEntityIds: agenticActors
            .filter((actor) => actor.controller === 'ai-personal')
            .map((actor) => actor.entityId),
          presentEntityIds: [
            ...new Set([
              ...preparedSceneContext.sceneSetup.participants,
              ...agenticActors.map((actor) => actor.entityId),
            ]),
          ],
          npcPrivateProposals: v2PostTurnContext.npcPrivateProposals,
          inputSplit,
          entityLabels: v2PostTurnContext.entityLabels,
        })
      : await updateStoryNarratorSubjectiveProposalMetadata({
          repositories: input.repositories,
          adapter,
          project: input.project,
          session: input.session,
          userMessage: runtimeUserMessage,
          assistantMessage: completedAssistantMessage,
          turnRunId: runId,
          storyEntityRefs,
          sceneSetup: preparedSceneContext.sceneSetup,
          agenticFrame,
          characterAgentIntents,
          providerId: provider.id,
          model: chatModel.provider_model_id,
          settings: providerSettings,
        });
  let assistantMessage = assistantMessageWithSubjectiveProposals;
  if (useV2 && v2PostTurnContext !== null) {
    // v2 owns scene-state write-back: the 2-pass extract replaces the legacy continuity pass and
    // accumulates beats/openQuestions/positions across turns (the drift fix).
    assistantMessage = await updateStoryV2SceneStateSafely({
      repositories: input.repositories,
      journal: input.journal,
      adapter,
      providerId: provider.id,
      model: chatModel.provider_model_id,
      settings: providerSettings,
      runId,
      projectId: input.project.id,
      sessionId: input.session.id,
      userMessageId: input.userMessage.id,
      assistantMessage,
      context: v2PostTurnContext,
    });
  } else {
    await updateStorySceneContinuitySafely({
      repositories: input.repositories,
      journal: input.journal,
      adapter,
      providerId: provider.id,
      model: chatModel.provider_model_id,
      settings: providerSettings,
      runId,
      projectId: input.project.id,
      sessionId: input.session.id,
      userMessageId: input.userMessage.id,
      assistantMessageId: assistantMessage.id,
      currentState: stateBefore,
      storyEntityRefs,
      playerAction: inputSplit.playerAction,
      narratorProse: assistantMessage.content,
    });
  }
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

async function updateStoryV2SceneStateSafely(input: {
  readonly repositories: Repositories;
  readonly journal: StoryRuntimeJournal | undefined;
  readonly adapter: ProviderAdapter;
  readonly providerId: string;
  readonly model: string;
  readonly settings: JsonValue;
  readonly runId: string;
  readonly projectId: string;
  readonly sessionId: string;
  readonly userMessageId: string;
  readonly assistantMessage: MessageRow;
  readonly context: StoryV2PostTurnContext;
}): Promise<MessageRow> {
  let trace: { systemPrompt: string; userPrompt: string; rawResponse: string } | null = null;

  try {
    const result = await extractStorySceneState({
      adapter: input.adapter,
      providerId: input.providerId,
      model: input.model,
      settings: input.settings,
      shared: input.context.shared,
      stimulus: input.context.stimulus,
      npcPublicOutputs: input.context.npcPublicOutputs,
      narratorProse: input.assistantMessage.content,
      entityLabels: input.context.entityLabels,
      captureTrace: (captured) => {
        trace = captured;
      },
    });

    if (!result.ok) {
      await recordStorySceneExtractV2FailureJournal(input.journal, {
        projectId: input.projectId,
        sessionId: input.sessionId,
        runId: input.runId,
        userMessageId: input.userMessageId,
        assistantMessageId: input.assistantMessage.id,
        error: result.error,
      });

      return updateStoryV2SceneExtractMetadata(input.repositories, input.assistantMessage, {
        status: 'error',
        error: result.error,
        ...(trace === null ? {} : { trace }),
      });
    }

    const delta = buildStorySceneStateDelta({
      shared: input.context.shared,
      draft: result.draft,
      turnIndex: input.context.turnIndex,
      entityLabels: input.context.entityLabels,
    });

    if (delta !== null) {
      await input.repositories.storyState.applyDelta({
        projectId: input.projectId,
        sessionId: input.sessionId,
        userMessageId: input.userMessageId,
        assistantMessageId: input.assistantMessage.id,
        delta,
      });
    }

    return updateStoryV2SceneExtractMetadata(input.repositories, input.assistantMessage, {
      status: 'ok',
      applied: summarizeStorySceneExtractDelta(delta),
      ...(trace === null ? {} : { trace }),
    });
  } catch (error) {
    await recordStorySceneExtractV2FailureJournal(input.journal, {
      projectId: input.projectId,
      sessionId: input.sessionId,
      runId: input.runId,
      userMessageId: input.userMessageId,
      assistantMessageId: input.assistantMessage.id,
      error,
    });

    return updateStoryV2SceneExtractMetadata(input.repositories, input.assistantMessage, {
      status: 'error',
      error: error instanceof Error ? error.message : String(error),
      ...(trace === null ? {} : { trace }),
    });
  }
}

function summarizeStorySceneExtractDelta(
  delta: ReturnType<typeof buildStorySceneStateDelta>,
): Record<string, unknown> {
  const scene = delta?.scene;

  if (scene === undefined) {
    return { changed: false };
  }

  return {
    changed: true,
    ...(scene.location !== undefined ? { location: scene.location } : {}),
    ...(scene.timeBlock !== undefined && scene.timeBlock !== null
      ? { timeBlock: scene.timeBlock }
      : {}),
    ...(scene.currentThread !== undefined && scene.currentThread !== null
      ? { currentThread: scene.currentThread }
      : {}),
    beatsAdded: scene.beats?.length ?? 0,
    questionsOpened: (scene.openQuestions ?? []).filter((entry) => entry.status === 'open').length,
    questionsResolved: (scene.openQuestions ?? []).filter((entry) => entry.status === 'resolved')
      .length,
    positions: scene.positions?.length ?? 0,
    objectStates: scene.objectStates?.length ?? 0,
  };
}

async function updateStoryV2SceneExtractMetadata(
  repositories: Repositories,
  assistantMessage: MessageRow,
  extract: Record<string, unknown>,
): Promise<MessageRow> {
  return repositories.messages.updateMessage({
    id: assistantMessage.id,
    metadata: mergeStoryV2Metadata(readMessageMetadata(assistantMessage), { extract }),
  });
}

async function updateStorySceneContinuitySafely(input: {
  readonly repositories: Repositories;
  readonly journal: StoryRuntimeJournal | undefined;
  readonly adapter: ProviderAdapter;
  readonly providerId: string;
  readonly model: string;
  readonly settings: JsonValue;
  readonly runId: string;
  readonly projectId: string;
  readonly sessionId: string;
  readonly userMessageId: string;
  readonly assistantMessageId: string;
  readonly currentState: StoryMechanicsState;
  readonly storyEntityRefs: readonly StoryRuntimeEntityRef[];
  readonly playerAction: string;
  readonly narratorProse: string;
}): Promise<void> {
  try {
    const result = await extractStorySceneContinuity({
      adapter: input.adapter,
      providerId: input.providerId,
      model: input.model,
      settings: input.settings,
      projectId: input.projectId,
      sessionId: input.sessionId,
      currentState: input.currentState,
      storyEntityRefs: input.storyEntityRefs,
      playerAction: input.playerAction,
      narratorProse: input.narratorProse,
    });

    if (!result.ok) {
      await recordStorySceneContinuityFailureJournal(input.journal, {
        projectId: input.projectId,
        sessionId: input.sessionId,
        runId: input.runId,
        userMessageId: input.userMessageId,
        assistantMessageId: input.assistantMessageId,
        error: result.error,
      });
      return;
    }

    const delta = buildStorySceneContinuityDelta({
      currentState: input.currentState,
      extraction: result.extraction,
    });

    if (delta === null) {
      return;
    }

    await input.repositories.storyState.applyDelta({
      projectId: input.projectId,
      sessionId: input.sessionId,
      userMessageId: input.userMessageId,
      assistantMessageId: input.assistantMessageId,
      delta,
    });
  } catch (error) {
    await recordStorySceneContinuityFailureJournal(input.journal, {
      projectId: input.projectId,
      sessionId: input.sessionId,
      runId: input.runId,
      userMessageId: input.userMessageId,
      assistantMessageId: input.assistantMessageId,
      error,
    });
  }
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
    await recordStoryMemoryExtractionPolicyFailureJournal(journal, {
      input,
      error,
    });
  }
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

function mergeStoryV2Metadata(
  metadata: Record<string, unknown>,
  v2: Record<string, unknown>,
): Record<string, unknown> {
  const story = isRecord(metadata.story) ? metadata.story : {};
  const currentV2 = isRecord(story.v2) ? story.v2 : {};

  return {
    ...metadata,
    story: {
      ...story,
      v2: {
        ...currentV2,
        ...v2,
      },
    },
  };
}

function readMessageMetadata(message: MessageRow): Record<string, unknown> {
  const metadata = decodeJson<unknown>(message.metadata_json);

  if (!isRecord(metadata)) {
    return {};
  }

  return metadata;
}

function validateCompletedStoryNarratorContent(content: string): {
  readonly code: 'unavailable';
  readonly message: string;
} | null {
  const validation = validateStoryNarratorOutput(content);

  if (validation.ok) {
    return null;
  }

  return { code: 'unavailable', message: validation.message };
}

function buildTurnStoryCanonSemanticQuery(userMessage: MessageRow): string {
  return userMessage.content;
}

function buildStoryAgenticRecentContext(input: {
  readonly recentMessages: readonly MessageRow[];
  readonly publicRecentMessages: readonly MessageRow[];
  readonly currentAssistantMessageId: string;
}): StoryAgenticRecentContext {
  const priorFrame = findLatestStoryAgenticFrameSummary(
    input.recentMessages,
    input.currentAssistantMessageId,
  );

  return {
    previousBeat: priorFrame.beat,
    previousEventSummary: priorFrame.eventSummary,
    recentTranscriptDigest: formatStoryRecentTranscriptDigest(
      input.publicRecentMessages,
      input.currentAssistantMessageId,
    ),
  };
}

function findLatestStoryAgenticFrameSummary(
  recentMessages: readonly MessageRow[],
  currentAssistantMessageId: string,
): { readonly beat: string; readonly eventSummary: string } {
  for (let index = recentMessages.length - 1; index >= 0; index -= 1) {
    const message = recentMessages[index];

    if (
      message === undefined ||
      message.id === currentAssistantMessageId ||
      message.role !== 'assistant'
    ) {
      continue;
    }

    const metadata = decodeJson<unknown>(message.metadata_json);

    if (!isRecord(metadata)) {
      continue;
    }

    const story = isRecord(metadata.story) ? metadata.story : undefined;
    const agentic = story !== undefined && isRecord(story.agentic) ? story.agentic : undefined;

    if (agentic === undefined) {
      continue;
    }

    const planner = isRecord(agentic.planner) ? agentic.planner : undefined;
    const composer = isRecord(agentic.composer) ? agentic.composer : undefined;
    const beat = planner !== undefined && typeof planner.beat === 'string' ? planner.beat : '';
    const eventSummary =
      composer !== undefined && typeof composer.eventSummary === 'string'
        ? composer.eventSummary
        : '';

    if (beat.trim().length > 0 || eventSummary.trim().length > 0) {
      return {
        beat: truncateStoryRecentContext(beat, 800),
        eventSummary: truncateStoryRecentContext(eventSummary, 1400),
      };
    }
  }

  return { beat: '', eventSummary: '' };
}

function formatStoryRecentTranscriptDigest(
  publicRecentMessages: readonly MessageRow[],
  currentAssistantMessageId: string,
): string {
  return publicRecentMessages
    .filter((message) => message.id !== currentAssistantMessageId)
    .slice(-10)
    .map(
      (message) => `${message.role}: ${truncateStoryRecentContext(message.content.trim(), 1200)}`,
    )
    .filter((line) => line.trim().length > 0)
    .join('\n');
}

function truncateStoryRecentContext(value: string, max: number): string {
  const trimmed = value.trim();

  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max)}…`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
