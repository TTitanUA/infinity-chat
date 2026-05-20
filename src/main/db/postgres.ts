import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import type { LocalServicesConfig } from '@main/config/local-services';
import type { InfinityDatabase } from './schema';

const { Pool } = pg;

type PostgresPoolEnv = {
  readonly [key: string]: string | undefined;
  readonly INFINITY_E2E?: string;
  readonly INFINITY_POSTGRES_SEARCH_PATH?: string;
};

function validateSearchPath(searchPath: string): string {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(searchPath)) {
    throw new Error(`Unsafe Postgres search path: ${searchPath}`);
  }

  return searchPath;
}

export function buildPostgresPoolConfig(
  config: LocalServicesConfig['postgres'],
  env: PostgresPoolEnv = process.env,
): pg.PoolConfig {
  const searchPath = env.INFINITY_E2E === '1' ? env.INFINITY_POSTGRES_SEARCH_PATH : undefined;

  return {
    host: config.host,
    port: config.port,
    database: config.database,
    user: config.user,
    password: config.password,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 2_000,
    ...(searchPath ? { options: `-c search_path=${validateSearchPath(searchPath)}` } : {}),
  };
}

export function createPostgresPool(config: LocalServicesConfig['postgres']): pg.Pool {
  return new Pool(buildPostgresPoolConfig(config));
}

export function createPostgresKysely(pool: pg.Pool): Kysely<InfinityDatabase> {
  return new Kysely<InfinityDatabase>({
    dialect: new PostgresDialect({ pool }),
  });
}
