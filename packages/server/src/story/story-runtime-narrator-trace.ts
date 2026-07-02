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
import type { StoryTurnV2Debug } from './story-turn-v2-pipeline';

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
  // 'legacy' seeds the linear writer/provider chain (non-agentic scenes); 'v2' seeds only the
  // player-action node and leaves the agentic pipeline graph to recordStoryV2TraceGraph.
  readonly variant?: 'legacy' | 'v2';
}): StoryNarratorTraceRecorder {
  const recorder = createMessageTraceRecorder({
    mode: input.traceMode ?? 'production',
    projectId: input.projectId,
    sessionId: input.sessionId,
    runId: input.runId,
    assistantMessageId: input.assistantMessageId,
  });

  recordStoryTraceUserInput(recorder, input.userMessage);

  if ((input.variant ?? 'legacy') === 'legacy') {
    recordStoryTraceEdges(recorder);
    recordStoryTraceModelSelection(recorder, {
      modelSelection: input.modelSelection,
      runId: input.runId,
    });
  }

  return recorder;
}

// Builds the v2 agentic pipeline graph (RAG → planner → NPC×N → writer → extraction) onto a
// recorder seeded with variant 'v2'. The planner/NPC/writer data comes from the typed turn debug;
// the post-prose extraction blocks (9a/9b) are read defensively from the finalized message metadata.
export function recordStoryV2TraceGraph(
  recorder: StoryNarratorTraceRecorder,
  input: {
    readonly debug: StoryTurnV2Debug;
    readonly writerOutput: string;
    // Ф1 model roles: фактические provider/model писателя (своя роль story-narrator или fallback на
    // модель проекта) — в отличие от planner/npc/extraction трасс, писатель не пишет trace через
    // captureTrace (стрим прозы идёт через отдельный runner), поэтому модель приходит явным полем.
    readonly writerModel: { readonly providerId: string; readonly model: string };
    readonly extractMetadata: unknown;
    readonly subjectiveExtractMetadata: unknown;
  },
): void {
  const { debug } = input;
  const npcLabelsByEntityId = new Map(debug.npcs.map((npc) => [npc.entityId, npc.label] as const));
  const presentNpcEntityIds = new Set(debug.npcs.map((npc) => npc.entityId));

  recorder.addEdge('userInput', 'storyRetrieval');
  recorder.recordNode({
    id: 'storyRetrieval',
    kind: 'storyRetrieval',
    title: 'Добор данных (RAG)',
    status: 'success',
    details: {
      candidatePoolSize: debug.candidatePoolSize,
      activeNpcEntityIds: debug.activeNpcEntityIds,
    },
    payload: {
      input: {
        activeNpcEntityIds: debug.activeNpcEntityIds,
        candidatePoolSize: debug.candidatePoolSize,
      },
      output: {
        npcRetrieval: debug.npcs.map((npc) => ({
          entityId: npc.entityId,
          label: npc.label,
          query: npc.query,
          topK: npc.topKCount,
        })),
        writerRerankQuery: debug.writer.rerankQuery,
      },
    },
  });

  recorder.addEdge('storyRetrieval', 'storyPlanner');
  recorder.recordNode({
    id: 'storyPlanner',
    kind: 'storyPlanner',
    title: 'Планировщик',
    status: debug.planner.trace === null ? 'skipped' : 'success',
    details: {
      beatHint: debug.planner.beatHint,
      dagNodeCount: debug.planner.dag.length,
      ...(debug.planner.trace?.model === undefined ? {} : { model: debug.planner.trace.model }),
    },
    payload: {
      input:
        debug.planner.trace === null
          ? null
          : {
              systemPrompt: debug.planner.trace.systemPrompt,
              userPrompt: debug.planner.trace.userPrompt,
            },
      output: {
        beatHint: debug.planner.beatHint,
        dag: debug.planner.dag,
        rawResponse: debug.planner.trace?.rawResponse ?? null,
      },
    },
  });

  // NPCs are already in topological (DAG) order in debug.npcs.
  for (const npc of debug.npcs) {
    const nodeId = npcAgentNodeId(npc.entityId);
    recorder.addEdge('storyPlanner', nodeId);
    recorder.recordNode({
      id: nodeId,
      kind: 'storyNpcAgent',
      title: `НПС-агент: ${npc.label}`,
      status: npc.status === 'degraded' ? 'skipped' : 'success',
      details: {
        agentStatus: npc.status,
        entityId: npc.entityId,
        label: npc.label,
        topK: npc.topKCount,
        ...(npc.error === undefined ? {} : { error: npc.error }),
        ...(npc.trace?.model === undefined ? {} : { model: npc.trace.model }),
      },
      payload: {
        input: {
          query: npc.query,
          systemPrompt: npc.trace?.systemPrompt ?? null,
          topK: npc.topKCount,
          userPrompt: npc.trace?.userPrompt ?? null,
        },
        output: {
          private: npc.proposal,
          public: npc.public,
          rawResponse: npc.trace?.rawResponse ?? null,
        },
      },
    });
  }

  // Real dependency edges, only between NPCs that actually ran this turn.
  for (const dagNode of debug.planner.dag) {
    if (!presentNpcEntityIds.has(dagNode.npcEntityId)) {
      continue;
    }

    for (const dependency of dagNode.dependsOn) {
      if (presentNpcEntityIds.has(dependency)) {
        recorder.addEdge(npcAgentNodeId(dependency), npcAgentNodeId(dagNode.npcEntityId));
      }
    }
  }

  if (debug.npcs.length === 0) {
    recorder.addEdge('storyPlanner', 'storyWriter');
  } else {
    for (const npc of debug.npcs) {
      recorder.addEdge(npcAgentNodeId(npc.entityId), 'storyWriter');
    }
  }

  recorder.recordNode({
    id: 'storyWriter',
    kind: 'storyWriter',
    title: 'Писатель',
    status: 'success',
    details: {
      contentLength: input.writerOutput.length,
      rerankQuery: debug.writer.rerankQuery,
      model: input.writerModel,
    },
    payload: {
      input: { turnInstruction: debug.writer.turnInstruction },
      output: { prose: input.writerOutput },
    },
  });

  const sceneExtract = readStoryV2ExtractBlock(input.extractMetadata);

  if (sceneExtract !== null) {
    recorder.addEdge('storyWriter', 'sceneExtraction');
    recorder.recordNode({
      id: 'sceneExtraction',
      kind: 'storySceneExtraction',
      title: 'Экстракция сцены',
      status:
        sceneExtract.status === 'ok'
          ? 'success'
          : sceneExtract.status === 'error'
            ? 'error'
            : 'skipped',
      details: {
        status: sceneExtract.status,
        ...(sceneExtract.applied === undefined ? {} : { applied: sceneExtract.applied }),
        ...(sceneExtract.error === undefined ? {} : { error: sceneExtract.error }),
        ...(sceneExtract.trace?.model === undefined ? {} : { model: sceneExtract.trace.model }),
      },
      payload: {
        input:
          sceneExtract.trace === null
            ? null
            : { systemPrompt: sceneExtract.trace.systemPrompt, userPrompt: sceneExtract.trace.userPrompt },
        output: {
          applied: sceneExtract.applied ?? null,
          rawResponse: sceneExtract.trace?.rawResponse ?? null,
        },
      },
    });
  }

  const psycheParentNodeId = sceneExtract === null ? 'storyWriter' : 'sceneExtraction';

  for (const trace of readStoryV2PsycheTraces(input.subjectiveExtractMetadata)) {
    const nodeId = psycheExtractNodeId(trace.holderEntityId);
    recorder.addEdge(psycheParentNodeId, nodeId);
    recorder.recordNode({
      id: nodeId,
      kind: 'storyPsycheExtraction',
      title: `Экстракция психики: ${npcLabelsByEntityId.get(trace.holderEntityId) ?? trace.holderEntityId}`,
      status: 'success',
      details: {
        holderEntityId: trace.holderEntityId,
        ...(trace.model === undefined ? {} : { model: trace.model }),
      },
      payload: {
        input: { systemPrompt: trace.systemPrompt, userPrompt: trace.userPrompt },
        output: { rawResponse: trace.rawResponse },
      },
    });
  }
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

type StoryV2StageTraceModel = { readonly providerId: string; readonly model: string };

type StoryV2StageTrace = {
  readonly systemPrompt: string;
  readonly userPrompt: string;
  readonly rawResponse: string;
  // Ф1 model roles: фактические provider/model этого прохода, если стадия их прокинула в trace.
  readonly model?: StoryV2StageTraceModel;
};

type StoryV2ExtractBlock = {
  readonly status: string;
  readonly applied?: unknown;
  readonly error?: string;
  readonly trace: StoryV2StageTrace | null;
};

type StoryV2PsycheTrace = StoryV2StageTrace & { readonly holderEntityId: string };

function npcAgentNodeId(entityId: string): string {
  return `npcAgent:${entityId}`;
}

function psycheExtractNodeId(holderEntityId: string): string {
  return `psycheExtract:${holderEntityId}`;
}

function readStoryV2ExtractBlock(value: unknown): StoryV2ExtractBlock | null {
  if (!isTraceRecord(value) || typeof value.status !== 'string') {
    return null;
  }

  const applied = isTraceRecord(value.applied) ? value.applied : undefined;
  const error = typeof value.error === 'string' ? value.error : undefined;

  return {
    status: value.status,
    ...(applied === undefined ? {} : { applied }),
    ...(error === undefined ? {} : { error }),
    trace: readStoryV2StageTrace(value.trace),
  };
}

function readStoryV2PsycheTraces(value: unknown): readonly StoryV2PsycheTrace[] {
  if (!isTraceRecord(value) || !Array.isArray(value.traces)) {
    return [];
  }

  const traces: StoryV2PsycheTrace[] = [];

  for (const entry of value.traces) {
    if (!isTraceRecord(entry) || typeof entry.holderEntityId !== 'string') {
      continue;
    }

    const trace = readStoryV2StageTrace(entry);

    if (trace !== null) {
      traces.push({ ...trace, holderEntityId: entry.holderEntityId });
    }
  }

  return traces;
}

function readStoryV2StageTrace(value: unknown): StoryV2StageTrace | null {
  if (
    !isTraceRecord(value) ||
    typeof value.systemPrompt !== 'string' ||
    typeof value.userPrompt !== 'string' ||
    typeof value.rawResponse !== 'string'
  ) {
    return null;
  }

  const model = readStoryV2StageTraceModel(value.model);

  return {
    rawResponse: value.rawResponse,
    systemPrompt: value.systemPrompt,
    userPrompt: value.userPrompt,
    ...(model === null ? {} : { model }),
  };
}

function readStoryV2StageTraceModel(value: unknown): StoryV2StageTraceModel | null {
  if (!isTraceRecord(value) || typeof value.providerId !== 'string' || typeof value.model !== 'string') {
    return null;
  }

  return { providerId: value.providerId, model: value.model };
}

function isTraceRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
