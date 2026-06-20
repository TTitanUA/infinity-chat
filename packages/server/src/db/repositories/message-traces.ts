import type { Kysely } from 'kysely';
import { createId, nowIso } from '../ids';
import { jsonb } from '../json';
import type { ChatMessageTraceRow, InfinityDatabase, JsonValue } from '../schema';

export type UpsertMessageTraceInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly assistantMessageId: string;
  readonly runId: string;
  readonly graph: JsonValue;
};

export type GetMessageTraceInput = {
  readonly assistantMessageId: string;
  readonly sessionId: string;
};

export type MessageTracesRepository = {
  upsertTrace(input: UpsertMessageTraceInput): Promise<ChatMessageTraceRow>;
  getByAssistantMessageId(input: GetMessageTraceInput): Promise<ChatMessageTraceRow | null>;
  deleteByAssistantMessageId(assistantMessageId: string): Promise<number>;
  deleteBySessionId(sessionId: string): Promise<number>;
  deleteByProjectId(projectId: string): Promise<number>;
};

export function createMessageTracesRepository(
  db: Kysely<InfinityDatabase>,
): MessageTracesRepository {
  return {
    async upsertTrace(input) {
      const assistantMessage = await db
        .selectFrom('messages')
        .select('id')
        .where('id', '=', input.assistantMessageId)
        .where('project_id', '=', input.projectId)
        .where('session_id', '=', input.sessionId)
        .where('role', '=', 'assistant')
        .executeTakeFirst();

      if (assistantMessage === undefined) {
        throw new RangeError('Trace assistant message is unavailable.');
      }

      const timestamp = nowIso();

      return db
        .insertInto('chat_message_traces')
        .values({
          id: createId(),
          project_id: input.projectId,
          session_id: input.sessionId,
          assistant_message_id: input.assistantMessageId,
          run_id: input.runId,
          graph_json: jsonb(input.graph),
          created_at: timestamp,
        })
        .onConflict((oc) =>
          oc.column('assistant_message_id').doUpdateSet({
            run_id: input.runId,
            graph_json: jsonb(input.graph),
            created_at: timestamp,
          }),
        )
        .returningAll()
        .executeTakeFirstOrThrow();
    },

    async getByAssistantMessageId(input) {
      const row = await db
        .selectFrom('chat_message_traces')
        .selectAll()
        .where('assistant_message_id', '=', input.assistantMessageId)
        .where('session_id', '=', input.sessionId)
        .executeTakeFirst();

      return row ?? null;
    },

    async deleteByAssistantMessageId(assistantMessageId) {
      const result = await db
        .deleteFrom('chat_message_traces')
        .where('assistant_message_id', '=', assistantMessageId)
        .executeTakeFirst();

      return Number(result.numDeletedRows);
    },

    async deleteBySessionId(sessionId) {
      const result = await db
        .deleteFrom('chat_message_traces')
        .where('session_id', '=', sessionId)
        .executeTakeFirst();

      return Number(result.numDeletedRows);
    },

    async deleteByProjectId(projectId) {
      const result = await db
        .deleteFrom('chat_message_traces')
        .where('project_id', '=', projectId)
        .executeTakeFirst();

      return Number(result.numDeletedRows);
    },
  };
}
