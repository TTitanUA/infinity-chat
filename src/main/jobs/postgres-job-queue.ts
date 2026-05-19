import { sql, type Kysely } from 'kysely';
import { createId, nowIso } from '@main/db/ids';
import { encodeJson, jsonb } from '@main/db/json';
import type { BackgroundJobRow, InfinityDatabase, JsonValue } from '@main/db/schema';

export type EnqueueJobInput = {
  readonly type: string;
  readonly userStatus: string;
  readonly scopeType?: BackgroundJobRow['scope_type'];
  readonly projectId?: string | null;
  readonly sessionId?: string | null;
  readonly fileId?: string | null;
  readonly details?: unknown;
  readonly priority?: number;
  readonly runAfter?: Date | string;
  readonly maxAttempts?: number;
};

export type UpdateJobProgressInput = {
  readonly progress: number;
  readonly userStatus?: string;
  readonly detailsPatch?: Readonly<Record<string, unknown>>;
};

export type UpdateJobInput = {
  readonly status?: BackgroundJobRow['status'];
  readonly progress?: number;
  readonly userStatus?: string;
  readonly details?: unknown;
  readonly error?: unknown | null;
};

export type PostgresJobQueue = {
  enqueue(input: EnqueueJobInput): Promise<BackgroundJobRow>;
  claimNext(types: readonly string[]): Promise<BackgroundJobRow | null>;
  updateProgress(jobId: string, input: UpdateJobProgressInput): Promise<BackgroundJobRow>;
  complete(jobId: string, result: unknown): Promise<BackgroundJobRow>;
  fail(jobId: string, error: unknown): Promise<BackgroundJobRow>;
  updateJob(jobId: string, input: UpdateJobInput): Promise<BackgroundJobRow>;
  getJob(jobId: string): Promise<BackgroundJobRow | null>;
  listActive(): Promise<BackgroundJobRow[]>;
};

export type PostgresJobQueueOptions = {
  readonly workerId: string;
};

function clampProgress(progress: number): number {
  if (!Number.isFinite(progress)) {
    return 0;
  }

  return Math.min(Math.max(progress, 0), 1);
}

function serializeJobError(error: unknown): JsonValue {
  if (error instanceof Error) {
    return encodeJson({
      message: error.message,
      name: error.name,
    });
  }

  return encodeJson(error);
}

function assertDetailsPatch(value: Readonly<Record<string, unknown>>): void {
  if (value === null || Array.isArray(value) || typeof value !== 'object') {
    throw new TypeError('detailsPatch must be a JSON object.');
  }
}

function isTerminalStatus(status: BackgroundJobRow['status']): boolean {
  return status === 'succeeded' || status === 'failed' || status === 'cancelled';
}

function isActiveStatus(status: BackgroundJobRow['status']): boolean {
  return status === 'queued' || status === 'running';
}

