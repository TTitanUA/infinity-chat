import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';

export type PostgresTestDb = {
  readonly pool: Pool;
  readonly schemaName: string;
  readonly cleanup: () => Promise<void>;
};

type PostgresTestConfig = {
  readonly host: string;
  readonly port: number;
  readonly database: string;
  readonly user: string;
  readonly password: string;
};

function getPostgresTestConfig(): PostgresTestConfig {
  return {
    host: process.env.INFINITY_POSTGRES_HOST ?? '127.0.0.1',
    port: Number.parseInt(process.env.INFINITY_POSTGRES_PORT ?? '17001', 10),
    database: process.env.INFINITY_POSTGRES_DB ?? 'infinity_chat',
    user: process.env.INFINITY_POSTGRES_USER ?? 'infinity',
    password: process.env.INFINITY_POSTGRES_PASSWORD ?? 'infinity_dev',
  };
}

function createSchemaName(): string {
  const schemaName = `infinity_test_${randomUUID().replaceAll('-', '_')}`;

  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(schemaName)) {
    throw new Error(`Unsafe Postgres test schema name: ${schemaName}`);
  }

  return schemaName;
}

function quoteIdentifier(identifier: string): string {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(identifier)) {
    throw new Error(`Unsafe Postgres identifier: ${identifier}`);
  }

  return `"${identifier}"`;
}

async function endPoolIfOpen(pool: Pool): Promise<void> {
  try {
    await pool.end();
  } catch (error) {
    if (error instanceof Error && /end on pool more than once/i.test(error.message)) {
      return;
    }

    throw error;
  }
}

export async function createPostgresTestDb(): Promise<PostgresTestDb> {
  const config = getPostgresTestConfig();
  const schemaName = createSchemaName();
  const quotedSchemaName = quoteIdentifier(schemaName);
  const adminPool = new Pool(config);

  await adminPool.query(`CREATE SCHEMA ${quotedSchemaName}`);

  const pool = new Pool({
    ...config,
    options: `-c search_path=${schemaName}`,
  });

  return {
    pool,
    schemaName,
    cleanup: async () => {
      await endPoolIfOpen(pool);
      await adminPool.query(`DROP SCHEMA IF EXISTS ${quotedSchemaName} CASCADE`);
      await endPoolIfOpen(adminPool);
    },
  };
}
