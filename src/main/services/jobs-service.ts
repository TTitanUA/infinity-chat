import type { Repositories } from '@main/db/repositories';
import type { PostgresJobQueue, UpdateJobInput } from '@main/jobs/postgres-job-queue';
import { ipcContracts, type IpcRequest, type IpcResponse } from '@shared/ipc';
import { mapBackgroundJob } from './mappers';

export type JobsService = {
  create(input: IpcRequest<'jobs:create'>): Promise<IpcResponse<'jobs:create'>>;
  update(input: IpcRequest<'jobs:update'>): Promise<IpcResponse<'jobs:update'>>;
  listActive(): Promise<IpcResponse<'jobs:listActive'>>;
};

export function createJobsService(
  repositories: Repositories,
  jobQueue?: PostgresJobQueue,
): JobsService {
  const queue =
    jobQueue ??
    ({
      enqueue: repositories.jobs.createJob,
      updateJob: repositories.jobs.updateJob,
      listActive: repositories.jobs.listActiveJobs,
    } as Pick<PostgresJobQueue, 'enqueue' | 'updateJob' | 'listActive'>);

  return {
    async create(input) {
      const parsed = ipcContracts['jobs:create'].input.parse(input);
      const job = await queue.enqueue({
        type: parsed.type,
        userStatus: parsed.userStatus,
        scopeType: parsed.scopeType,
        ...(parsed.projectId !== undefined ? { projectId: parsed.projectId } : {}),
        ...(parsed.sessionId !== undefined ? { sessionId: parsed.sessionId } : {}),
        ...(parsed.fileId !== undefined ? { fileId: parsed.fileId } : {}),
        ...(parsed.details !== undefined ? { details: parsed.details } : {}),
      });

      if (input.status === undefined && input.progress === undefined) {
        return mapBackgroundJob(job);
      }

      const update: UpdateJobInput = {
        ...(parsed.status !== undefined ? { status: parsed.status } : {}),
        progress: parsed.progress,
      };

      return mapBackgroundJob(await queue.updateJob(job.id, update));
    },

    async update(input) {
      const parsed = ipcContracts['jobs:update'].input.parse(input);
      const update: UpdateJobInput = {
        ...(parsed.status !== undefined ? { status: parsed.status } : {}),
        ...(parsed.progress !== undefined ? { progress: parsed.progress } : {}),
        ...(parsed.userStatus !== undefined ? { userStatus: parsed.userStatus } : {}),
        ...(parsed.details !== undefined ? { details: parsed.details } : {}),
        ...(parsed.error !== undefined ? { error: parsed.error } : {}),
      };

      return mapBackgroundJob(await queue.updateJob(parsed.id, update));
    },

    async listActive() {
      return (await queue.listActive()).map(mapBackgroundJob);
    },
  };
}
