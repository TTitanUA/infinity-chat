import { sql, type Kysely, type Transaction } from 'kysely';
import { createId, nowIso } from '../ids';
import { jsonb } from '../json';
import type { InfinityDatabase, SummaryRow } from '../schema';

export type CreateSummaryInput = {
  readonly projectId: string;
  readonly sessionId?: string | null;
  readonly kind: SummaryRow['kind'];
  readonly content: string;
  readonly rangeStartMessageId?: string | null;
  readonly rangeEndMessageId?: string | null;
  readonly metadata?: unknown;
};

export type ReplaceActiveSessionSummaryInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly content: string;
  readonly rangeStartMessageId?: string | null;
  readonly rangeEndMessageId?: string | null;
  readonly metadata?: unknown;
};

export type SummariesRepository = {
  createSummary(input: CreateSummaryInput): Promise<SummaryRow>;
  replaceActiveSessionSummary(input: ReplaceActiveSessionSummaryInput): Promise<SummaryRow>;
  getActiveSessionSummary(sessionId: string): Promise<SummaryRow | null>;
  listProjectSummaries(projectId: string): Promise<SummaryRow[]>;
};

async function lockSessionSummaryReplacement(
  db: Transaction<InfinityDatabase>,
  sessionId: string,
): Promise<void> {
  await sql`SELECT pg_advisory_xact_lock(1947337042, hashtext(${sessionId}))`.execute(db);
}

export function createSummariesRepository(db: Kysely<InfinityDatabase>): SummariesRepository {
  return {
    async createSummary(input) {
      const timestamp = nowIso();

      return db
        .insertInto('summaries')
        .values({
          id: createId(),
          project_id: input.projectId,
          session_id: input.sessionId ?? null,
          kind: input.kind,
          status: 'active',
          content: input.content,
          range_start_message_id: input.rangeStartMessageId ?? null,
          range_end_message_id: input.rangeEndMessageId ?? null,
          metadata_json: jsonb(input.metadata ?? {}),
          created_at: timestamp,
          updated_at: timestamp,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
    },

    replaceActiveSessionSummary(input) {
      return db.transaction().execute(async (trx) => {
        const timestamp = nowIso();

        await lockSessionSummaryReplacement(trx, input.sessionId);

        await trx
          .updateTable('summaries')
          .set({ status: 'stale', updated_at: timestamp })
          .where('project_id', '=', input.projectId)
          .where('session_id', '=', input.sessionId)
          .where('kind', '=', 'session')
          .where('status', '=', 'active')
          .execute();

        return trx
          .insertInto('summaries')
          .values({
            id: createId(),
            project_id: input.projectId,
            session_id: input.sessionId,
            kind: 'session',
            status: 'active',
            content: input.content,
            range_start_message_id: input.rangeStartMessageId ?? null,
            range_end_message_id: input.rangeEndMessageId ?? null,
            metadata_json: jsonb(input.metadata ?? {}),
            created_at: timestamp,
            updated_at: timestamp,
          })
          .returningAll()
          .executeTakeFirstOrThrow();
      });
    },

    async getActiveSessionSummary(sessionId) {
      const summary = await db
        .selectFrom('summaries')
        .selectAll()
        .where('session_id', '=', sessionId)
        .where('kind', '=', 'session')
        .where('status', '=', 'active')
        .orderBy('updated_at', 'desc')
        .executeTakeFirst();

      return summary ?? null;
    },

    listProjectSummaries(projectId) {
      return db
        .selectFrom('summaries')
        .selectAll()
        .where('project_id', '=', projectId)
        .orderBy('created_at', 'desc')
        .execute();
    },
  };
}
