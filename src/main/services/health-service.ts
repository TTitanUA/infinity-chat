import type { Repositories } from '@main/db/repositories';
import type { SqliteConnection } from '@main/db/sqlite';
import type { IpcResponse } from '@shared/ipc';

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
      const providers = await repositories.providers.listProviders();
      const activeJobs = await repositories.jobs.listActiveJobs();
      const hasEnabledProvider = providers.some((provider) => provider.enabled === 1);

      return {
        overall: databaseOk && hasEnabledProvider && activeJobs.length === 0 ? 'ok' : 'warning',
        database: {
          status: databaseOk ? 'ok' : 'error',
          path: connection.databasePath,
        },
        providers: {
          configured: hasEnabledProvider,
          count: providers.length,
        },
        backgroundJobs: {
          active: activeJobs.length,
        },
      };
    },
  };
}
