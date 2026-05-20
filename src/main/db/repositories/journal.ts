import { sql, type Kysely } from 'kysely';
import { createId, nowIso } from '../ids';
import { jsonb } from '../json';
import type { AppJournalEntryRow, InfinityDatabase } from '../schema';

export type JournalLevel = AppJournalEntryRow['level'];
export type JournalSource = AppJournalEntryRow['source'];

export type InsertJournalEntryInput = {
  readonly id?: string;
  readonly createdAt?: string;
  readonly level: JournalLevel;
  readonly source: JournalSource;
  readonly area: string;
  readonly event: string;
  readonly message: string;
  readonly projectId?: string | null;
  readonly sessionId?: string | null;
  readonly fileId?: string | null;
  readonly jobId?: string | null;
  readonly providerId?: string | null;
  readonly runId?: string | null;
  readonly correlationId?: string | null;
  readonly durationMs?: number | null;
  readonly details?: unknown;
  readonly payload?: unknown | null;
  readonly error?: unknown | null;
};

export type ListJournalEntriesInput = {
  readonly levels?: readonly JournalLevel[];
  readonly areas?: readonly string[];
  readonly sources?: readonly JournalSource[];
  readonly runId?: string;
  readonly projectId?: string;
  readonly sessionId?: string;
  readonly query?: string;
  readonly since?: string;
  readonly until?: string;
  readonly limit?: number;
};

export type ClearJournalEntriesInput = {
  readonly levels?: readonly JournalLevel[];
  readonly olderThan?: string;
};

export type JournalRepository = {
  insert(input: InsertJournalEntryInput): Promise<AppJournalEntryRow>;
  list(input: ListJournalEntriesInput): Promise<AppJournalEntryRow[]>;
  clear(input: ClearJournalEntriesInput): Promise<number>;
};

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;

function clampLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) {
    return DEFAULT_LIMIT;
  }

  return Math.min(Math.max(Math.floor(limit), 1), MAX_LIMIT);
}

export function createJournalRepository(db: Kysely<InfinityDatabase>): JournalRepository {
  return {
    insert(input) {
      return db
        .insertInto('app_journal_entries')
        .values({
          id: input.id ?? createId(),
          created_at: input.createdAt ?? nowIso(),
          level: input.level,
          source: input.source,
          area: input.area,
          event: input.event,
          message: input.message,
          project_id: input.projectId ?? null,
          session_id: input.sessionId ?? null,
          file_id: input.fileId ?? null,
          job_id: input.jobId ?? null,
          provider_id: input.providerId ?? null,
          run_id: input.runId ?? null,
          correlation_id: input.correlationId ?? null,
          duration_ms: input.durationMs ?? null,
          details_json: jsonb(input.details ?? {}),
          payload_json: input.payload == null ? null : jsonb(input.payload),
          error_json: input.error == null ? null : jsonb(input.error),
        })
        .returningAll()
        .executeTakeFirstOrThrow();
    },

    list(input) {
      let query = db.selectFrom('app_journal_entries').selectAll();

      if (input.levels && input.levels.length > 0) {
        query = query.where('level', 'in', [...input.levels]);
      }
      if (input.areas && input.areas.length > 0) {
        query = query.where('area', 'in', [...input.areas]);
      }
      if (input.sources && input.sources.length > 0) {
        query = query.where('source', 'in', [...input.sources]);
      }
      if (input.runId) {
        query = query.where('run_id', '=', input.runId);
      }
      if (input.projectId) {
        query = query.where('project_id', '=', input.projectId);
      }
      if (input.sessionId) {
        query = query.where('session_id', '=', input.sessionId);
      }
      if (input.since) {
        query = query.where('created_at', '>=', input.since);
      }
      if (input.until) {
        query = query.where('created_at', '<=', input.until);
      }
      if (input.query?.trim()) {
        const pattern = `%${input.query.trim()}%`;
        query = query.where(sql<boolean>`(
          message ILIKE ${pattern}
          OR event ILIKE ${pattern}
          OR details_json::text ILIKE ${pattern}
          OR payload_json::text ILIKE ${pattern}
          OR error_json::text ILIKE ${pattern}
        )`);
      }

      return query.orderBy('created_at', 'desc').limit(clampLimit(input.limit)).execute();
    },

    async clear(input) {
      let query = db.deleteFrom('app_journal_entries');

      if (input.levels && input.levels.length > 0) {
        query = query.where('level', 'in', [...input.levels]);
      }
      if (input.olderThan) {
        query = query.where('created_at', '<', input.olderThan);
      }

      const result = await query.executeTakeFirst();
      return Number(result.numDeletedRows ?? 0);
    },
  };
}
