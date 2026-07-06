import type { Kysely } from 'kysely';
import { createId, nowIso } from '@main/db/ids';
import { jsonb } from '@main/db/json';
import type { CopilotProposalRow, InfinityDatabase } from '@main/db/schema';

export type CreateCopilotProposalInput = {
  readonly projectId: string;
  readonly threadSessionId: string;
  readonly messageId?: string | null;
  readonly kind: string;
  readonly payload: unknown;
  readonly provenance?: unknown;
};

export type ListCopilotProposalsInput = {
  readonly projectId: string;
  readonly threadSessionId?: string;
  readonly status?: CopilotProposalRow['status'];
};

export type UpdateCopilotProposalStatusInput = {
  readonly id: string;
  readonly status: CopilotProposalRow['status'];
  readonly appliedAt?: string | null;
  readonly error?: string | null;
  // Домержено служебными полями результата apply (напр. appliedEntityId) — держит apply
  // идемпотентным без отдельной колонки; не путать с provenance при create (кто породил).
  readonly provenance?: unknown;
};

export type CopilotProposalsRepository = {
  create(input: CreateCopilotProposalInput): Promise<CopilotProposalRow>;
  getById(id: string): Promise<CopilotProposalRow | null>;
  listByProject(input: ListCopilotProposalsInput): Promise<CopilotProposalRow[]>;
  listByThread(threadSessionId: string): Promise<CopilotProposalRow[]>;
  countPendingByThread(threadSessionIds: readonly string[]): Promise<Map<string, number>>;
  updateStatus(input: UpdateCopilotProposalStatusInput): Promise<CopilotProposalRow>;
  // Ретрай хода (перегенерация на месте): сносит предложения конкретного assistant-сообщения. При
  // keepAccepted оставляет уже применённые (accepted) — их правки в мире, откатывать нельзя.
  deleteByMessage(input: { readonly messageId: string; readonly keepAccepted?: boolean }): Promise<number>;
};

export function createCopilotProposalsRepository(
  db: Kysely<InfinityDatabase>,
): CopilotProposalsRepository {
  return {
    create(input) {
      const timestamp = nowIso();

      return db
        .insertInto('copilot_proposals')
        .values({
          id: createId(),
          project_id: input.projectId,
          thread_session_id: input.threadSessionId,
          message_id: input.messageId ?? null,
          kind: input.kind,
          payload_json: jsonb(input.payload),
          status: 'pending',
          provenance_json: jsonb(input.provenance ?? {}),
          applied_at: null,
          error: null,
          created_at: timestamp,
          updated_at: timestamp,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
    },

    getById(id) {
      return db
        .selectFrom('copilot_proposals')
        .selectAll()
        .where('id', '=', id)
        .executeTakeFirst()
        .then((row) => row ?? null);
    },

    listByProject(input) {
      return db
        .selectFrom('copilot_proposals')
        .selectAll()
        .where('project_id', '=', input.projectId)
        .$if(input.threadSessionId !== undefined, (query) =>
          query.where('thread_session_id', '=', input.threadSessionId as string),
        )
        .$if(input.status !== undefined, (query) =>
          query.where('status', '=', input.status as CopilotProposalRow['status']),
        )
        .orderBy('created_at', 'asc')
        .orderBy('id', 'asc')
        .execute();
    },

    listByThread(threadSessionId) {
      return db
        .selectFrom('copilot_proposals')
        .selectAll()
        .where('thread_session_id', '=', threadSessionId)
        .orderBy('created_at', 'asc')
        .orderBy('id', 'asc')
        .execute();
    },

    async countPendingByThread(threadSessionIds) {
      const counts = new Map<string, number>();

      if (threadSessionIds.length === 0) {
        return counts;
      }

      const rows = await db
        .selectFrom('copilot_proposals')
        .select(['thread_session_id'])
        .select((eb) => eb.fn.countAll<string>().as('pending_count'))
        .where('thread_session_id', 'in', [...threadSessionIds])
        .where('status', '=', 'pending')
        .groupBy('thread_session_id')
        .execute();

      for (const row of rows) {
        counts.set(row.thread_session_id, Number.parseInt(row.pending_count, 10));
      }

      return counts;
    },

    async deleteByMessage(input) {
      const result = await db
        .deleteFrom('copilot_proposals')
        .where('message_id', '=', input.messageId)
        .$if(input.keepAccepted === true, (query) => query.where('status', '!=', 'accepted'))
        .executeTakeFirst();

      return Number(result.numDeletedRows);
    },

    updateStatus(input) {
      return db
        .updateTable('copilot_proposals')
        .set({
          status: input.status,
          ...(input.appliedAt === undefined ? {} : { applied_at: input.appliedAt }),
          ...(input.error === undefined ? {} : { error: input.error }),
          ...(input.provenance === undefined ? {} : { provenance_json: jsonb(input.provenance) }),
          updated_at: nowIso(),
        })
        .where('id', '=', input.id)
        .returningAll()
        .executeTakeFirstOrThrow();
    },
  };
}
