import { createHash } from 'node:crypto';
import type Database from 'better-sqlite3';

export type SqlMigration = {
  readonly id: string;
  readonly name: string;
  readonly sql: string;
};

export type MigrationResult = {
  readonly appliedMigrationIds: string[];
};

type MigrationRow = {
  readonly checksum: string;
};

function checksumSql(sql: string): string {
  return createHash('sha256').update(sql).digest('hex');
}

function ensureMigrationsTable(database: Database.Database): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      checksum TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
  `);
}

export function runSqlMigrations(
  database: Database.Database,
  migrations: readonly SqlMigration[],
): MigrationResult {
  ensureMigrationsTable(database);

  const appliedMigrationIds: string[] = [];
  const findMigration = database.prepare('SELECT checksum FROM _migrations WHERE id = ?');
  const insertMigration = database.prepare(
    'INSERT INTO _migrations (id, name, checksum) VALUES (?, ?, ?)',
  );

  for (const migration of migrations) {
    const checksum = checksumSql(migration.sql);
    const existing = findMigration.get(migration.id) as MigrationRow | undefined;

    if (existing) {
      if (existing.checksum !== checksum) {
        throw new Error(`Migration checksum mismatch for ${migration.id}.`);
      }

      continue;
    }

    const applyMigration = database.transaction(() => {
      database.exec(migration.sql);
      insertMigration.run(migration.id, migration.name, checksum);
    });

    applyMigration();
    appliedMigrationIds.push(migration.id);
  }

  return { appliedMigrationIds };
}
