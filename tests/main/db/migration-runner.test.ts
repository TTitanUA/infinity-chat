// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { sqlMigrations } from '@main/db/migrations';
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

  it('applies the initial schema and keeps message FTS in sync', async () => {
    const { connection, cleanup } = await createTemporaryDb();

    try {
      const result = runSqlMigrations(connection.native, sqlMigrations);
      const secondRun = runSqlMigrations(connection.native, sqlMigrations);

      expect(result.appliedMigrationIds).toEqual(['0001_initial_schema']);
      expect(secondRun.appliedMigrationIds).toEqual([]);

      const projectsTable = connection.native
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'projects'")
        .get();
      const messagesFtsTable = connection.native
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'messages_fts'")
        .get();

      expect(projectsTable).toBeDefined();
      expect(messagesFtsTable).toBeDefined();

      connection.native
        .prepare(
          `
            INSERT INTO providers (id, name, kind)
            VALUES ('provider-1', 'Mock Provider', 'mock')
          `,
        )
        .run();
      connection.native
        .prepare(
          `
            INSERT INTO provider_models (id, provider_id, name, model_type)
            VALUES ('model-1', 'provider-1', 'Mock Chat', 'chat')
          `,
        )
        .run();
      connection.native
        .prepare(
          `
            INSERT INTO projects (id, type, title, provider_id, chat_model_id)
            VALUES ('project-1', 'chat', 'FTS Project', 'provider-1', 'model-1')
          `,
        )
        .run();
      connection.native
        .prepare(
          `
            INSERT INTO sessions (id, project_id, title)
            VALUES ('session-1', 'project-1', 'FTS Session')
          `,
        )
        .run();
      connection.native
        .prepare(
          `
            INSERT INTO messages (id, project_id, session_id, order_index, role, content)
            VALUES ('message-1', 'project-1', 'session-1', 1, 'user', 'needle searchable content')
          `,
        )
        .run();

      const indexedMessage = connection.native
        .prepare(
          `
            SELECT message_id
            FROM messages_fts
            WHERE messages_fts MATCH ?
          `,
        )
        .get('needle') as { message_id: string } | undefined;

      expect(indexedMessage?.message_id).toBe('message-1');
    } finally {
      await cleanup();
    }
  });
});
