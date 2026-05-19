import type { Repositories } from '@main/db/repositories';
import type { SqliteConnection } from '@main/db/sqlite';
import type { IpcResponse } from '@shared/ipc';
import { buildLocalServicesConfig, type LocalServicesConfig } from '@main/config/local-services';
import { getProviderCapabilitySummary } from './provider-capabilities';

const fileVaultTokenSettingKey = 'localServices.fileVaultToken';

type LocalServiceHealthStatus = 'ok' | 'error';

export interface LocalServicesHealthSnapshot {
  readonly postgres: {
    readonly status: LocalServiceHealthStatus;
    readonly host: string;
    readonly port: number;
    readonly database: string;
  };
  readonly qdrant: {
    readonly status: LocalServiceHealthStatus;
    readonly url: string;
  };
  readonly fileVault: {
    readonly status: LocalServiceHealthStatus;
    readonly url: string;
    readonly tokenConfigured: boolean;
  };
}

export type InternalHealthSnapshot = IpcResponse<'health:get'> & {
  readonly localServices: LocalServicesHealthSnapshot;
};

export type HealthService = {
  get(): Promise<IpcResponse<'health:get'>>;
  getInternalSnapshot(): Promise<InternalHealthSnapshot>;
};

export function createHealthService(
  connection: SqliteConnection,
  repositories: Repositories,
  localServicesConfig?: LocalServicesConfig,
): HealthService {
  function isValidUrl(value: string): boolean {
    try {
      new URL(value);

      return true;
    } catch {
      return false;
    }
  }

  async function buildLocalServicesHealth(): Promise<LocalServicesHealthSnapshot> {
    const fileVaultToken =
      localServicesConfig?.fileVault.token ??
      (await repositories.appSettings.get<string>(fileVaultTokenSettingKey)) ??
      '';
    const config =
      localServicesConfig ?? buildLocalServicesConfig({ fileVaultToken });
    const postgresConfigured =
      config.postgres.host.trim().length > 0 &&
      Number.isInteger(config.postgres.port) &&
      config.postgres.port > 0 &&
      config.postgres.port <= 65535 &&
      config.postgres.database.trim().length > 0 &&
      config.postgres.user.trim().length > 0 &&
      config.postgres.password.trim().length > 0;
    const qdrantConfigured = isValidUrl(config.qdrant.url);
    const fileVaultConfigured =
      isValidUrl(config.fileVault.url) && config.fileVault.token.trim().length > 0;

    return {
      postgres: {
        status: postgresConfigured ? 'ok' : 'error',
        host: config.postgres.host,
        port: config.postgres.port,
        database: config.postgres.database,
      },
      qdrant: {
        status: qdrantConfigured ? 'ok' : 'error',
        url: config.qdrant.url,
      },
      fileVault: {
        status: fileVaultConfigured ? 'ok' : 'error',
        url: config.fileVault.url,
        tokenConfigured: config.fileVault.token.trim().length > 0,
      },
    };
  }

  async function buildPublicHealth(): Promise<IpcResponse<'health:get'>> {
    const databaseOk =
      (connection.native.prepare('SELECT 1 AS ok').get() as { ok?: number } | undefined)?.ok ===
      1;
    const activeJobs = await repositories.jobs.listActiveJobs();
    const capabilitySummary = await getProviderCapabilitySummary(repositories);
    const overall =
      databaseOk &&
      capabilitySummary.providers.configured &&
      capabilitySummary.models.chatConfigured &&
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
  }

  return {
    get: buildPublicHealth,

    async getInternalSnapshot() {
      return {
        ...(await buildPublicHealth()),
        localServices: await buildLocalServicesHealth(),
      };
    },
  };
}
