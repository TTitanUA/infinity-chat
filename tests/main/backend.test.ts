// @vitest-environment node

import { mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createMainBackend } from '@main/backend';
import { defaultDevFileVaultToken } from '@main/config/local-services';
import { postgresMigrations } from '@main/db/postgres-migrations';
import { runPostgresMigrations } from '@main/db/postgres-migration-runner';
import { createPostgresTestDb } from './db/postgres-test-db';

describe('main backend', () => {
  it('initializes the Postgres backend with Electron userData paths', async () => {
    const userDataPath = join(tmpdir(), `infinity-chat-backend-${crypto.randomUUID()}`);
    await mkdir(userDataPath, { recursive: true });
    const postgres = await createPostgresTestDb();

    const backend = await createMainBackend({ postgresPool: postgres.pool, userDataPath });

    try {
      expect(backend.paths.dataDir).toBe(join(userDataPath, 'data'));
      await expect(backend.services.setup.getStatus()).resolves.toMatchObject({
        databasePath: 'postgres://127.0.0.1:17001/infinity_chat',
      });

      await backend.repositories.appSettings.set('theme', { mode: 'dark' });

      await expect(backend.repositories.appSettings.get('theme')).resolves.toEqual({
        mode: 'dark',
      });
    } finally {
      await backend.dispose();
      await postgres.cleanup();
      await rm(userDataPath, { force: true, recursive: true });
    }
  });

  it('starts and stops the file ingestion runner with backend lifecycle', async () => {
    const userDataPath = join(tmpdir(), `infinity-chat-backend-${crypto.randomUUID()}`);
    await mkdir(userDataPath, { recursive: true });
    const postgres = await createPostgresTestDb();
    const backend = await createMainBackend({ postgresPool: postgres.pool, userDataPath });
    const runner = backend.services.fileIngestionRunner;

    try {
      expect(runner?.isRunning()).toBe(true);
    } finally {
      await backend.dispose();
      expect(runner?.isRunning()).toBe(false);
      await postgres.cleanup();
      await rm(userDataPath, { force: true, recursive: true });
    }
  });

  it('uses the effective local file-vault token instead of a stale stored token', async () => {
    const userDataPath = join(tmpdir(), `infinity-chat-backend-${crypto.randomUUID()}`);
    await mkdir(userDataPath, { recursive: true });
    const postgres = await createPostgresTestDb();
    await runPostgresMigrations(postgres.pool, postgresMigrations);
    await postgres.pool.query(
      `
        INSERT INTO app_settings (key, value_json, updated_at)
        VALUES ('localServices.fileVaultToken', $1::jsonb, now())
      `,
      [JSON.stringify('stale-file-vault-token')],
    );

    const backend = await createMainBackend({ postgresPool: postgres.pool, userDataPath });

    try {
      expect(backend.localServicesConfig.fileVault.token).toBe(defaultDevFileVaultToken);
    } finally {
      await backend.dispose();
      await postgres.cleanup();
      await rm(userDataPath, { force: true, recursive: true });
    }
  });
});
