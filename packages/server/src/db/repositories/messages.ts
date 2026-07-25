import { sql, type Kysely, type Transaction } from 'kysely';
import { searchMessageRows } from '../postgres-search';
import { createId, nowIso } from '../ids';
import { decodeJson, jsonb } from '../json';
import type { InfinityDatabase, MessageRow } from '../schema';
import { storySceneSessionSettingsSchema } from '@shared/story-settings';

export type AppendMessageInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly role: MessageRow['role'];
  readonly content: string;
  readonly status?: MessageRow['status'];
  readonly metadata?: unknown;
  readonly tokenCount?: number | null;
  readonly requireStoryScenePlayable?: boolean;
};

export type CreateStreamingAssistantMessageInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly metadata?: unknown;
  readonly requireStoryScenePlayable?: boolean;
};

export type UpdateMessageInput = {
  readonly id: string;
  readonly content?: string;
  readonly status?: MessageRow['status'];
  readonly metadata?: unknown;
  readonly tokenCount?: number | null;
};

export type UpdateMessageContentInput = {
  readonly id: string;
  readonly sessionId: string;
  readonly content: string;
  readonly tokenCount?: number | null;
};

export type DeleteMessageInput = {
  readonly id: string;
  readonly sessionId: string;
};

export type DeleteMessagesAfterInput = {
  readonly sessionId: string;
  readonly messageId: string;
};

