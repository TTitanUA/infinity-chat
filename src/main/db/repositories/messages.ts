import { sql, type Kysely, type RawBuilder } from 'kysely';
import {
  normalizeMessageSearchQuery,
  SEARCH_HIT_CLOSE,
  SEARCH_HIT_OPEN,
} from '@main/search/message-search';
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
  readonly role?: MessageRow['role'];
  readonly limit?: number;
  readonly contextLimit?: number;
};

export type ListMessagePageInput = {
  readonly sessionId: string;
  readonly beforeOrderIndex?: number;
  readonly limit?: number;
};

export type GetMessagesAroundInput = {
  readonly messageId: string;
  readonly beforeLimit?: number;
  readonly afterLimit?: number;
};

export type MessagePage = {
  readonly messages: MessageRow[];
  readonly pageInfo: {
    readonly oldestOrderIndex: number | null;
    readonly newestOrderIndex: number | null;
    readonly hasMoreBefore: boolean;
    readonly hasMoreAfter: boolean;
    readonly targetMessageId?: string | null;
  };
};

export type MessageSearchResult = {
  readonly message: MessageRow;
  readonly rank: number;
  readonly snippet: string;
  readonly contextBefore: MessageRow[];
  readonly contextAfter: MessageRow[];
};

export type MessagesRepository = {
  appendMessage(input: AppendMessageInput): Promise<MessageRow>;
  createStreamingAssistantMessage(input: CreateStreamingAssistantMessageInput): Promise<MessageRow>;
  updateMessage(input: UpdateMessageInput): Promise<MessageRow>;
  listRecentMessages(sessionId: string, limit: number): Promise<MessageRow[]>;
  listMessagePage(input: ListMessagePageInput): Promise<MessagePage>;
  getMessagesAround(input: GetMessagesAroundInput): Promise<MessagePage>;
  searchMessages(input: SearchMessagesInput): Promise<MessageSearchResult[]>;
};

const DEFAULT_SEARCH_LIMIT = 20;
const DEFAULT_MESSAGE_PAGE_LIMIT = 50;
const DEFAULT_CONTEXT_LIMIT = 2;
const MAX_MESSAGE_LIMIT = 100;
const MAX_CONTEXT_LIMIT = 5;

function normalizeLimit(limit: number): number {
  if (!Number.isFinite(limit) || limit <= 0) {
    throw new RangeError('Message query limit must be a positive finite number.');
  }

  return Math.min(Math.floor(limit), MAX_MESSAGE_LIMIT);
}

function normalizeContextLimit(limit: number | undefined): number {
  if (limit === undefined) {
    return DEFAULT_CONTEXT_LIMIT;
  }

  if (!Number.isFinite(limit) || limit < 0) {
    throw new RangeError('Message context limit must be a non-negative finite number.');
  }

  return Math.min(Math.floor(limit), MAX_CONTEXT_LIMIT);
}

function buildMessagePage(
  messages: MessageRow[],
  hasMoreBefore: boolean,
  hasMoreAfter: boolean,
  targetMessageId?: string | null,
): MessagePage {
  return {
    messages,
    pageInfo: {
      oldestOrderIndex: messages[0]?.order_index ?? null,
      newestOrderIndex: messages.at(-1)?.order_index ?? null,
      hasMoreBefore,
      hasMoreAfter,
      ...(targetMessageId !== undefined ? { targetMessageId } : {}),
    },
  };
}

async function hasMessageBefore(
  db: Kysely<InfinityDatabase>,
  sessionId: string,
  orderIndex: number,
): Promise<boolean> {
  const row = await db
    .selectFrom('messages')
    .select('id')
    .where('session_id', '=', sessionId)
    .where('order_index', '<', orderIndex)
    .limit(1)
    .executeTakeFirst();

  return row !== undefined;
}

async function hasMessageAfter(
  db: Kysely<InfinityDatabase>,
  sessionId: string,
  orderIndex: number,
): Promise<boolean> {
  const row = await db
    .selectFrom('messages')
    .select('id')
    .where('session_id', '=', sessionId)
    .where('order_index', '>', orderIndex)
    .limit(1)
    .executeTakeFirst();

  return row !== undefined;
}

async function listContextBefore(
  db: Kysely<InfinityDatabase>,
  message: MessageRow,
  limit: number,
): Promise<MessageRow[]> {
  if (limit === 0) {
    return [];
  }

  const rows = await db
    .selectFrom('messages')
    .selectAll()
    .where('session_id', '=', message.session_id)
    .where('order_index', '<', message.order_index)
    .orderBy('order_index', 'desc')
    .limit(limit)
    .execute();

  return rows.reverse();
}

