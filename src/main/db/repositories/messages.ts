import { sql, type Kysely, type RawBuilder } from 'kysely';
import { createId, nowIso } from '../ids';
import { encodeJson } from '../json';
import type { InfinityDatabase, MessageRow } from '../schema';

export type AppendMessageInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly role: MessageRow['role'];
  readonly content: string;
  readonly status?: MessageRow['status'];
  readonly metadata?: unknown;
  readonly tokenCount?: number | null;
};

export type CreateStreamingAssistantMessageInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly metadata?: unknown;
};

export type UpdateMessageInput = {
  readonly id: string;
  readonly content?: string;
  readonly status?: MessageRow['status'];
  readonly metadata?: unknown;
  readonly tokenCount?: number | null;
};

export type SearchMessagesInput = {
  readonly query: string;
  readonly projectId?: string;
  readonly sessionId?: string;
  readonly limit?: number;
};

export type MessagesRepository = {
  appendMessage(input: AppendMessageInput): Promise<MessageRow>;
  createStreamingAssistantMessage(input: CreateStreamingAssistantMessageInput): Promise<MessageRow>;
  updateMessage(input: UpdateMessageInput): Promise<MessageRow>;
  listRecentMessages(sessionId: string, limit: number): Promise<MessageRow[]>;
  searchMessages(input: SearchMessagesInput): Promise<MessageRow[]>;
};

const DEFAULT_SEARCH_LIMIT = 20;
const MAX_MESSAGE_LIMIT = 100;

function normalizeLimit(limit: number): number {
  if (!Number.isFinite(limit) || limit <= 0) {
    throw new RangeError('Message query limit must be a positive finite number.');
  }

  return Math.min(Math.floor(limit), MAX_MESSAGE_LIMIT);
}

export function createMessagesRepository(db: Kysely<InfinityDatabase>): MessagesRepository {
  return {
    appendMessage(input) {
      return db.transaction().execute(async (trx) => {
        const timestamp = nowIso();

        // Stage 2 owns SQLite writes through one Electron main/backend connection.
        // Multi-connection writers may still need a future SQLITE_BUSY retry policy.
        const message = await trx
          .insertInto('messages')
          .values({
            id: createId(),
            project_id: input.projectId,
            session_id: input.sessionId,
            order_index: sql<number>`(
              SELECT COALESCE(MAX(order_index), -1) + 1
              FROM messages
              WHERE project_id = ${input.projectId}
                AND session_id = ${input.sessionId}
            )`,
            role: input.role,
            status: input.status ?? 'complete',
            content: input.content,
            metadata_json: encodeJson(input.metadata ?? {}),
            token_count: input.tokenCount ?? null,
            created_at: timestamp,
            updated_at: timestamp,
          })
          .returningAll()
          .executeTakeFirstOrThrow();

        await trx
          .updateTable('sessions')
          .set({
            last_message_at: timestamp,
            updated_at: timestamp,
          })
          .where('id', '=', input.sessionId)
          .where('project_id', '=', input.projectId)
          .execute();

        return message;
      });
    },

    createStreamingAssistantMessage(input) {
      return db.transaction().execute(async (trx) => {
        const timestamp = nowIso();

        return trx
          .insertInto('messages')
          .values({
            id: createId(),
            project_id: input.projectId,
            session_id: input.sessionId,
            order_index: sql<number>`(
              SELECT COALESCE(MAX(order_index), -1) + 1
              FROM messages
              WHERE project_id = ${input.projectId}
                AND session_id = ${input.sessionId}
            )`,
            role: 'assistant',
            status: 'streaming',
            content: '',
            metadata_json: encodeJson(input.metadata ?? {}),
            token_count: null,
            created_at: timestamp,
            updated_at: timestamp,
          })
          .returningAll()
          .executeTakeFirstOrThrow();
      });
    },

    async updateMessage(input) {
      const timestamp = nowIso();

      return db
        .updateTable('messages')
        .set({
          ...(input.content !== undefined ? { content: input.content } : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.metadata !== undefined ? { metadata_json: encodeJson(input.metadata) } : {}),
          ...(input.tokenCount !== undefined ? { token_count: input.tokenCount } : {}),
          updated_at: timestamp,
        })
        .where('id', '=', input.id)
        .returningAll()
        .executeTakeFirstOrThrow();
    },

    async listRecentMessages(sessionId, limit) {
      const normalizedLimit = normalizeLimit(limit);
      const messages = await db
        .selectFrom('messages')
        .selectAll()
        .where('session_id', '=', sessionId)
        .orderBy('order_index', 'desc')
        .limit(normalizedLimit)
        .execute();

      return messages.reverse();
    },

    async searchMessages(input) {
      const limit = normalizeLimit(input.limit ?? DEFAULT_SEARCH_LIMIT);
      const filters: RawBuilder<unknown>[] = [sql`messages_fts MATCH ${input.query}`];

      if (input.projectId) {
        filters.push(sql`m.project_id = ${input.projectId}`);
      }

      if (input.sessionId) {
        filters.push(sql`m.session_id = ${input.sessionId}`);
      }

      const result = await sql<MessageRow>`
        SELECT m.*
        FROM messages_fts
        INNER JOIN messages AS m ON m.id = messages_fts.message_id
        WHERE ${sql.join(filters, sql` AND `)}
        ORDER BY rank, m.created_at ASC, m.order_index ASC
        LIMIT ${limit}
      `.execute(db);

      return result.rows;
    },
  };
}
