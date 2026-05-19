// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createRepositories } from '@main/db/repositories';
import { createPostgresKysely } from '@main/db/postgres';
import { postgresMigrations } from '@main/db/postgres-migrations';
import { runPostgresMigrations } from '@main/db/postgres-migration-runner';
import { createPostgresTestDb } from './postgres-test-db';

describe('Postgres repositories', () => {
  it('creates a project, session, message and background job', async () => {
    const fixture = await createPostgresTestDb();
    const db = createPostgresKysely(fixture.pool);

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      const repos = createRepositories(db);

      const project = await repos.projects.createProject({
        title: 'Docker Memory',
        type: 'chat',
        tags: ['docker'],
      });
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Default',
      });
      const message = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Привет из Postgres',
        metadata: { transport: 'postgres' },
      });
      const job = await repos.jobs.createJob({
        type: 'health.check',
        scopeType: 'app',
        userStatus: 'Проверяем сервисы',
        details: { source: 'postgres-test' },
      });

      expect(project).toMatchObject({
        title: 'Docker Memory',
        nsfw: false,
        tags_json: ['docker'],
      });
      expect(session).toMatchObject({
        project_id: project.id,
        settings_json: {},
      });
      expect(message).toMatchObject({
        project_id: project.id,
        session_id: session.id,
        order_index: 0,
        content: 'Привет из Postgres',
        metadata_json: { transport: 'postgres' },
      });
      expect(job).toMatchObject({
        status: 'queued',
        progress: 0,
        details_json: { source: 'postgres-test' },
      });
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });
});
