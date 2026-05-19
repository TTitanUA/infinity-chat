// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { sqlMigrations } from '@main/db/migrations';
import { runSqlMigrations, type SqlMigration } from '@main/db/migration-runner';
import { createTemporaryDb } from './test-db';

describe('SQL migration runner', () => {
  it('keeps foreign key enforcement enabled in the initial schema SQL', () => {
    const initialMigration = sqlMigrations[0];

    expect(initialMigration).toBeDefined();
    expect(initialMigration?.sql.trimStart().startsWith('PRAGMA foreign_keys = ON;')).toBe(true);
  });

  it('enforces foreign key constraints from the initial schema', async () => {
    const { connection, cleanup } = await createTemporaryDb();

    try {
      runSqlMigrations(connection.native, sqlMigrations);

      expect(() =>
        connection.native
          .prepare(
            `
              INSERT INTO provider_models (id, provider_id, name, model_type)
              VALUES ('orphan-model', 'missing-provider', 'Orphan Model', 'chat')
            `,
          )
          .run(),
      ).toThrow(/constraint|foreign key/i);
    } finally {
      await cleanup();
    }
  });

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

  it('defaults provider model streaming support to disabled', async () => {
    const { connection, cleanup } = await createTemporaryDb();

    try {
      runSqlMigrations(connection.native, sqlMigrations);

      connection.native
        .prepare(
          `
            INSERT INTO providers (id, name, kind)
            VALUES ('provider-defaults', 'Mock Provider', 'mock')
          `,
        )
        .run();
      connection.native
        .prepare(
          `
            INSERT INTO provider_models (id, provider_id, name, model_type)
            VALUES ('model-defaults', 'provider-defaults', 'Mock Chat', 'chat')
          `,
        )
        .run();

      const providerModel = connection.native
        .prepare("SELECT supports_streaming FROM provider_models WHERE id = 'model-defaults'")
        .get() as { supports_streaming: number };

      expect(providerModel.supports_streaming).toBe(0);
    } finally {
      await cleanup();
    }
  });

  it('cascades session deletion to tied summaries', async () => {
    const { connection, cleanup } = await createTemporaryDb();

    try {
      runSqlMigrations(connection.native, sqlMigrations);

      connection.native
        .prepare(
          `
            INSERT INTO projects (id, type, title)
            VALUES ('project-summary-cascade', 'chat', 'Summary Cascade')
          `,
        )
        .run();
      connection.native
        .prepare(
          `
            INSERT INTO sessions (id, project_id, title)
            VALUES ('session-summary-cascade', 'project-summary-cascade', 'Summary Session')
          `,
        )
        .run();
      connection.native
        .prepare(
          `
            INSERT INTO summaries (id, project_id, session_id, kind, content)
            VALUES (
              'summary-cascade',
              'project-summary-cascade',
              'session-summary-cascade',
              'session',
              'Summary content'
            )
          `,
        )
        .run();

      connection.native.prepare("DELETE FROM sessions WHERE id = 'session-summary-cascade'").run();

      const summaryCount = connection.native
        .prepare("SELECT COUNT(*) AS count FROM summaries WHERE id = 'summary-cascade'")
        .get() as { count: number };

      expect(summaryCount.count).toBe(0);
    } finally {
      await cleanup();
    }
  });

  it('rejects messages whose session belongs to a different project', async () => {
    const { connection, cleanup } = await createTemporaryDb();

    try {
      runSqlMigrations(connection.native, sqlMigrations);

      connection.native
        .prepare(
          `
            INSERT INTO projects (id, type, title)
            VALUES ('project-a', 'chat', 'Project A')
          `,
        )
        .run();
      connection.native
        .prepare(
          `
            INSERT INTO projects (id, type, title)
            VALUES ('project-b', 'chat', 'Project B')
          `,
        )
        .run();
      connection.native
        .prepare(
          `
            INSERT INTO sessions (id, project_id, title)
            VALUES ('session-a', 'project-a', 'Session A')
          `,
        )
        .run();

      expect(() =>
        connection.native
          .prepare(
            `
              INSERT INTO messages (id, project_id, session_id, order_index, role, content)
              VALUES ('cross-project-message', 'project-b', 'session-a', 1, 'user', 'wrong project')
            `,
          )
          .run(),
      ).toThrow(/constraint|foreign key/i);
    } finally {
      await cleanup();
    }
  });

  it('applies the initial schema and keeps message FTS in sync', async () => {
    const { connection, cleanup } = await createTemporaryDb();

    try {
      const result = runSqlMigrations(connection.native, sqlMigrations);
      const secondRun = runSqlMigrations(connection.native, sqlMigrations);

      expect(result.appliedMigrationIds).toEqual([
        '0001_initial_schema',
        '0002_file_chunks',
        '0003_active_file_ingestion_jobs',
      ]);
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
            VALUES ('message-1', 'project-1', 'session-1', 1, 'user', 'firstterm searchable content')
          `,
        )
        .run();

      const findIndexedMessage = connection.native.prepare(`
        SELECT message_id
        FROM messages_fts
        WHERE messages_fts MATCH ?
      `);

      const firstIndexedMessage = findIndexedMessage.get('firstterm') as
        | { message_id: string }
        | undefined;

      expect(firstIndexedMessage?.message_id).toBe('message-1');

      connection.native
        .prepare(
          `
            UPDATE messages
            SET content = 'secondterm searchable content'
            WHERE id = 'message-1'
          `,
        )
        .run();

      expect(findIndexedMessage.get('firstterm')).toBeUndefined();
      const updatedIndexedMessage = findIndexedMessage.get('secondterm') as
        | { message_id: string }
        | undefined;

      expect(updatedIndexedMessage?.message_id).toBe('message-1');

      connection.native.prepare("DELETE FROM messages WHERE id = 'message-1'").run();

      expect(findIndexedMessage.get('secondterm')).toBeUndefined();

      connection.native
        .prepare(
          `
            INSERT INTO messages (id, project_id, session_id, order_index, role, content)
            VALUES ('message-2', 'project-1', 'session-1', 2, 'assistant', 'cascadeterm searchable content')
          `,
        )
        .run();

      const cascadedIndexedMessage = findIndexedMessage.get('cascadeterm') as
        | { message_id: string }
        | undefined;

      expect(cascadedIndexedMessage?.message_id).toBe('message-2');

      connection.native.prepare("DELETE FROM sessions WHERE id = 'session-1'").run();

      expect(findIndexedMessage.get('cascadeterm')).toBeUndefined();
    } finally {
      await cleanup();
    }
  });
});