export function createPostgresJobQueue(
  db: Kysely<InfinityDatabase>,
  options: PostgresJobQueueOptions,
): PostgresJobQueue {
  const { workerId } = options;

  async function getJob(jobId: string): Promise<BackgroundJobRow | null> {
    const job = await db
      .selectFrom('background_jobs')
      .selectAll()
      .where('id', '=', jobId)
      .executeTakeFirst();

    return job ?? null;
  }

  return {
    async enqueue(input) {
      const timestamp = nowIso();

      return db
        .insertInto('background_jobs')
        .values({
          id: createId(),
          type: input.type,
          status: 'queued',
          scope_type: input.scopeType ?? 'app',
          project_id: input.projectId ?? null,
          session_id: input.sessionId ?? null,
          file_id: input.fileId ?? null,
          progress: 0,
          user_status: input.userStatus,
          details_json: jsonb(input.details ?? {}),
          error_json: null,
          created_at: timestamp,
          updated_at: timestamp,
          started_at: null,
          finished_at: null,
          ...(input.priority !== undefined ? { priority: input.priority } : {}),
          ...(input.runAfter !== undefined ? { run_after: input.runAfter } : {}),
          ...(input.maxAttempts !== undefined ? { max_attempts: input.maxAttempts } : {}),
        })
        .returningAll()
        .executeTakeFirstOrThrow();
    },

    async claimNext(types) {
      if (types.length === 0) {
        return null;
      }

      const result = await sql<BackgroundJobRow>`
        WITH next_job AS (
          SELECT id
          FROM background_jobs
          WHERE status = 'queued'
            AND run_after <= now()
            AND type = ANY(${[...types]})
          ORDER BY priority DESC, created_at ASC
          FOR UPDATE SKIP LOCKED
          LIMIT 1
        )
        UPDATE background_jobs
        SET
          status = 'running',
          locked_by = ${workerId},
          locked_at = now(),
          started_at = coalesce(started_at, now()),
          attempts = attempts + 1,
          updated_at = now()
        WHERE id = (SELECT id FROM next_job)
        RETURNING *
      `.execute(db);

      return result.rows[0] ?? null;
    },

    async updateProgress(jobId, input) {
      let updateQuery = db
        .updateTable('background_jobs')
        .set({
          progress: clampProgress(input.progress),
          updated_at: sql`now()`,
        })
        .where('id', '=', jobId);

      if (input.userStatus !== undefined) {
        updateQuery = updateQuery.set({ user_status: input.userStatus });
      }

      if (input.detailsPatch !== undefined) {
        assertDetailsPatch(input.detailsPatch);
        updateQuery = updateQuery.set({
          details_json: sql`coalesce(details_json, '{}'::jsonb) || ${jsonb(input.detailsPatch)}`,
        });
      }

      return updateQuery.returningAll().executeTakeFirstOrThrow();
    },

    async complete(jobId, result) {
      return db
        .updateTable('background_jobs')
        .set({
          status: 'succeeded',
          progress: 1,
          result_json: jsonb(result),
          finished_at: sql`now()`,
          updated_at: sql`now()`,
          // Terminal jobs are no longer owned by a worker, so clear claim fields.
          locked_by: null,
          locked_at: null,
        })
        .where('id', '=', jobId)
        .returningAll()
        .executeTakeFirstOrThrow();
    },

    async fail(jobId, error) {
      return db
        .updateTable('background_jobs')
        .set({
          status: sql`CASE WHEN attempts < max_attempts THEN 'queued' ELSE 'failed' END`,
          error_json: jsonb(serializeJobError(error)),
          run_after: sql`CASE WHEN attempts < max_attempts THEN now() + interval '5 seconds' ELSE run_after END`,
          finished_at: sql`CASE WHEN attempts < max_attempts THEN NULL ELSE now() END`,
          updated_at: sql`now()`,
          locked_by: null,
          locked_at: null,
        })
        .where('id', '=', jobId)
        .returningAll()
        .executeTakeFirstOrThrow();
    },

    async updateJob(jobId, input) {
      const currentJob = await getJob(jobId);
      let updateQuery = db.updateTable('background_jobs').set({
        updated_at: sql`now()`,
      });

      if (input.status !== undefined) {
        if (
          currentJob !== null &&
          isTerminalStatus(currentJob.status) &&
          isActiveStatus(input.status)
        ) {
          throw new Error('Cannot transition a terminal background job back to an active status.');
        }

        updateQuery = updateQuery.set({ status: input.status });

        if (input.status === 'running' && currentJob?.started_at === null) {
          updateQuery = updateQuery.set({ started_at: sql`now()` });
        }

        if (isTerminalStatus(input.status)) {
          updateQuery = updateQuery.set({
            finished_at: sql`now()`,
            locked_by: null,
            locked_at: null,
          });
        }
      }

      if (input.progress !== undefined) {
        updateQuery = updateQuery.set({ progress: clampProgress(input.progress) });
      }

      if (input.userStatus !== undefined) {
        updateQuery = updateQuery.set({ user_status: input.userStatus });
      }

      if (input.details !== undefined) {
        updateQuery = updateQuery.set({ details_json: jsonb(input.details) });
      }

      if (input.error !== undefined) {
        updateQuery = updateQuery.set({
          error_json: input.error === null ? null : jsonb(input.error),
        });
      }

      return updateQuery.where('id', '=', jobId).returningAll().executeTakeFirstOrThrow();
    },

    getJob,

    listActive() {
      return db
        .selectFrom('background_jobs')
        .selectAll()
        .where('status', 'in', ['queued', 'running'])
        .orderBy('created_at', 'asc')
        .execute();
    },
  };
}
