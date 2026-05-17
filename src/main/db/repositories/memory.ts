import type { Kysely } from 'kysely';
import { createId, nowIso } from '../ids';
import { encodeJson } from '../json';
import type {
  InfinityDatabase,
  MemoryCandidateRow,
  MemoryEventRow,
  MemoryItemRow,
} from '../schema';

export type CreateMemoryItemInput = {
  readonly scopeType: MemoryItemRow['scope_type'];
  readonly projectId?: string | null;
  readonly sessionId?: string | null;
  readonly type: MemoryItemRow['type'];
  readonly priority?: number;
  readonly content: string;
  readonly sourceType?: MemoryItemRow['source_type'];
  readonly sourceMessageId?: string | null;
  readonly sourceFileId?: string | null;
  readonly pinned?: boolean;
  readonly confidence?: number | null;
  readonly metadata?: unknown;
};

export type AddMemoryEventInput = {
  readonly eventType: string;
  readonly memoryItemId?: string | null;
  readonly projectId?: string | null;
  readonly sessionId?: string | null;
  readonly payload?: unknown;
};

export type CreateMemoryCandidateInput = {
  readonly scopeType: MemoryCandidateRow['scope_type'];
  readonly projectId?: string | null;
  readonly sessionId?: string | null;
  readonly type: MemoryCandidateRow['type'];
  readonly content: string;
  readonly confidence?: number | null;
  readonly sourceType?: MemoryCandidateRow['source_type'];
  readonly sourceMessageId?: string | null;
  readonly sourceFileId?: string | null;
  readonly metadata?: unknown;
};

export type ListActiveMemoryInput = {
  readonly scopeType: MemoryItemRow['scope_type'];
  readonly projectId?: string;
  readonly sessionId?: string;
  readonly sourceFileId?: string;
};

export type MemoryRepository = {
  createMemoryItem(input: CreateMemoryItemInput): Promise<MemoryItemRow>;
  addMemoryEvent(input: AddMemoryEventInput): Promise<MemoryEventRow>;
  createMemoryCandidate(input: CreateMemoryCandidateInput): Promise<MemoryCandidateRow>;
  updateCandidateStatus(
    id: string,
    status: MemoryCandidateRow['status'],
  ): Promise<MemoryCandidateRow>;
  listActiveMemory(input: ListActiveMemoryInput): Promise<MemoryItemRow[]>;
};

type MemoryScopeInput = {
  readonly scopeType?: MemoryItemRow['scope_type'];
  readonly projectId?: string | null;
  readonly sessionId?: string | null;
  readonly sourceFileId?: string | null;
};

function validateMemoryScope(input: MemoryScopeInput): void {
  if (!input.scopeType) {
    throw new Error('Memory scopeType is required.');
  }

  if (input.scopeType === 'project' && !input.projectId) {
    throw new Error('Project memory scope requires projectId.');
  }

  if (input.scopeType === 'session') {
    if (!input.projectId) {
      throw new Error('Session memory scope requires projectId.');
    }

    if (!input.sessionId) {
      throw new Error('Session memory scope requires sessionId.');
    }
  }

  if (input.scopeType === 'file' && !input.sourceFileId) {
    throw new Error('File memory scope requires sourceFileId.');
  }
}

export function createMemoryRepository(db: Kysely<InfinityDatabase>): MemoryRepository {
  return {
    async createMemoryItem(input) {
      validateMemoryScope(input);

      const timestamp = nowIso();

      return db
        .insertInto('memory_items')
        .values({
          id: createId(),
          scope_type: input.scopeType,
          project_id: input.projectId ?? null,
          session_id: input.sessionId ?? null,
          type: input.type,
          status: 'active',
          priority: input.priority ?? 0,
          content: input.content,
          source_type: input.sourceType ?? 'manual',
          source_message_id: input.sourceMessageId ?? null,
          source_file_id: input.sourceFileId ?? null,
          pinned: input.pinned ? 1 : 0,
          confidence: input.confidence ?? null,
          metadata_json: encodeJson(input.metadata ?? {}),
          created_at: timestamp,
          updated_at: timestamp,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
    },

    async addMemoryEvent(input) {
      return db
        .insertInto('memory_events')
        .values({
          id: createId(),
          memory_item_id: input.memoryItemId ?? null,
          project_id: input.projectId ?? null,
          session_id: input.sessionId ?? null,
          event_type: input.eventType,
          payload_json: encodeJson(input.payload ?? {}),
          created_at: nowIso(),
        })
        .returningAll()
        .executeTakeFirstOrThrow();
    },

    async createMemoryCandidate(input) {
      validateMemoryScope(input);

      const timestamp = nowIso();

      return db
        .insertInto('memory_candidates')
        .values({
          id: createId(),
          scope_type: input.scopeType,
          project_id: input.projectId ?? null,
          session_id: input.sessionId ?? null,
          type: input.type,
          content: input.content,
          confidence: input.confidence ?? null,
          source_type: input.sourceType ?? 'message',
          source_message_id: input.sourceMessageId ?? null,
          source_file_id: input.sourceFileId ?? null,
          status: 'pending',
          metadata_json: encodeJson(input.metadata ?? {}),
          created_at: timestamp,
          updated_at: timestamp,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
    },

    updateCandidateStatus(id, status) {
      return db
        .updateTable('memory_candidates')
        .set({
          status,
          updated_at: nowIso(),
        })
        .where('id', '=', id)
        .returningAll()
        .executeTakeFirstOrThrow();
    },

    async listActiveMemory(input) {
      validateMemoryScope(input);

      let query = db
        .selectFrom('memory_items')
        .selectAll()
        .where('status', '=', 'active')
        .where('scope_type', '=', input.scopeType);

      if (input.projectId !== undefined) {
        query = query.where('project_id', '=', input.projectId);
      }

      if (input.sessionId !== undefined) {
        query = query.where('session_id', '=', input.sessionId);
      }

      if (input.sourceFileId !== undefined) {
        query = query.where('source_file_id', '=', input.sourceFileId);
      }

      return query
        .orderBy('pinned', 'desc')
        .orderBy('priority', 'desc')
        .orderBy('updated_at', 'desc')
        .execute();
    },
  };
}
