import type { MessageTraceRecorder } from '@main/chat';
import type {
  CopilotDispatcherDecision,
  CopilotOperationKind,
} from '@shared/story-copilot';
import type { StoryStageTrace } from './story-llm-json';

/**
 * Граф трассы хода соавтора (Ф5) — по образцу `recordStoryV2TraceGraph`
 * (story-runtime-narrator-trace.ts): узлы стадий цепочкой рёбер userInput → retrieval → dispatcher
 * → operationStage(1) → operationStage(2) → ... Персист графа НЕ входит в эту функцию — это делает
 * `persistStoryTraceSafely` на этапе Б, после того как recorder заполнен целиком.
 */

const COPILOT_USER_INPUT_PREVIEW_MAX = 2000;

export function recordCopilotTraceGraph(
  recorder: MessageTraceRecorder,
  input: {
    readonly userMessage: string;
    readonly recall?: { readonly query: string; readonly canonFound: boolean; readonly memoryCount: number };
    readonly dispatcherTraces: readonly StoryStageTrace[];
    readonly decision: CopilotDispatcherDecision | null;
    readonly dispatcherError?: string;
    readonly operation?: {
      readonly kind: CopilotOperationKind;
      readonly traces: readonly StoryStageTrace[];
      readonly proposalId?: string;
      readonly error?: string;
    };
  },
): void {
  recorder.recordNode({
    id: 'userInput',
    kind: 'userInput',
    title: 'Сообщение автора',
    status: 'success',
    details: { contentLength: input.userMessage.length },
    payload: { content: truncateForTrace(input.userMessage, COPILOT_USER_INPUT_PREVIEW_MAX) },
  });

  recorder.addEdge('userInput', 'storyRetrieval');
  recorder.recordNode({
    id: 'storyRetrieval',
    kind: 'storyRetrieval',
    title: 'Добор данных (recall)',
    status: input.recall === undefined ? 'skipped' : 'success',
    details:
      input.recall === undefined
        ? {}
        : {
            query: input.recall.query,
            canonFound: input.recall.canonFound,
            memoryCount: input.recall.memoryCount,
          },
  });

  const lastDispatcherTrace = input.dispatcherTraces[input.dispatcherTraces.length - 1] ?? null;

  recorder.addEdge('storyRetrieval', 'copilotDispatcher');
  recorder.recordNode({
    id: 'copilotDispatcher',
    kind: 'copilotDispatcher',
    title: 'Диспетчер',
    status: input.decision === null ? 'error' : 'success',
    details: {
      attempts: input.dispatcherTraces.length,
      ...(input.decision === null ? {} : { decision: input.decision }),
      ...(input.dispatcherError === undefined ? {} : { error: input.dispatcherError }),
      ...(lastDispatcherTrace?.model === undefined ? {} : { model: lastDispatcherTrace.model }),
    },
    payload: {
      input:
        lastDispatcherTrace === null
          ? null
          : { systemPrompt: lastDispatcherTrace.systemPrompt, userPrompt: lastDispatcherTrace.userPrompt },
      output: lastDispatcherTrace?.rawResponse ?? null,
    },
  });

  const operation = input.operation;

  if (operation === undefined) {
    return;
  }

  // Операция, упавшая ДО первого LLM-вызова (не указана сущность, пустой чек-лист и т.п.), не
  // оставила ни одной стадийной трассы — без этого узла её ошибка была бы не видна в графе вовсе.
  if (operation.traces.length === 0) {
    recorder.addEdge('copilotDispatcher', 'copilotOperationStage:0');
    recorder.recordNode({
      id: 'copilotOperationStage:0',
      kind: 'copilotOperationStage',
      title: `Операция ${operation.kind}`,
      status: operation.error === undefined ? 'skipped' : 'error',
      details: {
        operation: operation.kind,
        ...(operation.error === undefined ? {} : { error: operation.error }),
      },
    });

    return;
  }

  let previousNodeId = 'copilotDispatcher';

  operation.traces.forEach((trace, index) => {
    const nodeId = `copilotOperationStage:${index}`;
    const isLast = index === operation.traces.length - 1;

    recorder.addEdge(previousNodeId, nodeId);
    recorder.recordNode({
      id: nodeId,
      kind: 'copilotOperationStage',
      title: `Операция ${operation.kind} — стадия ${index + 1}`,
      status: isLast && operation.error !== undefined ? 'error' : 'success',
      details: {
        operation: operation.kind,
        stage: index + 1,
        ...(isLast && operation.proposalId !== undefined ? { proposalId: operation.proposalId } : {}),
        ...(isLast && operation.error !== undefined ? { error: operation.error } : {}),
        ...(trace.model === undefined ? {} : { model: trace.model }),
      },
      payload: {
        input: { systemPrompt: trace.systemPrompt, userPrompt: trace.userPrompt },
        output: trace.rawResponse,
      },
    });

    previousNodeId = nodeId;
  });
}

function truncateForTrace(value: string, maxLength: number): string {
  return value.length > maxLength ? `${value.slice(0, maxLength)}...[truncated]` : value;
}
