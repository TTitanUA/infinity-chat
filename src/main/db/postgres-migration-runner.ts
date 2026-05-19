import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';

export type PostgresMigration = {
  readonly id: string;
  readonly name: string;
  readonly sql: string;
};

export type PostgresMigrationResult = {
  readonly appliedMigrationIds: string[];
};

type MigrationRow = {
  readonly checksum: string;
};

function checksumSql(sql: string): string {
  return createHash('sha256').update(sql).digest('hex');
}

async function ensureMigrationsTable(client: PoolClient): Promise<void> {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id text PRIMARY KEY,
      name text NOT NULL,
      checksum text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);
}

export async function runPostgresMigrations(
  pool: Pool,
  migrations: readonly PostgresMigration[],
): Promise<PostgresMigrationResult> {
  const client = await pool.connect();
  const appliedMigrationIds: string[] = [];

  try {
    await ensureMigrationsTable(client);

    for (const migration of migrations) {
      const checksum = checksumSql(migration.sql);
      const existing = await client.query<MigrationRow>(
        'SELECT checksum FROM schema_migrations WHERE id = $1',
        [migration.id],
      );

      if (existing.rows[0]) {
        if (existing.rows[0].checksum !== checksum) {
          throw new Error(`Migration checksum mismatch for ${migration.id}.`);
        }

        continue;
      }

      await client.query('BEGIN');

      try {
        await client.query('LOCK TABLE schema_migrations IN SHARE ROW EXCLUSIVE MODE');
        await client.query(migration.sql);
        await client.query(
          'INSERT INTO schema_migrations (id, name, checksum) VALUES ($1, $2, $3)',
          [migration.id, migration.name, checksum],
        );
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }

      appliedMigrationIds.push(migration.id);
    }

    return { appliedMigrationIds };
  } finally {
    client.release();
  }
}
