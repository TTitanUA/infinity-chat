import { sql, type Kysely } from 'kysely';
import type { LocalServicesConfig } from '@main/config/local-services';
import { buildLocalServicesConfig } from '@main/config/local-services';
import { probeLocalServicesHealth } from '@main/config/local-service-health';
import type { InfinityDatabase } from '@main/db/schema';
import type { Repositories } from '@main/db/repositories';
import type { IpcResponse } from '@shared/ipc';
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
  db: Kysely<InfinityDatabase>,
  repositories: Repositories,
  _databasePath: string,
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
    const storedFileVaultToken =
      (await repositories.appSettings.get<string>(fileVaultTokenSettingKey)) ?? '';
    const configuredFileVaultToken = localServicesConfig?.fileVault.token ?? '';
    const fileVaultToken =
      configuredFileVaultToken.trim().length > 0 ? configuredFileVaultToken : storedFileVaultToken;
    const config = localServicesConfig
      ? {
          ...localServicesConfig,
          fileVault: {
            ...localServicesConfig.fileVault,
            token: process.env.INFINITY_FILE_VAULT_TOKEN ?? fileVaultToken,
          },
        }
      : buildLocalServicesConfig({ fileVaultToken });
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
    const probes = await probeLocalServicesHealth(config);

    return {
      postgres: {
        status: postgresConfigured ? 'ok' : 'error',
        host: config.postgres.host,
        port: config.postgres.port,
        database: config.postgres.database,
      },
      qdrant: {
        status: qdrantConfigured && probes.qdrant.status === 'ok' ? 'ok' : 'error',
        url: config.qdrant.url,
      },
      fileVault: {
        status: fileVaultConfigured && probes.fileVault.status === 'ok' ? 'ok' : 'error',
        url: config.fileVault.url,
        tokenConfigured: config.fileVault.token.trim().length > 0,
      },
    };
  }

  async function buildPublicHealth(
    localServicesHealthSnapshot?: LocalServicesHealthSnapshot,
  ): Promise<IpcResponse<'health:get'>> {
    const databaseResult = await sql<{ ok: number }>`SELECT 1 AS ok`.execute(db);
    const databaseOk = databaseResult.rows[0]?.ok === 1;
    const localServicesHealth = localServicesHealthSnapshot ?? (await buildLocalServicesHealth());
    const postgresOk = databaseOk && localServicesHealth.postgres.status === 'ok';
    const localBackendOk =
      postgresOk &&
      localServicesHealth.qdrant.status === 'ok' &&
      localServicesHealth.fileVault.status === 'ok';
    const activeJobs = await repositories.jobs.listActiveJobs();
    const capabilitySummary = await getProviderCapabilitySummary(repositories);
    const overall =
      localBackendOk &&
      capabilitySummary.providers.configured &&
      capabilitySummary.models.chatConfigured &&
      activeJobs.length === 0
        ? 'ok'
        : 'warning';

    return {
      overall: postgresOk ? overall : 'error',
      database: {
        status: postgresOk ? 'ok' : 'error',
      },
      qdrant: {
        status: localServicesHealth.qdrant.status,
      },
      fileVault: {
        status: localServicesHealth.fileVault.status,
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
      const localServicesHealth = await buildLocalServicesHealth();

      return {
        ...(await buildPublicHealth(localServicesHealth)),
        localServices: localServicesHealth,
      };
    },
  };
}
