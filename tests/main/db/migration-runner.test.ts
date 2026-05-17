// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { runSqlMigrations, type SqlMigration } from '@main/db/migration-runner';
import { createTemporaryDb } from './test-db';

describe('SQL migration runner', () => {
  it('applies unapplied SQL migrations once', async () => {
    const { connection, cleanup } = await createTemporaryDb();
    const migrations: readonly SqlMigration[] = [
      {
        id: '001',
        name: 'create example table',
        sql: 'CREATE TABLE example (id TEXT PRIMARY KEY);',
      },
    ];

    try {
      const firstRun = runSqlMigrations(connection.native, migrations);
      const secondRun = runSqlMigrations(connection.native, migrations);
      const migrationCount = connection.native
        .prepare('SELECT COUNT(*) AS count FROM _migrations')
        .get() as { count: number };

      expect(firstRun.appliedMigrationIds).toEqual(['001']);
      expect(secondRun.appliedMigrationIds).toEqual([]);
      expect(migrationCount.count).toBe(1);
    } finally {
      await cleanup();
    }
  });

  it('rejects changed SQL for an already applied migration id', async () => {
    const { connection, cleanup } = await createTemporaryDb();
    const firstMigration: SqlMigration = {
      id: '001',
      name: 'create example table',
      sql: 'CREATE TABLE example (id TEXT PRIMARY KEY);',
    };
    const changedMigration: SqlMigration = {
      ...firstMigration,
      sql: 'CREATE TABLE example (id TEXT PRIMARY KEY, name TEXT NOT NULL);',
    };

    try {
      runSqlMigrations(connection.native, [firstMigration]);

      expect(() => runSqlMigrations(connection.native, [changedMigration])).toThrow(
        /checksum mismatch/i,
      );
    } finally {
      await cleanup();
    }
  });

  it('runs each migration in a transaction', async () => {
    const { connection, cleanup } = await createTemporaryDb();
    const failingMigration: SqlMigration = {
      id: '001',
      name: 'fails after creating table',
      sql: `
        CREATE TABLE will_rollback (id TEXT PRIMARY KEY);
        INSERT INTO missing_table (id) VALUES ('1');
      `,
    };

    try {
      expect(() => runSqlMigrations(connection.native, [failingMigration])).toThrow();

      const rolledBackTable = connection.native
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'will_rollback'")
        .get();

      expect(rolledBackTable).toBeUndefined();
    } finally {
      await cleanup();
    }
  });
});