export type FindNearestCompleteUserBeforeInput = {
  readonly sessionId: string;
  readonly orderIndex: number;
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

export type ListCompletedMessagesBeforeRecentWindowInput = {
  readonly sessionId: string;
  readonly recentWindow: number;
  readonly limit: number;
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
  withSessionMessageOrderLock<T>(sessionId: string, operation: () => Promise<T>): Promise<T>;
  updateMessage(input: UpdateMessageInput): Promise<MessageRow>;
  getMessage(id: string): Promise<MessageRow | null>;
  hasActiveMessagesForSession(sessionId: string): Promise<boolean>;
  updateMessageContent(input: UpdateMessageContentInput): Promise<MessageRow | null>;
  deleteMessage(input: DeleteMessageInput): Promise<MessageRow | null>;
  deleteMessagesAfter(input: DeleteMessagesAfterInput): Promise<number>;
  // Сообщения СТРОГО ПОСЛЕ якоря (выкидываемая ветка при регенерации/откате). Читается ДО
  // deleteMessagesAfter — чтобы откатить write-back'и ветки, пока message-ссылки ещё целы.
  listMessagesAfter(input: DeleteMessagesAfterInput): Promise<MessageRow[]>;
  findNearestCompleteUserBefore(
    input: FindNearestCompleteUserBeforeInput,
  ): Promise<MessageRow | null>;
  listRecentMessages(sessionId: string, limit: number): Promise<MessageRow[]>;
  listCompletedMessagesBeforeRecentWindow(
    input: ListCompletedMessagesBeforeRecentWindowInput,
  ): Promise<MessageRow[]>;
  listMessagePage(input: ListMessagePageInput): Promise<MessagePage>;
  getMessagesAround(input: GetMessagesAroundInput): Promise<MessagePage>;
  searchMessages(input: SearchMessagesInput): Promise<MessageSearchResult[]>;
};

const DEFAULT_SEARCH_LIMIT = 20;
const DEFAULT_MESSAGE_PAGE_LIMIT = 50;
const DEFAULT_CONTEXT_LIMIT = 2;
const MAX_MESSAGE_LIMIT = 100;
const MAX_CONTEXT_LIMIT = 5;
const MAX_SUMMARY_MESSAGE_LIMIT = 500;

const MESSAGE_ROW_COLUMNS = [
  'id',
  'project_id',
  'session_id',
  'order_index',
  'role',
  'status',
  'content',
  'metadata_json',
  'token_count',
  'created_at',
  'updated_at',
] as const;

function normalizeLimit(limit: number): number {
  if (!Number.isFinite(limit) || limit <= 0) {
    throw new RangeError('Message query limit must be a positive finite number.');
  }

  return Math.min(Math.floor(limit), MAX_MESSAGE_LIMIT);
}

function normalizeRecentWindow(recentWindow: number): number {
  if (!Number.isFinite(recentWindow) || recentWindow < 0) {
    throw new RangeError('Recent message window must be a non-negative finite number.');
  }

  return Math.floor(recentWindow);
}

function normalizeSummaryMessageLimit(limit: number): number {
  if (!Number.isFinite(limit) || limit <= 0) {
    throw new RangeError('Summary message query limit must be a positive finite number.');
  }

  return Math.min(Math.floor(limit), MAX_SUMMARY_MESSAGE_LIMIT);
}

function toMessageRow(row: MessageRow): MessageRow {
  return {
    id: row.id,
    project_id: row.project_id,
    session_id: row.session_id,
    order_index: row.order_index,
    role: row.role,
    status: row.status,
    content: row.content,
    metadata_json: row.metadata_json,
    token_count: row.token_count,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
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
    .select(MESSAGE_ROW_COLUMNS)
    .where('session_id', '=', message.session_id)
    .where('order_index', '<', message.order_index)
    .orderBy('order_index', 'desc')
    .limit(limit)
    .execute();

  return rows.map(toMessageRow).reverse();
}

async function listContextAfter(
  db: Kysely<InfinityDatabase>,
  message: MessageRow,
  limit: number,
): Promise<MessageRow[]> {
  if (limit === 0) {
    return [];
  }

  const rows = await db
    .selectFrom('messages')
    .select(MESSAGE_ROW_COLUMNS)
    .where('session_id', '=', message.session_id)
    .where('order_index', '>', message.order_index)
    .orderBy('order_index', 'asc')
    .limit(limit)
    .execute();

  return rows.map(toMessageRow);
}

async function lockSessionMessageOrder(
  db: Transaction<InfinityDatabase>,
  sessionId: string,
): Promise<void> {
  await sql`SELECT pg_advisory_xact_lock(1947337041, hashtext(${sessionId}))`.execute(db);
}

async function requirePlayableStoryScene(
  db: Transaction<InfinityDatabase>,
  input: Pick<AppendMessageInput, 'projectId' | 'sessionId'>,
): Promise<void> {
  const session = await db
    .selectFrom('sessions')
    .select(['settings_json'])
    .where('id', '=', input.sessionId)
    .where('project_id', '=', input.projectId)
    .forUpdate()
    .executeTakeFirstOrThrow();
  const settings = decodeJson<unknown>(session.settings_json);

  if (!isRecord(settings) || !isRecord(settings.story)) {
    throw new RangeError('Сессия не является сценой истории.');
  }

  const parsed = storySceneSessionSettingsSchema.safeParse(settings.story);

  if (!parsed.success) {
    throw new RangeError('Сессия не является сценой истории.');
  }

  if (parsed.data.phase === 'completed') {
    throw new RangeError('Сцена уже завершена.');
  }

  // Посекционный сбор завершения: ходы заморожены, пока сбор не финализирован или не отменён —
  // иначе собранные партиалы молча протухнут.
  if (parsed.data.phase === 'completing') {
    throw new RangeError('Идёт сбор итогов сцены — завершите или отмените его на экране завершения.');
  }

  if (
    (parsed.data.phase !== 'ready' && parsed.data.phase !== 'playing') ||
    parsed.data.preparationRequired ||
    parsed.data.sceneSetup?.confirmed !== true
  ) {
    throw new RangeError('Сцена еще не готова.');
  }
}

export function createMessagesRepository(db: Kysely<InfinityDatabase>): MessagesRepository {
  return {
    appendMessage(input) {
      return db.transaction().execute(async (trx) => {
        const timestamp = nowIso();

        await lockSessionMessageOrder(trx, input.sessionId);
        if (input.requireStoryScenePlayable === true) {
          await requirePlayableStoryScene(trx, input);
        }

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
            metadata_json: jsonb(input.metadata ?? {}),
            token_count: input.tokenCount ?? null,
            created_at: timestamp,
            updated_at: timestamp,
          })
          .returning(MESSAGE_ROW_COLUMNS)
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

        return toMessageRow(message);
      });
    },

    createStreamingAssistantMessage(input) {
      return db.transaction().execute(async (trx) => {
        const timestamp = nowIso();

        await lockSessionMessageOrder(trx, input.sessionId);
        if (input.requireStoryScenePlayable === true) {
          await requirePlayableStoryScene(trx, input);
        }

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
            role: 'assistant',
            status: 'streaming',
            content: '',
            metadata_json: jsonb(input.metadata ?? {}),
            token_count: null,
            created_at: timestamp,
            updated_at: timestamp,
          })
          .returning(MESSAGE_ROW_COLUMNS)
          .executeTakeFirstOrThrow();

        return toMessageRow(message);
      });
    },

    withSessionMessageOrderLock(sessionId, operation) {
      return db.transaction().execute(async (trx) => {
        await lockSessionMessageOrder(trx, sessionId);

        return operation();
      });
    },

    async updateMessage(input) {
      const timestamp = nowIso();

      const message = await db
        .updateTable('messages')
        .set({
          ...(input.content !== undefined ? { content: input.content } : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.metadata !== undefined ? { metadata_json: jsonb(input.metadata) } : {}),
          ...(input.tokenCount !== undefined ? { token_count: input.tokenCount } : {}),
          updated_at: timestamp,
        })
        .where('id', '=', input.id)
        .returning(MESSAGE_ROW_COLUMNS)
        .executeTakeFirstOrThrow();

      return toMessageRow(message);
    },

    async getMessage(id) {
      const message = await db
        .selectFrom('messages')
        .select(MESSAGE_ROW_COLUMNS)
        .where('id', '=', id)
        .executeTakeFirst();

      return message === undefined ? null : toMessageRow(message);
    },

    async hasActiveMessagesForSession(sessionId) {
      const row = await db
        .selectFrom('messages')
        .select('id')
        .where('session_id', '=', sessionId)
        .where('status', 'in', ['pending', 'streaming'])
        .limit(1)
        .executeTakeFirst();

      return row !== undefined;
    },

    async updateMessageContent(input) {
      const timestamp = nowIso();
      const message = await db
        .updateTable('messages')
        .set({
          content: input.content,
          ...(input.tokenCount !== undefined ? { token_count: input.tokenCount } : {}),
          updated_at: timestamp,
        })
        .where('id', '=', input.id)
        .where('session_id', '=', input.sessionId)
        .returning(MESSAGE_ROW_COLUMNS)
        .executeTakeFirst();

      return message === undefined ? null : toMessageRow(message);
    },

    async deleteMessage(input) {
      const message = await db
        .deleteFrom('messages')
        .where('id', '=', input.id)
        .where('session_id', '=', input.sessionId)
        .returning(MESSAGE_ROW_COLUMNS)
        .executeTakeFirst();

      return message === undefined ? null : toMessageRow(message);
    },

    async listMessagesAfter(input) {
      const target = await db
        .selectFrom('messages')
        .select(['order_index'])
        .where('id', '=', input.messageId)
        .where('session_id', '=', input.sessionId)
        .executeTakeFirst();

      if (target === undefined) {
        return [];
      }

      const rows = await db
        .selectFrom('messages')
        .select(MESSAGE_ROW_COLUMNS)
        .where('session_id', '=', input.sessionId)
        .where('order_index', '>', target.order_index)
        .orderBy('order_index', 'asc')
        .execute();

      return rows.map(toMessageRow);
    },

    async deleteMessagesAfter(input) {
      return db.transaction().execute(async (trx) => {
        const target = await trx
          .selectFrom('messages')
          .select(['order_index'])
          .where('id', '=', input.messageId)
          .where('session_id', '=', input.sessionId)
          .executeTakeFirst();

        if (target === undefined) {
          return 0;
        }

        const result = await trx
          .deleteFrom('messages')
          .where('session_id', '=', input.sessionId)
          .where('order_index', '>', target.order_index)
          .executeTakeFirst();

        return Number(result.numDeletedRows);
      });
    },

    async findNearestCompleteUserBefore(input) {
      const message = await db
        .selectFrom('messages')
        .select(MESSAGE_ROW_COLUMNS)
        .where('session_id', '=', input.sessionId)
        .where('order_index', '<', input.orderIndex)
        .where('role', '=', 'user')
        .where('status', '=', 'complete')
        .orderBy('order_index', 'desc')
        .limit(1)
        .executeTakeFirst();

      return message === undefined ? null : toMessageRow(message);
    },

    async listRecentMessages(sessionId, limit) {
      const normalizedLimit = normalizeLimit(limit);
      const messages = await db
        .selectFrom('messages')
        .select(MESSAGE_ROW_COLUMNS)
        .where('session_id', '=', sessionId)
        .orderBy('order_index', 'desc')
        .limit(normalizedLimit)
        .execute();

      return messages.map(toMessageRow).reverse();
    },

    async listCompletedMessagesBeforeRecentWindow(input) {
      const recentWindow = normalizeRecentWindow(input.recentWindow);
      const limit = normalizeSummaryMessageLimit(input.limit);
      const messages = await db
        .selectFrom('messages')
        .select(MESSAGE_ROW_COLUMNS)
        .where('session_id', '=', input.sessionId)
        .where('status', '=', 'complete')
        .where('role', 'in', ['user', 'assistant'])
        .orderBy('order_index', 'desc')
        .offset(recentWindow)
        .limit(limit)
        .execute();

      return messages.map(toMessageRow).reverse();
    },

    async listMessagePage(input) {
      const limit = normalizeLimit(input.limit ?? DEFAULT_MESSAGE_PAGE_LIMIT);
      let query = db
        .selectFrom('messages')
        .select(MESSAGE_ROW_COLUMNS)
        .where('session_id', '=', input.sessionId)
        .orderBy('order_index', 'desc')
        .limit(limit);

      if (input.beforeOrderIndex !== undefined) {
        query = query.where('order_index', '<', input.beforeOrderIndex);
      }

      const messages = (await query.execute()).map(toMessageRow).reverse();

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
        .select(MESSAGE_ROW_COLUMNS)
        .where('id', '=', input.messageId)
        .executeTakeFirstOrThrow();
      const targetMessage = toMessageRow(target);
      const contextBefore = await listContextBefore(db, targetMessage, beforeLimit);
      const contextAfter = await listContextAfter(db, targetMessage, afterLimit);
      const messages = [...contextBefore, targetMessage, ...contextAfter];
      const oldestOrderIndex = messages[0]?.order_index ?? targetMessage.order_index;
      const newestOrderIndex = messages.at(-1)?.order_index ?? targetMessage.order_index;

      return buildMessagePage(
        messages,
        await hasMessageBefore(db, targetMessage.session_id, oldestOrderIndex),
        await hasMessageAfter(db, targetMessage.session_id, newestOrderIndex),
        targetMessage.id,
      );
    },

    async searchMessages(input) {
      const limit = normalizeLimit(input.limit ?? DEFAULT_SEARCH_LIMIT);
      const contextLimit = normalizeContextLimit(input.contextLimit);
      const hits = await searchMessageRows(db, {
        query: input.query,
        limit,
        ...(input.projectId !== undefined ? { projectId: input.projectId } : {}),
        ...(input.sessionId !== undefined ? { sessionId: input.sessionId } : {}),
        ...(input.role !== undefined ? { role: input.role } : {}),
      });

      return Promise.all(
        hits.map(async (hit) => ({
          message: hit.message,
          rank: hit.rank,
          snippet: hit.snippet,
          contextBefore: await listContextBefore(db, hit.message, contextLimit),
          contextAfter: await listContextAfter(db, hit.message, contextLimit),
        })),
      );
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
