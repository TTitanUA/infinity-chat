// @vitest-environment node

import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { createPostgresKysely } from '@main/db/postgres';
import { postgresMigrations } from '@main/db/postgres-migrations';
import { runPostgresMigrations } from '@main/db/postgres-migration-runner';
import { importSqliteToPostgres } from '@main/migration/sqlite-to-postgres';
import { createPostgresTestDb } from '../db/postgres-test-db';

const legacySchemaPath = resolve('migrations/0001_initial_schema.sql');
const postgresTestTimeoutMs = 30_000;
const largeMessageCount = 6_000;

type ImportTable =
  | 'app_settings'
  | 'providers'
  | 'provider_models'
  | 'projects'
  | 'sessions'
  | 'messages'
  | 'files'
  | 'background_jobs'
  | 'memory_items'
  | 'memory_events'
  | 'memory_candidates'
  | 'summaries';

async function createLegacySqliteDb(
  mutate?: (db: DatabaseSync) => void,
): Promise<{ readonly dbPath: string; readonly cleanup: () => Promise<void> }> {
  const root = await mkdtemp(join(tmpdir(), 'infinity-legacy-sqlite-'));
  const dbPath = join(root, 'legacy.sqlite');
  const legacySchemaSql = await readFile(legacySchemaPath, 'utf8');
  const db = new DatabaseSync(dbPath);

  try {
    db.exec(legacySchemaSql);
    db.exec(`
      INSERT INTO app_settings (key, value_json, updated_at)
      VALUES ('appearance', '{"theme":"dark","density":2}', '2026-01-02T03:04:05.000Z');

      INSERT INTO providers (id, name, kind, base_url, enabled, settings_json, created_at, updated_at)
      VALUES (
        'provider-legacy',
        'Legacy Provider',
        'openai-compatible',
        'https://provider.example/v1',
        0,
        '{"headers":{"x-legacy":"yes"}}',
        '2026-01-02T03:04:06.000Z',
        '2026-01-02T03:04:07.000Z'
      );

      INSERT INTO provider_models (
        id,
        provider_id,
        name,
        provider_model_id,
        display_name,
        model_type,
        context_window,
        supports_streaming,
        supports_vision,
        supports_embeddings,
        created_at,
        updated_at
      )
      VALUES
        (
          'model-chat',
          'provider-legacy',
          'Legacy Chat',
          'ignored-chat-provider-model-id',
          'Ignored Chat Display Name',
          'chat',
          8192,
          1,
          0,
          0,
          '2026-01-02T03:04:08.000Z',
          '2026-01-02T03:04:09.000Z'
        ),
        (
          'model-embedding',
          'provider-legacy',
          'Legacy Embedding',
          'ignored-embedding-provider-model-id',
          'Ignored Embedding Display Name',
          'embedding',
          NULL,
          0,
          0,
          1,
          '2026-01-02T03:04:10.000Z',
          '2026-01-02T03:04:11.000Z'
        );

      INSERT INTO projects (
        id,
        type,
        title,
        language,
        nsfw,
        tags_json,
        provider_id,
        chat_model_id,
        embedding_model_id,
        settings_json,
        created_at,
        updated_at,
        last_opened_at
      )
      VALUES (
        'project-legacy',
        'chat',
        'Legacy Project',
        'uk',
        1,
        '["legacy","import"]',
        'provider-legacy',
        'model-chat',
        'model-embedding',
        '{"temperature":0.7}',
        '2026-01-02T03:04:12.000Z',
        '2026-01-02T03:04:13.000Z',
        '2026-01-02T03:04:14.000Z'
      );

      INSERT INTO sessions (
        id,
        project_id,
        title,
        status,
        settings_json,
        created_at,
        updated_at,
        last_message_at
      )
      VALUES (
        'session-legacy',
        'project-legacy',
        'Legacy Session',
        'active',
        '{"persona":"import-test"}',
        '2026-01-02T03:04:15.000Z',
        '2026-01-02T03:04:16.000Z',
        '2026-01-02T03:04:18.000Z'
      );

      INSERT INTO messages (
        id,
        project_id,
        session_id,
        order_index,
        role,
        status,
        content,
        metadata_json,
        token_count,
        created_at,
        updated_at
      )
      VALUES
        (
          'message-user',
          'project-legacy',
          'session-legacy',
          0,
          'user',
          'complete',
          'Please import me',
          '{"attachments":["file-legacy"]}',
          4,
          '2026-01-02T03:04:17.000Z',
          '2026-01-02T03:04:17.000Z'
        ),
        (
          'message-assistant',
          'project-legacy',
          'session-legacy',
          1,
          'assistant',
          'complete',
          'Imported',
          '{"usage":{"total":6}}',
          2,
          '2026-01-02T03:04:18.000Z',
          '2026-01-02T03:04:18.000Z'
        );

      INSERT INTO files (
        id,
        project_id,
        session_id,
        original_name,
        mime_type,
        file_path,
        sha256,
        size_bytes,
        status,
        metadata_json,
        created_at,
        updated_at
      )
      VALUES (
        'file-legacy',
        'project-legacy',
        'session-legacy',
        'legacy.txt',
        'text/plain',
        'legacy/file.txt',
        'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        42,
        'indexed',
        '{"pages":1}',
        '2026-01-02T03:04:19.000Z',
        '2026-01-02T03:04:20.000Z'
      );

      INSERT INTO background_jobs (
        id,
        type,
        status,
        scope_type,
        project_id,
        session_id,
        file_id,
        progress,
        user_status,
        details_json,
        error_json,
        created_at,
        updated_at,
        started_at,
        finished_at
      )
      VALUES (
        'job-legacy',
        'file.index',
        'succeeded',
        'file',
        'project-legacy',
        'session-legacy',
        'file-legacy',
        1,
        'Indexed',
        '{"chunks":3}',
        NULL,
        '2026-01-02T03:04:21.000Z',
        '2026-01-02T03:04:22.000Z',
        '2026-01-02T03:04:21.000Z',
        '2026-01-02T03:04:22.000Z'
      );

      INSERT INTO memory_items (
        id,
        scope_type,
        project_id,
        session_id,
        type,
        status,
        priority,
        content,
        source_type,
        source_message_id,
        source_file_id,
        pinned,
        confidence,
        metadata_json,
        created_at,
        updated_at
      )
      VALUES (
        'memory-item-legacy',
        'project',
        'project-legacy',
        'session-legacy',
        'fact',
        'active',
        5,
        'Legacy fact',
        'message',
        'message-user',
        NULL,
        1,
        0.9,
        '{"source":"legacy"}',
        '2026-01-02T03:04:23.000Z',
        '2026-01-02T03:04:24.000Z'
      );

      INSERT INTO memory_events (
        id,
        memory_item_id,
        project_id,
        session_id,
        event_type,
        payload_json,
        created_at
      )
      VALUES (
        'memory-event-legacy',
        'memory-item-legacy',
        'project-legacy',
        'session-legacy',
        'created',
        '{"reason":"import"}',
        '2026-01-02T03:04:25.000Z'
      );

      INSERT INTO memory_candidates (
        id,
        scope_type,
        project_id,
        session_id,
        type,
        content,
        confidence,
        source_type,
        source_message_id,
        source_file_id,
        status,
        metadata_json,
        created_at,
        updated_at
      )
      VALUES (
        'memory-candidate-legacy',
        'session',
        'project-legacy',
        'session-legacy',
        'preference',
        'Legacy candidate',
        0.8,
        'file',
        NULL,
        'file-legacy',
        'pending',
        '{"rank":1}',
        '2026-01-02T03:04:26.000Z',
        '2026-01-02T03:04:27.000Z'
      );

      INSERT INTO summaries (
        id,
        project_id,
        session_id,
        kind,
        status,
        content,
        range_start_message_id,
        range_end_message_id,
        metadata_json,
        created_at,
        updated_at
      )
      VALUES (
        'summary-legacy',
        'project-legacy',
        'session-legacy',
        'range',
        'active',
        'Legacy summary',
        'message-user',
        'message-assistant',
        '{"messageCount":2}',
        '2026-01-02T03:04:28.000Z',
        '2026-01-02T03:04:29.000Z'
      );
    `);
    mutate?.(db);
  } finally {
    db.close();
  }

  return {
    dbPath,
    cleanup: () => rm(root, { recursive: true, force: true }),
  };
}

