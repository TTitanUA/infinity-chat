import {
  createMessageTraceRecorder,
  redactProviderSettingsForTrace,
  traceGraphToJson,
  type ChatContextAssemblyReport,
  type MessageTraceRecorder,
} from '@main/chat';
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
import type { JournalService } from '@main/observability/journal-service';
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
import { splitStoryAgenticInput } from '@shared/story-agentic-input';
import { storyMechanicsStateSchema } from '@shared/story-state';
import { buildStoryCanonContext, type StoryCanonContext } from './story-canon-context';
import type { StoryCanonSemanticRetriever } from './story-canon-semantic-retriever';
import {
  buildStoryAgenticWriterInstruction,
  hasStoryAgenticActors,
  readStoryAgenticActors,
  runStoryAgenticComposer,
  runStoryAgenticPlanner,
  type StoryAgenticPipelineFrame,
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
  loadProjectStoryEntities,
  mapStoryEntityRefs,
  resolveStoryResponsePlan,
  resolveTokenizerProfile,
  type StoryRuntimeResponsePlan,
} from './story-runtime-setup';
import { loadOrCreateCurrentStoryStateSnapshot } from './story-runtime-state';
import { updateStoryNarratorSubjectiveProposalMetadata } from './story-runtime-narrator-subjective';

export type StoryRuntimeEventEmitter = (event: ConversationStreamEvent) => void;

export type StoryRuntimeContextDependencies = {
  readonly memoryExtractionPolicy?: MemoryExtractionPolicy;
  readonly storyCanonSemanticRetriever?: StoryCanonSemanticRetriever;
  readonly tokenizerRuntime?: TokenizerRuntime;
  readonly traceMode?: 'production' | 'development';
};

export type StoryRuntimeJournal = Pick<JournalService, 'record'> &
  Partial<Pick<JournalService, 'list'>>;

type StoryResponsePlan = StoryRuntimeResponsePlan;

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
  const assistantMessageWithSubjectiveProposals =
    await updateStoryNarratorSubjectiveProposalMetadata({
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
  const assistantMessage = assistantMessageWithSubjectiveProposals;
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
