import type { Kysely } from 'kysely';
import { createId, nowIso } from '../ids';
import { encodeJson } from '../json';
import type { BackgroundJobRow, BackgroundJobUpdate, InfinityDatabase } from '../schema';

export type CreateJobInput = {
  readonly type: string;
  readonly userStatus: string;
  readonly scopeType?: BackgroundJobRow['scope_type'];
  readonly projectId?: string | null;
  readonly sessionId?: string | null;
  readonly fileId?: string | null;
  readonly details?: unknown;
};

export type UpdateJobInput = {
  readonly status?: BackgroundJobRow['status'];
  readonly progress?: number;
  readonly userStatus?: string;
  readonly details?: unknown;
  readonly error?: unknown | null;
};

export type JobsRepository = {
  createJob(input: CreateJobInput): Promise<BackgroundJobRow>;
  updateJob(id: string, input: UpdateJobInput): Promise<BackgroundJobRow>;
  getJob(id: string): Promise<BackgroundJobRow | null>;
  listActiveJobs(): Promise<BackgroundJobRow[]>;
};

function clampProgress(progress: number): number {
  if (!Number.isFinite(progress)) {
    return 0;
  }

  return Math.min(Math.max(progress, 0), 1);
}

function isTerminalStatus(status: BackgroundJobRow['status']): boolean {
  return status === 'succeeded' || status === 'failed' || status === 'cancelled';
}

function isActiveStatus(status: BackgroundJobRow['status']): boolean {
  return status === 'queued' || status === 'running';
}

export function createJobsRepository(db: Kysely<InfinityDatabase>): JobsRepository {
  async function getJobById(id: string): Promise<BackgroundJobRow | null> {
    const job = await db
      .selectFrom('background_jobs')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst();

    return job ?? null;
  }

  return {
    async createJob(input) {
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
          details_json: encodeJson(input.details ?? {}),
          error_json: null,
          created_at: timestamp,
          updated_at: timestamp,
          started_at: null,
          finished_at: null,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
    },

    async updateJob(id, input) {
      const currentJob = await getJobById(id);
      const timestamp = nowIso();
      const update: BackgroundJobUpdate = {
        updated_at: timestamp,
      };

      if (input.status !== undefined) {
        if (
          currentJob !== null &&
          isTerminalStatus(currentJob.status) &&
          isActiveStatus(input.status)
        ) {
          throw new Error('Cannot transition a terminal background job back to an active status.');
        }

        update.status = input.status;

        if (input.status === 'running' && currentJob?.started_at === null) {
          update.started_at = timestamp;
        }

        if (
          input.status === 'succeeded' ||
          input.status === 'failed' ||
          input.status === 'cancelled'
        ) {
          update.finished_at = timestamp;
        }
      }

      if (input.progress !== undefined) {
        update.progress = clampProgress(input.progress);
      }

      if (input.userStatus !== undefined) {
        update.user_status = input.userStatus;
      }

      if (input.details !== undefined) {
        update.details_json = encodeJson(input.details);
      }

      if (input.error !== undefined) {
        update.error_json = input.error === null ? null : encodeJson(input.error);
      }

      return db
        .updateTable('background_jobs')
        .set(update)
        .where('id', '=', id)
        .returningAll()
        .executeTakeFirstOrThrow();
    },

    getJob: getJobById,

    listActiveJobs() {
      return db
        .selectFrom('background_jobs')
        .selectAll()
        .where('status', 'in', ['queued', 'running'])
        .orderBy('created_at', 'asc')
        .execute();
    },
  };
}
