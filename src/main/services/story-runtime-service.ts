import { buildChatContextState } from '@main/chat/chat-context-state';
import { resolveRuntimeChatModel } from '@main/chat/runtime-model-selection';
import {
  createEstimatedTokenizerRuntime,
  type TokenCountResult,
  type TokenizerProfile,
  type TokenizerRuntime,
} from '@main/chat/tokenizer-runtime';
import { createId } from '@main/db/ids';
import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type { MessageRow, ProjectRow, ProviderModelRow, SessionRow } from '@main/db/schema';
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
  tokenizerProfileSchema,
  type IpcRequest,
  type IpcResponse,
  type JsonValue,
} from '@shared/ipc';
import {
  buildStoryRuntimeContext,
  validatePreparedStoryScene,
  validateStorySceneContext,
} from '@main/story/story-runtime-context';
import { extractStoryStateDelta } from '@main/story/story-state-delta-extractor';
import { storyMechanicsStateSchema, type StoryMechanicsState } from '@shared/story-state';

export type StoryRuntimeEventEmitter = (event: ConversationStreamEvent) => void;

export type StoryRuntimeService = {
  getContextState(
    input: IpcRequest<'storyRuntime:getContextState'>,
  ): Promise<IpcResponse<'storyRuntime:getContextState'>>;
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
  readonly tokenizerRuntime?: TokenizerRuntime;
  readonly traceMode?: 'production' | 'development';
};

type StoryRuntimeJournal = Pick<JournalService, 'record'> & Partial<Pick<JournalService, 'list'>>;

type StoryResponsePlan = {
  readonly modelSelection: NonNullable<Awaited<ReturnType<typeof resolveRuntimeChatModel>>>;
};

export function createStoryRuntimeService(
  repositories: Repositories,
  adapterRegistry: ProviderAdapterRegistry,
  journal?: StoryRuntimeJournal,
  contextDependencies: StoryRuntimeContextDependencies = {},
): StoryRuntimeService {
  void journal;
  void contextDependencies.traceMode;

  return {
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

      return buildChatContextState({
        modelSelection: modelSelection.modelSelection,
        project,
        session,
        recentMessages,
        tokenizerRuntime,
        tokenizerProfile,
      });
    },

    async sendTurn(input, emit) {
      const parsed = ipcContracts['storyRuntime:sendTurn'].input.parse(input);
      const { project, session } = await loadPreparedStoryScene(repositories, {
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
      });
      const responsePlan = await resolveStoryResponsePlan(repositories, project, session);
      const tokenizerRuntime =
        contextDependencies.tokenizerRuntime ?? createEstimatedTokenizerRuntime();
      const tokenizerProfile = resolveTokenizerProfile(responsePlan.modelSelection.chatModel);
      const tokenCount = await safeCountTextWithProfile(tokenizerRuntime, {
        text: parsed.content,
        profile: tokenizerProfile,
      });
      const runId = createId();
      const userMessage = await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: parsed.content,
        status: 'complete',
        metadata: {
          runId,
          story: { mode: 'interactive-story', turnKind: 'player-action' },
        },
        tokenCount: tokenCount?.tokens ?? null,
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
  readonly transientInstruction?: string;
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

  try {
    adapter = input.adapterRegistry.get(provider.kind);
    const recentMessages = await input.repositories.messages.listRecentMessages(
      input.session.id,
      50,
    );
    const context = buildStoryRuntimeContext({
      project: input.project,
      session: input.session,
      recentMessages,
      state: stateBefore,
    });
    providerMessages = appendTransientInstruction(context.messages, input.transientInstruction);
    tokenizerRuntime =
      input.contextDependencies.tokenizerRuntime ?? createEstimatedTokenizerRuntime();
    tokenizerProfile = resolveTokenizerProfile(chatModel);
    providerSettings = decodeJson<JsonValue>(provider.settings_json);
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

    throw error;
  }

  const result = await runProviderConversation({
    repositories: input.repositories,
    adapter,
    runId,
    userMessage: input.userMessage,
    assistantMessage: assistantStreamingMessage,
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
  });
  const completedAssistantMessage =
    (await input.repositories.messages.getMessage(result.assistantMessage.id)) ??
    assistantStreamingMessage;
  const assistantMessage = await updateAssistantMechanicsMetadata({
    repositories: input.repositories,
    adapter,
    project: input.project,
    session: input.session,
    userMessage: input.userMessage,
    assistantMessage: completedAssistantMessage,
    stateBefore,
    stateBeforeSnapshotId: stateBeforeSnapshot.id,
    providerId: provider.id,
    model: chatModel.provider_model_id,
    settings: providerSettings,
  });

  return {
    ...result,
    assistantMessage: mapMessage(assistantMessage),
  };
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

async function updateAssistantMechanicsMetadata(input: {
  readonly repositories: Repositories;
  readonly adapter: ProviderAdapter;
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly userMessage: MessageRow;
  readonly assistantMessage: MessageRow;
  readonly stateBefore: StoryMechanicsState;
  readonly stateBeforeSnapshotId: string;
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

function appendTransientInstruction(
  messages: readonly ProviderChatMessage[],
  instruction: string | undefined,
): ProviderChatMessage[] {
  if (instruction === undefined || instruction.length === 0) {
    return [...messages];
  }

  return [
    ...messages,
    {
      role: 'user',
      content: `Инструкция для перегенерации ответа: ${instruction}`,
    },
  ];
}

function readMessageMetadata(message: MessageRow): Record<string, unknown> {
  const metadata = decodeJson<unknown>(message.metadata_json);

  if (!isRecord(metadata)) {
    return {};
  }

  return metadata;
}

function formatErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }

  return String(error);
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