async function listContextAfter(
  db: Kysely<InfinityDatabase>,
  message: MessageRow,
  limit: number,
): Promise<MessageRow[]> {
  if (limit === 0) {
    return [];
  }

  return db
    .selectFrom('messages')
    .selectAll()
    .where('session_id', '=', message.session_id)
    .where('order_index', '>', message.order_index)
    .orderBy('order_index', 'asc')
    .limit(limit)
    .execute();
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

    async listMessagePage(input) {
      const limit = normalizeLimit(input.limit ?? DEFAULT_MESSAGE_PAGE_LIMIT);
      let query = db
        .selectFrom('messages')
        .selectAll()
        .where('session_id', '=', input.sessionId)
        .orderBy('order_index', 'desc')
        .limit(limit);

      if (input.beforeOrderIndex !== undefined) {
        query = query.where('order_index', '<', input.beforeOrderIndex);
      }

      const messages = (await query.execute()).reverse();

      if (messages.length === 0) {
        return buildMessagePage([], false, input.beforeOrderIndex !== undefined);
      }

      const firstMessage = messages[0];

      if (!firstMessage) {
        return buildMessagePage([], false, input.beforeOrderIndex !== undefined);
      }

      const oldestOrderIndex = firstMessage.order_index;
      const newestOrderIndex = messages.at(-1)?.order_index ?? oldestOrderIndex;

      return buildMessagePage(
        messages,
        await hasMessageBefore(db, input.sessionId, oldestOrderIndex),
        await hasMessageAfter(db, input.sessionId, newestOrderIndex),
      );
    },

    async getMessagesAround(input) {
      const beforeLimit = normalizeLimit(input.beforeLimit ?? 40);
      const afterLimit = normalizeLimit(input.afterLimit ?? 20);
      const target = await db
        .selectFrom('messages')
        .selectAll()
        .where('id', '=', input.messageId)
        .executeTakeFirstOrThrow();
      const contextBefore = await listContextBefore(db, target, beforeLimit);
      const contextAfter = await listContextAfter(db, target, afterLimit);
      const messages = [...contextBefore, target, ...contextAfter];
      const oldestOrderIndex = messages[0]?.order_index ?? target.order_index;
      const newestOrderIndex = messages.at(-1)?.order_index ?? target.order_index;

      return buildMessagePage(
        messages,
        await hasMessageBefore(db, target.session_id, oldestOrderIndex),
        await hasMessageAfter(db, target.session_id, newestOrderIndex),
        target.id,
      );
    },

    async searchMessages(input) {
      const limit = normalizeLimit(input.limit ?? DEFAULT_SEARCH_LIMIT);
      const contextLimit = normalizeContextLimit(input.contextLimit);
      const normalizedQuery = normalizeMessageSearchQuery(input.query);

      if (normalizedQuery === null) {
        return [];
      }

      const filters: RawBuilder<unknown>[] = [sql`messages_fts MATCH ${normalizedQuery}`];

      if (input.projectId) {
        filters.push(sql`m.project_id = ${input.projectId}`);
      }

      if (input.sessionId) {
        filters.push(sql`m.session_id = ${input.sessionId}`);
      }

      if (input.role) {
        filters.push(sql`m.role = ${input.role}`);
      }

      const result = await sql<{
        id: string;
        project_id: string;
        session_id: string;
        order_index: number;
        role: MessageRow['role'];
        status: MessageRow['status'];
        content: string;
        metadata_json: string;
        token_count: number | null;
        created_at: string;
        updated_at: string;
        rank: number;
        snippet: string;
      }>`
        SELECT
          m.*,
          rank,
          snippet(messages_fts, 4, ${SEARCH_HIT_OPEN}, ${SEARCH_HIT_CLOSE}, '...', 12) AS snippet
        FROM messages_fts
        INNER JOIN messages AS m ON m.id = messages_fts.message_id
        WHERE ${sql.join(filters, sql` AND `)}
        ORDER BY rank, m.created_at ASC, m.order_index ASC
        LIMIT ${limit}
      `.execute(db);

      return Promise.all(
        result.rows.map(async ({ rank, snippet, ...message }) => ({
          message,
          rank,
          snippet,
          contextBefore: await listContextBefore(db, message, contextLimit),
          contextAfter: await listContextAfter(db, message, contextLimit),
        })),
      );
    },
  };
}
