import { sql, type Kysely } from 'kysely';
import { createId, nowIso } from '../ids';
import { encodeJson } from '../json';
import type { InfinityDatabase, SessionRow } from '../schema';

export type CreateSessionInput = {
  readonly projectId: string;
  readonly title: string;
  readonly settings?: unknown;
};

export type SessionsRepository = {
  createSession(input: CreateSessionInput): Promise<SessionRow>;
  getSession(id: string): Promise<SessionRow | null>;
  listSessions(projectId: string): Promise<SessionRow[]>;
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
          settings_json: encodeJson(input.settings ?? {}),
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
  };
}
