import type { Repositories } from '@main/db/repositories';
import type { SqliteConnection } from '@main/db/sqlite';
import type { IpcResponse } from '@shared/ipc';
import { getProviderCapabilitySummary } from './provider-capabilities';

export type HealthService = {
  get(): Promise<IpcResponse<'health:get'>>;
};

export function createHealthService(
  connection: SqliteConnection,
  repositories: Repositories,
): HealthService {
  return {
    async get() {
      const databaseOk =
        (connection.native.prepare('SELECT 1 AS ok').get() as { ok?: number } | undefined)?.ok ===
        1;
      const activeJobs = await repositories.jobs.listActiveJobs();
      const capabilitySummary = await getProviderCapabilitySummary(repositories);
      const overall =
        databaseOk &&
        capabilitySummary.providers.configured &&
        capabilitySummary.models.chatConfigured &&
        capabilitySummary.embeddings.configured &&
        capabilitySummary.vision.available &&
        activeJobs.length === 0
          ? 'ok'
          : 'warning';

      return {
        overall: databaseOk ? overall : 'error',
        database: {
          status: databaseOk ? 'ok' : 'error',
          path: connection.databasePath,
        },
        ...capabilitySummary,
        backgroundJobs: {
          active: activeJobs.length,
        },
      };
    },
  };
}
