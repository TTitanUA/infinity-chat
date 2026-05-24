import type { Repositories } from '@main/db/repositories';
import type { ChatMessageTraceRow, TimestampValue } from '@main/db/schema';
import {
  chatMessageTraceGraphSchema,
  ipcContracts,
  type IpcRequest,
  type IpcResponse,
} from '@shared/ipc';

export type MessageTracesServiceOptions = {
  readonly isDevelopment: boolean;
};

export type MessageTracesService = {
  get(input: IpcRequest<'messageTraces:get'>): Promise<IpcResponse<'messageTraces:get'>>;
};

const TRACE_UNAVAILABLE_MESSAGE = 'Трейс ответа недоступен.';

export function createMessageTracesService(
  repositories: Repositories,
  options: MessageTracesServiceOptions,
): MessageTracesService {
  return {
    async get(input) {
      if (!options.isDevelopment) {
        return null;
      }

      const parsed = ipcContracts['messageTraces:get'].input.parse(input);
      const message = await repositories.messages.getMessage(parsed.assistantMessageId);

      if (
        message === null ||
        message.session_id !== parsed.sessionId ||
        message.role !== 'assistant'
      ) {
        throw new RangeError(TRACE_UNAVAILABLE_MESSAGE);
      }

      const trace = await repositories.messageTraces.getByAssistantMessageId({
        assistantMessageId: parsed.assistantMessageId,
        sessionId: parsed.sessionId,
      });

      return trace === null ? null : mapMessageTrace(trace);
    },
  };
}

function mapMessageTrace(trace: ChatMessageTraceRow): IpcResponse<'messageTraces:get'> {
  return {
    id: trace.id,
    projectId: trace.project_id,
    sessionId: trace.session_id,
    assistantMessageId: trace.assistant_message_id,
    runId: trace.run_id,
    createdAt: timestampToIso(trace.created_at),
    graph: chatMessageTraceGraphSchema.parse(trace.graph_json),
  };
}

function timestampToIso(value: TimestampValue): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