async function countRows(
  db: ReturnType<typeof createPostgresKysely>,
  table: ImportTable,
): Promise<number> {
  const row = await db
    .selectFrom(table)
    .select(({ fn }) => fn.countAll<number>().as('count'))
    .executeTakeFirstOrThrow();

  return Number(row.count);
}

describe('importSqliteToPostgres', () => {
  it(
    'imports legacy SQLite rows into Postgres and skips duplicates on rerun',
    async () => {
      const legacy = await createLegacySqliteDb();
      const fixture = await createPostgresTestDb();
      const postgresDb = createPostgresKysely(fixture.pool);

      try {
        await runPostgresMigrations(fixture.pool, postgresMigrations);

        const firstImport = await importSqliteToPostgres({
          sqliteDbPath: legacy.dbPath,
          postgresDb,
        });

        expect(firstImport).toEqual({
          appSettings: 1,
          providers: 1,
          providerModels: 2,
          projects: 1,
          sessions: 1,
          messages: 2,
          files: 1,
          backgroundJobs: 1,
          memoryItems: 1,
          memoryEvents: 1,
          memoryCandidates: 1,
          summaries: 1,
        });

        await expect(
          Promise.all([
            countRows(postgresDb, 'app_settings'),
            countRows(postgresDb, 'providers'),
            countRows(postgresDb, 'provider_models'),
            countRows(postgresDb, 'projects'),
            countRows(postgresDb, 'sessions'),
            countRows(postgresDb, 'messages'),
            countRows(postgresDb, 'files'),
            countRows(postgresDb, 'background_jobs'),
            countRows(postgresDb, 'memory_items'),
            countRows(postgresDb, 'memory_events'),
            countRows(postgresDb, 'memory_candidates'),
            countRows(postgresDb, 'summaries'),
          ]),
        ).resolves.toEqual([1, 1, 2, 1, 1, 2, 1, 1, 1, 1, 1, 1]);

        const provider = await postgresDb
          .selectFrom('providers')
          .selectAll()
          .where('id', '=', 'provider-legacy')
          .executeTakeFirstOrThrow();
        const model = await postgresDb
          .selectFrom('provider_models')
          .selectAll()
          .where('id', '=', 'model-chat')
          .executeTakeFirstOrThrow();
        const project = await postgresDb
          .selectFrom('projects')
          .selectAll()
          .where('id', '=', 'project-legacy')
          .executeTakeFirstOrThrow();
        const file = await postgresDb
          .selectFrom('files')
          .selectAll()
          .where('id', '=', 'file-legacy')
          .executeTakeFirstOrThrow();
        const job = await postgresDb
          .selectFrom('background_jobs')
          .selectAll()
          .where('id', '=', 'job-legacy')
          .executeTakeFirstOrThrow();
        const memoryItem = await postgresDb
          .selectFrom('memory_items')
          .selectAll()
          .where('id', '=', 'memory-item-legacy')
          .executeTakeFirstOrThrow();
        const summary = await postgresDb
          .selectFrom('summaries')
          .selectAll()
          .where('id', '=', 'summary-legacy')
          .executeTakeFirstOrThrow();

        expect(provider).toMatchObject({
          enabled: false,
          settings_json: { headers: { 'x-legacy': 'yes' } },
        });
        expect(model).toMatchObject({
          provider_model_id: 'Legacy Chat',
          display_name: 'Legacy Chat',
          name: 'Legacy Chat',
          supports_streaming: true,
          supports_vision: false,
          supports_embeddings: false,
        });
        expect(project).toMatchObject({
          nsfw: true,
          tags_json: ['legacy', 'import'],
          settings_json: { temperature: 0.7 },
        });
        expect(file).toMatchObject({
          storage_key: null,
          kind: 'unknown',
          metadata_json: { pages: 1 },
        });
        expect(job).toMatchObject({
          priority: 0,
          attempts: 0,
          max_attempts: 3,
          details_json: { chunks: 3 },
          error_json: null,
          result_json: null,
        });
        expect(memoryItem).toMatchObject({
          pinned: true,
          metadata_json: { source: 'legacy' },
        });
        expect(summary).toMatchObject({
          metadata_json: { messageCount: 2 },
        });
        expect(new Date(project.created_at).toISOString()).toBe('2026-01-02T03:04:12.000Z');

        const secondImport = await importSqliteToPostgres({
          sqliteDbPath: legacy.dbPath,
          postgresDb,
        });

        expect(secondImport).toEqual({
          appSettings: 0,
          providers: 0,
          providerModels: 0,
          projects: 0,
          sessions: 0,
          messages: 0,
          files: 0,
          backgroundJobs: 0,
          memoryItems: 0,
          memoryEvents: 0,
          memoryCandidates: 0,
          summaries: 0,
        });
      } finally {
        await postgresDb.destroy();
        await fixture.cleanup();
        await legacy.cleanup();
      }
    },
    postgresTestTimeoutMs,
  );

  it(
    'rejects non-string legacy JSON values and rolls back earlier table imports',
    async () => {
      const legacy = await createLegacySqliteDb((db) => {
        db.prepare("UPDATE files SET metadata_json = X'7B7D' WHERE id = 'file-legacy'").run();
      });
      const fixture = await createPostgresTestDb();
      const postgresDb = createPostgresKysely(fixture.pool);

      try {
        await runPostgresMigrations(fixture.pool, postgresMigrations);

        await expect(
          importSqliteToPostgres({
            sqliteDbPath: legacy.dbPath,
            postgresDb,
          }),
        ).rejects.toThrow(/files\.metadata_json.*file-legacy.*blob/i);

        await expect(
          Promise.all([
            countRows(postgresDb, 'app_settings'),
            countRows(postgresDb, 'providers'),
            countRows(postgresDb, 'provider_models'),
            countRows(postgresDb, 'projects'),
            countRows(postgresDb, 'sessions'),
            countRows(postgresDb, 'messages'),
            countRows(postgresDb, 'files'),
          ]),
        ).resolves.toEqual([0, 0, 0, 0, 0, 0, 0]);
      } finally {
        await postgresDb.destroy();
        await fixture.cleanup();
        await legacy.cleanup();
      }
    },
    postgresTestTimeoutMs,
  );

  it(
    'rejects invalid legacy boolean values and rolls back earlier table imports',
    async () => {
      const legacy = await createLegacySqliteDb((db) => {
        db.exec('PRAGMA ignore_check_constraints = ON;');
        db.prepare("UPDATE providers SET enabled = 2 WHERE id = 'provider-legacy'").run();
        db.exec('PRAGMA ignore_check_constraints = OFF;');
      });
      const fixture = await createPostgresTestDb();
      const postgresDb = createPostgresKysely(fixture.pool);

      try {
        await runPostgresMigrations(fixture.pool, postgresMigrations);

        await expect(
          importSqliteToPostgres({
            sqliteDbPath: legacy.dbPath,
            postgresDb,
          }),
        ).rejects.toThrow(/providers\.enabled.*provider-legacy/i);

        await expect(
          Promise.all([
            countRows(postgresDb, 'app_settings'),
            countRows(postgresDb, 'providers'),
            countRows(postgresDb, 'provider_models'),
          ]),
        ).resolves.toEqual([0, 0, 0]);
      } finally {
        await postgresDb.destroy();
        await fixture.cleanup();
        await legacy.cleanup();
      }
    },
    postgresTestTimeoutMs,
  );

  it(
    'imports large legacy message tables without exceeding Postgres parameter limits',
    async () => {
      const legacy = await createLegacySqliteDb((db) => {
        db.exec('BEGIN;');
        const insertMessage = db.prepare(`
        INSERT INTO messages (
          id,
          project_id,
          session_id,
          order_index,
          role,
          status,
          content,
          metadata_json,
          token_count,
          created_at,
          updated_at
        )
        VALUES (?, 'project-legacy', 'session-legacy', ?, 'user', 'complete', ?, '{}', 1, ?, ?)
      `);

        try {
          for (let index = 2; index < largeMessageCount; index += 1) {
            insertMessage.run(
              `message-bulk-${index}`,
              index,
              `Bulk legacy message ${index}`,
              '2026-01-03T00:00:00.000Z',
              '2026-01-03T00:00:00.000Z',
            );
          }

          db.exec('COMMIT;');
        } catch (error) {
          db.exec('ROLLBACK;');
          throw error;
        }
      });
      const fixture = await createPostgresTestDb();
      const postgresDb = createPostgresKysely(fixture.pool);

      try {
        await runPostgresMigrations(fixture.pool, postgresMigrations);

        const result = await importSqliteToPostgres({
          sqliteDbPath: legacy.dbPath,
          postgresDb,
        });

        expect(result.messages).toBe(largeMessageCount);
        await expect(countRows(postgresDb, 'messages')).resolves.toBe(largeMessageCount);
      } finally {
        await postgresDb.destroy();
        await fixture.cleanup();
        await legacy.cleanup();
      }
    },
    postgresTestTimeoutMs,
  );
});
