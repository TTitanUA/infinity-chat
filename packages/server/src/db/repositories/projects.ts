import { sql, type Kysely, type Transaction } from 'kysely';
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

export type ProjectDeletionTargets = {
  readonly fileStorageKeys: readonly string[];
  readonly fileVectorIds: readonly string[];
  readonly memoryVectorIds: readonly string[];
  readonly storyEntityVectorIds: readonly string[];
  readonly storyEventVectorIds: readonly string[];
};

export type DeleteProjectWithExternalCleanupInput = {
  readonly id: string;
  readonly cleanup: (targets: ProjectDeletionTargets) => Promise<void>;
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
  deleteProjectWithExternalCleanup(
    input: DeleteProjectWithExternalCleanupInput,
  ): Promise<ProjectRow | null>;
  updateProjectConfiguration(input: {
    readonly id: string;
    readonly providerId: string | null;
    readonly chatModelId: string | null;
    readonly embeddingModelId: string | null;
    readonly rerankerModelId: string | null;
    readonly settings: unknown;
  }): Promise<ProjectRow>;
  withProjectIndexingLock<T>(projectId: string, operation: () => Promise<T>): Promise<T | null>;
};

type ProjectDbExecutor = Kysely<InfinityDatabase> | Transaction<InfinityDatabase>;

async function collectProjectDeletionTargets(
  executor: ProjectDbExecutor,
  projectId: string,
): Promise<ProjectDeletionTargets> {
  const [files, fileVectors, memoryItems, storyEntities, storyEvents] = await Promise.all([
    executor
      .selectFrom('files')
      .select('storage_key')
      .where('project_id', '=', projectId)
      .where('storage_key', 'is not', null)
      .execute(),
    executor
      .selectFrom('file_chunks')
      .select('vector_id')
      .where('project_id', '=', projectId)
      .where('vector_id', 'is not', null)
      .execute(),
    listProjectMemoryItemIdsForDeletion(executor, projectId),
    executor
      .selectFrom('story_entities')
      .select('id')
      .where('project_id', '=', projectId)
      .orderBy('id', 'asc')
      .execute(),
    executor
      .selectFrom('story_events')
      .select('id')
      .where('project_id', '=', projectId)
      .orderBy('id', 'asc')
      .execute(),
  ]);

  return {
    fileStorageKeys: uniqueStrings(
      files.flatMap((file) => (file.storage_key === null ? [] : [file.storage_key])),
    ),
    fileVectorIds: uniqueStrings(
      fileVectors.flatMap((chunk) => (chunk.vector_id === null ? [] : [chunk.vector_id])),
    ),
    memoryVectorIds: uniqueStrings(memoryItems),
    storyEntityVectorIds: uniqueStrings(storyEntities.map((row) => row.id)),
    storyEventVectorIds: uniqueStrings(storyEvents.map((row) => row.id)),
  };
}

async function listProjectMemoryItemIdsForDeletion(
  executor: ProjectDbExecutor,
  projectId: string,
): Promise<string[]> {
  const rows = await executor
    .selectFrom('memory_items')
    .select('id')
    .where((eb) =>
      eb.or([
        eb('project_id', '=', projectId),
        sql<boolean>`EXISTS (
          SELECT 1
          FROM sessions
          WHERE sessions.id = memory_items.session_id
            AND sessions.project_id = ${projectId}
        )`,
        sql<boolean>`EXISTS (
          SELECT 1
          FROM files
          WHERE files.id = memory_items.source_file_id
            AND files.project_id = ${projectId}
        )`,
        sql<boolean>`EXISTS (
          SELECT 1
          FROM messages
          WHERE messages.id = memory_items.source_message_id
            AND messages.project_id = ${projectId}
        )`,
      ]),
    )
    .orderBy('id', 'asc')
    .execute();

  return rows.map((row) => row.id);
}

