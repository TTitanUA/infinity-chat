import {
  createMessageTraceRecorder,
  redactProviderSettingsForTrace,
  traceGraphToJson,
  type ChatContextAssemblyReport,
  type MessageTraceRecorder,
} from '@main/chat';
import type { Repositories } from '@main/db/repositories';
import type { MessageRow } from '@main/db/schema';
import type { ProviderChatMessage } from '@main/providers/types';
import type { JsonValue } from '@shared/ipc';
import type { StoryRuntimeResponsePlan } from './story-runtime-setup';

type StoryTraceModelSelection = {
  readonly source: StoryRuntimeResponsePlan['modelSelection']['source'];
  readonly provider: Pick<StoryRuntimeResponsePlan['modelSelection']['provider'], 'id' | 'kind'>;
  readonly chatModel: Pick<
    StoryRuntimeResponsePlan['modelSelection']['chatModel'],
    'id' | 'display_name' | 'provider_model_id'
  >;
};

type StoryTraceUserMessage = Pick<MessageRow, 'id' | 'content' | 'order_index'>;

export type StoryNarratorTraceRecorder = MessageTraceRecorder;

export function createStoryNarratorTraceRecorder(input: {
  readonly traceMode?: 'production' | 'development';
  readonly projectId: string;
  readonly sessionId: string;
  readonly runId: string;
  readonly assistantMessageId: string;
  readonly userMessage: StoryTraceUserMessage;
  readonly modelSelection: StoryTraceModelSelection;
}): StoryNarratorTraceRecorder {
  const recorder = createMessageTraceRecorder({
    mode: input.traceMode ?? 'production',
    projectId: input.projectId,
    sessionId: input.sessionId,
    runId: input.runId,
    assistantMessageId: input.assistantMessageId,
  });

  recordStoryTraceEdges(recorder);
  recordStoryTraceUserInput(recorder, input.userMessage);
  recordStoryTraceModelSelection(recorder, {
    modelSelection: input.modelSelection,
    runId: input.runId,
  });

  return recorder;
}

export function recordStoryTraceContextAssembly(
  recorder: StoryNarratorTraceRecorder,
  input: {
    readonly modelSelection: StoryTraceModelSelection;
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

export function recordStoryTraceProviderRequest(
  recorder: StoryNarratorTraceRecorder,
  input: {
    readonly messages: readonly ProviderChatMessage[];
    readonly modelSelection: StoryTraceModelSelection;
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

export function recordStoryTraceProviderResponse(
  recorder: StoryNarratorTraceRecorder,
  input: {
    readonly content: string;
    readonly modelSelection: StoryTraceModelSelection;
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

export function recordStoryTraceProviderError(
  recorder: StoryNarratorTraceRecorder,
  input: {
    readonly error: unknown;
    readonly partialContent: string;
    readonly modelSelection: StoryTraceModelSelection;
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

export async function persistStoryTraceSafely(
  repositories: Pick<Repositories, 'messageTraces'>,
  recorder: StoryNarratorTraceRecorder,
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

function recordStoryTraceEdges(recorder: StoryNarratorTraceRecorder): void {
  recorder.addEdge('userInput', 'modelSelection');
  recorder.addEdge('modelSelection', 'contextAssembly');
  recorder.addEdge('contextAssembly', 'providerRequest');
}

function recordStoryTraceUserInput(
  recorder: StoryNarratorTraceRecorder,
  userMessage: StoryTraceUserMessage,
): void {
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
  recorder: StoryNarratorTraceRecorder,
  input: {
    readonly modelSelection: StoryTraceModelSelection;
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
  return message.role === 'system' && message.content.startsWith('Контекст канона истории:');
}

function formatErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }

  return String(error);
}
