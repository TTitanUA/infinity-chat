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

export type SearchMessagesInput = {
  readonly query: string;
  readonly projectId?: string;
  readonly sessionId?: string;
  readonly limit?: number;
};

export type MessagesRepository = {
  appendMessage(input: AppendMessageInput): Promise<MessageRow>;
  listRecentMessages(sessionId: string, limit: number): Promise<MessageRow[]>;
  searchMessages(input: SearchMessagesInput): Promise<MessageRow[]>;
};

export function createMessagesRepository(db: Kysely<InfinityDatabase>): MessagesRepository {
  return {
    appendMessage(input) {
      return db.transaction().execute(async (trx) => {
        const timestamp = nowIso();
        const order = await trx
          .selectFrom('messages')
          .select(sql<number>`COALESCE(MAX(order_index), -1) + 1`.as('next_order_index'))
          .where('project_id', '=', input.projectId)
          .where('session_id', '=', input.sessionId)
          .executeTakeFirstOrThrow();

        const message = await trx
          .insertInto('messages')
          .values({
            id: createId(),
            project_id: input.projectId,
            session_id: input.sessionId,
            order_index: order.next_order_index,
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

    async listRecentMessages(sessionId, limit) {
      const messages = await db
        .selectFrom('messages')
        .selectAll()
        .where('session_id', '=', sessionId)
        .orderBy('order_index', 'desc')
        .limit(limit)
        .execute();

      return messages.reverse();
    },

    async searchMessages(input) {
      const limit = input.limit ?? 20;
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
