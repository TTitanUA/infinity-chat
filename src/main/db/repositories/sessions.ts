import { sql, type Kysely } from 'kysely';
import { createId, nowIso } from '../ids';
import { jsonb } from '../json';
import type { InfinityDatabase, SessionRow } from '../schema';

export type CreateSessionInput = {
  readonly projectId: string;
  readonly title: string;
  readonly settings?: unknown;
};

export type UpdateSessionInput = {
  readonly id: string;
  readonly settings?: unknown;
  readonly title?: string;
  readonly status?: SessionRow['status'];
};

export type SessionsRepository = {
  createSession(input: CreateSessionInput): Promise<SessionRow>;
  getSession(id: string): Promise<SessionRow | null>;
  listSessions(projectId: string): Promise<SessionRow[]>;
  updateSession(input: UpdateSessionInput): Promise<SessionRow>;
  deleteSession(id: string): Promise<SessionRow | null>;
};

export function createSessionsRepository(db: Kysely<InfinityDatabase>): SessionsRepository {
  return {
    async createSession(input) {
      const timestamp = nowIso();

      return db
        .insertInto('sessions')
        .values({
          id: createId(),
          project_id: input.projectId,
          title: input.title,
          status: 'active',
          settings_json: jsonb(input.settings ?? {}),
          created_at: timestamp,
          updated_at: timestamp,
          last_message_at: null,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
    },

    async getSession(id) {
      const session = await db
        .selectFrom('sessions')
        .selectAll()
        .where('id', '=', id)
        .executeTakeFirst();

      return session ?? null;
    },

    listSessions(projectId) {
      return db
        .selectFrom('sessions')
        .selectAll()
        .where('project_id', '=', projectId)
        .orderBy(sql`last_message_at IS NULL`, 'asc')
        .orderBy('last_message_at', 'desc')
        .orderBy('created_at', 'asc')
        .execute();
    },

    async updateSession(input) {
      const timestamp = nowIso();
      let updateQuery = db.updateTable('sessions').set({
        updated_at: timestamp,
      });

      if (input.title !== undefined) {
        updateQuery = updateQuery.set({ title: input.title });
      }

      if (input.status !== undefined) {
        updateQuery = updateQuery.set({ status: input.status });
      }

      if (input.settings !== undefined) {
        updateQuery = updateQuery.set({ settings_json: jsonb(input.settings) });
      }

      return updateQuery
        .where('id', '=', input.id)
        .returningAll()
        .executeTakeFirstOrThrow();
    },

    async deleteSession(id) {
      const deleted = await db
        .deleteFrom('sessions')
        .where('id', '=', id)
        .returningAll()
        .executeTakeFirst();

      return deleted ?? null;
    },
  };
}
