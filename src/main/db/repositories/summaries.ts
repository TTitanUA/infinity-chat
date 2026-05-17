import type { Kysely } from 'kysely';
import { createId, nowIso } from '../ids';
import { encodeJson } from '../json';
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

export type SummariesRepository = {
  createSummary(input: CreateSummaryInput): Promise<SummaryRow>;
  getActiveSessionSummary(sessionId: string): Promise<SummaryRow | null>;
  listProjectSummaries(projectId: string): Promise<SummaryRow[]>;
};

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
          metadata_json: encodeJson(input.metadata ?? {}),
          created_at: timestamp,
          updated_at: timestamp,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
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
