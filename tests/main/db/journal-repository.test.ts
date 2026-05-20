// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createPostgresKysely } from '@main/db/postgres';
import { postgresMigrations } from '@main/db/postgres-migrations';
import { runPostgresMigrations } from '@main/db/postgres-migration-runner';
import { createRepositories } from '@main/db/repositories';
import { createPostgresTestDb } from './postgres-test-db';

async function createMigratedRepositories() {
  const fixture = await createPostgresTestDb();
  const db = createPostgresKysely(fixture.pool);
  await runPostgresMigrations(fixture.pool, postgresMigrations);

  return {
    repos: createRepositories(db),
    cleanup: async () => {
      await db.destroy();
      await fixture.cleanup();
    },
  };
}

describe('journal repository', () => {
  it('inserts, lists and clears journal entries with filters', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const provider = await repos.providers.createProvider({
        name: 'Local Provider',
        kind: 'openai-compatible',
        baseUrl: 'http://127.0.0.1:11434/v1',
      });
      const project = await repos.projects.createProject({
        title: 'Journal Project',
        type: 'chat',
        tags: [],
        providerId: provider.id,
      });
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Journal Session',
      });
      const job = await repos.jobs.createJob({
        type: 'provider.request',
        scopeType: 'session',
        projectId: project.id,
        sessionId: session.id,
        userStatus: 'Sending provider request',
      });

      await repos.journal.insert({
        level: 'debug',
        source: 'provider',
        area: 'chat',
        event: 'provider.chat.request',
        message: 'Sending chat completion request.',
        projectId: project.id,
        sessionId: session.id,
        jobId: job.id,
        providerId: provider.id,
        runId: 'run-1',
        correlationId: 'corr-1',
        durationMs: 12,
        details: { model: 'local-model' },
        payload: { messages: [{ role: 'user', content: 'hello' }] },
      });
      await repos.journal.insert({
        level: 'error',
        source: 'file-vault',
        area: 'files',
        event: 'file.upload.failed',
        message: 'File upload failed.',
        error: { message: 'network down' },
      });

      await expect(repos.journal.list({ levels: ['debug'], limit: 20 })).resolves.toEqual([
        expect.objectContaining({
          level: 'debug',
          event: 'provider.chat.request',
          run_id: 'run-1',
          project_id: project.id,
          session_id: session.id,
          job_id: job.id,
          provider_id: provider.id,
          details_json: { model: 'local-model' },
          payload_json: { messages: [{ role: 'user', content: 'hello' }] },
        }),
      ]);

      await expect(
        repos.journal.list({
          areas: ['chat'],
          sources: ['provider'],
          runId: 'run-1',
          projectId: project.id,
          sessionId: session.id,
          query: 'local-model',
          limit: 999,
        }),
      ).resolves.toHaveLength(1);

      await expect(
        repos.journal.list({
          since: '2000-01-01T00:00:00.000Z',
          until: '2999-01-01T00:00:00.000Z',
          limit: 0,
        }),
      ).resolves.toHaveLength(1);

      await expect(repos.journal.clear({ olderThan: '2000-01-01T00:00:00.000Z' })).resolves.toBe(0);
      await expect(repos.journal.clear({ levels: ['debug'] })).resolves.toBe(1);
      await expect(repos.journal.list({ limit: 20 })).resolves.toEqual([
        expect.objectContaining({ level: 'error' }),
      ]);
      await expect(repos.journal.clear({ olderThan: '2999-01-01T00:00:00.000Z' })).resolves.toBe(1);
      await expect(repos.journal.list({ limit: 20 })).resolves.toEqual([]);
    } finally {
      await cleanup();
    }
  });
});