function memoryCandidateBelongsToProject(projectId: string) {
  return sql<boolean>`(
    memory_candidates.project_id = ${projectId}
    OR EXISTS (
      SELECT 1
      FROM sessions
      WHERE sessions.id = memory_candidates.session_id
        AND sessions.project_id = ${projectId}
    )
    OR EXISTS (
      SELECT 1
      FROM files
      WHERE files.id = memory_candidates.source_file_id
        AND files.project_id = ${projectId}
    )
    OR EXISTS (
      SELECT 1
      FROM messages
      WHERE messages.id = memory_candidates.source_message_id
        AND messages.project_id = ${projectId}
    )
  )`;
}

function memoryEventBelongsToProject(projectId: string) {
  return sql<boolean>`(
    memory_events.project_id = ${projectId}
    OR EXISTS (
      SELECT 1
      FROM sessions
      WHERE sessions.id = memory_events.session_id
        AND sessions.project_id = ${projectId}
    )
    OR EXISTS (
      SELECT 1
      FROM memory_items
      WHERE memory_items.id = memory_events.memory_item_id
        AND (
          memory_items.project_id = ${projectId}
          OR EXISTS (
            SELECT 1
            FROM sessions
            WHERE sessions.id = memory_items.session_id
              AND sessions.project_id = ${projectId}
          )
          OR EXISTS (
            SELECT 1
            FROM files
            WHERE files.id = memory_items.source_file_id
              AND files.project_id = ${projectId}
          )
          OR EXISTS (
            SELECT 1
            FROM messages
            WHERE messages.id = memory_items.source_message_id
              AND messages.project_id = ${projectId}
          )
        )
    )
  )`;
}

function memoryItemBelongsToProject(projectId: string) {
  return sql<boolean>`(
    memory_items.project_id = ${projectId}
    OR EXISTS (
      SELECT 1
      FROM sessions
      WHERE sessions.id = memory_items.session_id
        AND sessions.project_id = ${projectId}
    )
    OR EXISTS (
      SELECT 1
      FROM files
      WHERE files.id = memory_items.source_file_id
        AND files.project_id = ${projectId}
    )
    OR EXISTS (
      SELECT 1
      FROM messages
      WHERE messages.id = memory_items.source_message_id
        AND messages.project_id = ${projectId}
    )
  )`;
}

async function hardDeleteProjectMemoryRows(
  executor: ProjectDbExecutor,
  projectId: string,
): Promise<void> {
  await executor
    .deleteFrom('memory_events')
    .where(memoryEventBelongsToProject(projectId))
    .execute();
  await executor
    .deleteFrom('memory_candidates')
    .where(memoryCandidateBelongsToProject(projectId))
    .execute();
  await executor.deleteFrom('memory_items').where(memoryItemBelongsToProject(projectId)).execute();
}

function uniqueStrings(values: readonly string[]): string[] {
  return [...new Set(values)].sort();
}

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

    deleteProjectWithExternalCleanup(input) {
      return db.transaction().execute(async (trx) => {
        const project = await trx
          .selectFrom('projects')
          .selectAll()
          .where('id', '=', input.id)
          .forUpdate()
          .executeTakeFirst();

        if (project === undefined) {
          return null;
        }

        const targets = await collectProjectDeletionTargets(trx, input.id);

        await hardDeleteProjectMemoryRows(trx, input.id);
        await input.cleanup(targets);

        const deleted = await trx
          .deleteFrom('projects')
          .where('id', '=', input.id)
          .returningAll()
          .executeTakeFirst();

        return deleted ?? null;
      });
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

    withProjectIndexingLock(projectId, operation) {
      return db.transaction().execute(async (trx) => {
        const project = await trx
          .selectFrom('projects')
          .select('id')
          .where('id', '=', projectId)
          .forKeyShare()
          .executeTakeFirst();

        if (project === undefined) {
          return null;
        }

        return operation();
      });
    },
  };
}
