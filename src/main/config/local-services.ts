import { randomBytes } from 'node:crypto';

export const localServicePorts = {
  postgres: 17001,
  qdrant: 17002,
  fileVault: 17003,
  pgAdmin: 17004,
} as const;

export const defaultDevFileVaultToken = 'infinity-dev-file-vault-token';

export interface LocalServicesConfig {
  readonly postgres: {
    readonly host: string;
    readonly port: number;
    readonly database: string;
    readonly user: string;
    readonly password: string;
  };
  readonly qdrant: {
    readonly url: string;
    readonly apiKey?: string;
  };
  readonly fileVault: {
    readonly url: string;
    readonly token: string;
  };
}

export interface LocalServicesConfigInput {
  readonly fileVaultToken: string;
  readonly postgresPassword?: string;
  readonly qdrantApiKey?: string;
}

export function createFileVaultToken(): string {
  return randomBytes(32).toString('base64url');
}

export function buildLocalServicesConfig(input: LocalServicesConfigInput): LocalServicesConfig {
  const qdrantUrl =
    process.env.INFINITY_QDRANT_URL ?? `http://127.0.0.1:${localServicePorts.qdrant}`;
  const qdrantApiKey = process.env.INFINITY_QDRANT_API_KEY ?? input.qdrantApiKey;

  return {
    postgres: {
      host: process.env.INFINITY_POSTGRES_HOST ?? '127.0.0.1',
      port: Number.parseInt(
        process.env.INFINITY_POSTGRES_PORT ?? String(localServicePorts.postgres),
        10,
      ),
      database: process.env.INFINITY_POSTGRES_DB ?? 'infinity_chat',
      user: process.env.INFINITY_POSTGRES_USER ?? 'infinity',
      password:
        process.env.INFINITY_POSTGRES_PASSWORD ??
        input.postgresPassword ??
        'infinity_dev',
    },
    qdrant:
      qdrantApiKey === undefined
        ? { url: qdrantUrl }
        : { url: qdrantUrl, apiKey: qdrantApiKey },
    fileVault: {
      url:
        process.env.INFINITY_FILE_VAULT_URL ??
        `http://127.0.0.1:${localServicePorts.fileVault}`,
      token:
        process.env.INFINITY_FILE_VAULT_TOKEN ??
        (input.fileVaultToken || defaultDevFileVaultToken),
    },
  };
}
