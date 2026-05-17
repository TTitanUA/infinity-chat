import { sql, type Kysely } from 'kysely';
import { createId, nowIso } from '../ids';
import { encodeJson } from '../json';
import type { InfinityDatabase, ProjectRow } from '../schema';

export type CreateProjectInput = {
  readonly title: string;
  readonly type: 'chat' | 'interactive-story' | 'roleplay';
  readonly language?: string;
  readonly nsfw?: boolean;
  readonly tags: readonly string[];
  readonly providerId?: string | null;
  readonly chatModelId?: string | null;
  readonly embeddingModelId?: string | null;
  readonly settings?: unknown;
};

export type ProjectsRepository = {
  createProject(input: CreateProjectInput): Promise<ProjectRow>;
  getProject(id: string): Promise<ProjectRow | null>;
  listProjects(): Promise<ProjectRow[]>;
  markOpened(id: string): Promise<void>;
};

export function createProjectsRepository(db: Kysely<InfinityDatabase>): ProjectsRepository {
  return {
    async createProject(input) {
      const timestamp = nowIso();

      return db
        .insertInto('projects')
        .values({
          id: createId(),
          type: input.type,
          title: input.title,
          language: input.language ?? 'ru',
          nsfw: input.nsfw ? 1 : 0,
          tags_json: encodeJson(input.tags),
          provider_id: input.providerId ?? null,
          chat_model_id: input.chatModelId ?? null,
          embedding_model_id: input.embeddingModelId ?? null,
          settings_json: encodeJson(input.settings ?? {}),
          created_at: timestamp,
          updated_at: timestamp,
          last_opened_at: null,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
    },

    async getProject(id) {
      const project = await db
        .selectFrom('projects')
        .selectAll()
        .where('id', '=', id)
        .executeTakeFirst();

      return project ?? null;
    },

    listProjects() {
      return db
        .selectFrom('projects')
        .selectAll()
        .orderBy(sql`last_opened_at IS NULL`, 'asc')
        .orderBy('last_opened_at', 'desc')
        .orderBy('updated_at', 'desc')
        .execute();
    },

    async markOpened(id) {
      const timestamp = nowIso();

      await db
        .updateTable('projects')
        .set({
          last_opened_at: timestamp,
          updated_at: timestamp,
        })
        .where('id', '=', id)
        .execute();
    },
  };
}
