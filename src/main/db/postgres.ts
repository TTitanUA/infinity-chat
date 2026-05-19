import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import type { LocalServicesConfig } from '@main/config/local-services';
import type { InfinityDatabase } from './schema';

const { Pool } = pg;

export function createPostgresPool(config: LocalServicesConfig['postgres']): pg.Pool {
  return new Pool({
    host: config.host,
    port: config.port,
    database: config.database,
    user: config.user,
    password: config.password,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 2_000,
  });
}

export function createPostgresKysely(pool: pg.Pool): Kysely<InfinityDatabase> {
  return new Kysely<InfinityDatabase>({
    dialect: new PostgresDialect({ pool }),
  });
}
