import { sql, type Kysely } from 'kysely';
import { createId, nowIso } from '../ids';
import { jsonb } from '../json';
import type { InfinityDatabase, ProjectRow, ProjectUpdate, SessionRow } from '../schema';

export type CreateProjectInput = {
  readonly title: string;
  readonly type: 'chat' | 'interactive-story' | 'roleplay';
  readonly language?: string;
  readonly nsfw?: boolean;
  readonly tags: readonly string[];
  readonly providerId?: string | null;
  readonly chatModelId?: string | null;
  readonly embeddingModelId?: string | null;
  readonly rerankerModelId?: string | null;
  readonly settings?: unknown;
};

export type CreateChatProjectWithDefaultSessionInput = CreateProjectInput & {
  readonly defaultSessionTitle: string;
  readonly defaultSessionSettings?: unknown;
};

export type ListProjectsInput = {
  readonly includeArchived?: boolean;
};

export type UpdateProjectDetailsInput = {
  readonly id: string;
  readonly title?: string;
  readonly nsfw?: boolean;
  readonly status?: ProjectRow['status'];
};

export type ProjectsRepository = {
  createProject(input: CreateProjectInput): Promise<ProjectRow>;
  createChatProjectWithDefaultSession(
    input: CreateChatProjectWithDefaultSessionInput,
  ): Promise<{ project: ProjectRow; defaultSession: SessionRow }>;
  getProject(id: string): Promise<ProjectRow | null>;
  listProjects(input?: ListProjectsInput): Promise<ProjectRow[]>;
  markOpened(id: string): Promise<void>;
  updateProjectDetails(input: UpdateProjectDetailsInput): Promise<ProjectRow>;
  deleteProject(id: string): Promise<ProjectRow | null>;
  updateProjectConfiguration(input: {
    readonly id: string;
    readonly providerId: string | null;
    readonly chatModelId: string | null;
    readonly embeddingModelId: string | null;
    readonly rerankerModelId: string | null;
    readonly settings: unknown;
  }): Promise<ProjectRow>;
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
          nsfw: input.nsfw ?? false,
          tags_json: jsonb(input.tags),
          status: 'active',
          provider_id: input.providerId ?? null,
          chat_model_id: input.chatModelId ?? null,
          embedding_model_id: input.embeddingModelId ?? null,
          reranker_model_id: input.rerankerModelId ?? null,
          settings_json: jsonb(input.settings ?? {}),
          created_at: timestamp,
          updated_at: timestamp,
          last_opened_at: null,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
    },

    async createChatProjectWithDefaultSession(input) {
      return db.transaction().execute(async (trx) => {
        const projectTimestamp = nowIso();
        const project = await trx
          .insertInto('projects')
          .values({
            id: createId(),
            type: input.type,
            title: input.title,
            language: input.language ?? 'ru',
            nsfw: input.nsfw ?? false,
            tags_json: jsonb(input.tags),
            status: 'active',
            provider_id: input.providerId ?? null,
            chat_model_id: input.chatModelId ?? null,
            embedding_model_id: input.embeddingModelId ?? null,
            reranker_model_id: input.rerankerModelId ?? null,
            settings_json: jsonb(input.settings ?? {}),
            created_at: projectTimestamp,
            updated_at: projectTimestamp,
            last_opened_at: null,
          })
          .returningAll()
          .executeTakeFirstOrThrow();

        const sessionTimestamp = nowIso();
        const defaultSession = await trx
          .insertInto('sessions')
          .values({
            id: createId(),
            project_id: project.id,
            title: input.defaultSessionTitle,
            status: 'active',
            settings_json: jsonb(input.defaultSessionSettings ?? {}),
            created_at: sessionTimestamp,
            updated_at: sessionTimestamp,
            last_message_at: null,
          })
          .returningAll()
          .executeTakeFirstOrThrow();

        const openedTimestamp = nowIso();
        await trx
          .updateTable('projects')
          .set({
            last_opened_at: openedTimestamp,
            updated_at: openedTimestamp,
          })
          .where('id', '=', project.id)
          .execute();

        const openedProject = await trx
          .selectFrom('projects')
          .selectAll()
          .where('id', '=', project.id)
          .executeTakeFirstOrThrow();

        return { project: openedProject, defaultSession };
      });
    },

    async getProject(id) {
      const project = await db
        .selectFrom('projects')
        .selectAll()
        .where('id', '=', id)
        .executeTakeFirst();

      return project ?? null;
    },

    listProjects(input = {}) {
      return db
        .selectFrom('projects')
        .selectAll()
        .$if(input.includeArchived !== true, (query) => query.where('status', '=', 'active'))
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

    async updateProjectDetails(input) {
      const timestamp = nowIso();
      const update: ProjectUpdate = {
        updated_at: timestamp,
      };

      if (input.title !== undefined) {
        update.title = input.title;
      }

      if (input.nsfw !== undefined) {
        update.nsfw = input.nsfw;
      }

      if (input.status !== undefined) {
        update.status = input.status;
      }

      return db
        .updateTable('projects')
        .set(update)
        .where('id', '=', input.id)
        .returningAll()
        .executeTakeFirstOrThrow();
    },

    async deleteProject(id) {
      const deleted = await db
        .deleteFrom('projects')
        .where('id', '=', id)
        .returningAll()
        .executeTakeFirst();

      return deleted ?? null;
    },

    async updateProjectConfiguration(input) {
      const timestamp = nowIso();

      return db
        .updateTable('projects')
        .set({
          provider_id: input.providerId,
          chat_model_id: input.chatModelId,
          embedding_model_id: input.embeddingModelId,
          reranker_model_id: input.rerankerModelId,
          settings_json: jsonb(input.settings),
          updated_at: timestamp,
        })
        .where('id', '=', input.id)
        .returningAll()
        .executeTakeFirstOrThrow();
    },
  };
}
