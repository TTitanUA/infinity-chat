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

  it('rejects mismatched replacement chunk file ids before deleting existing chunks', async () => {
    const fixture = await createPostgresTestDb();
    const db = createPostgresKysely(fixture.pool);

    try {
      await runPostgresMigrations(fixture.pool, postgresMigrations);
      const repos = createRepositories(db);
      const project = await repos.projects.createProject({
        title: 'Chunk Safety',
        type: 'chat',
        tags: [],
      });
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Chunk Session',
      });
      const file = await repos.files.registerFile({
        projectId: project.id,
        sessionId: session.id,
        originalName: 'notes.md',
        mimeType: 'text/markdown',
        filePath: 'vault-file',
        storageKey: 'vault-file',
        kind: 'rag-text',
        sha256: 'a'.repeat(64),
        sizeBytes: 12,
      });

      await repos.files.replaceFileChunks({
        fileId: file.id,
        chunks: [
          {
            id: 'chunk-existing',
            fileId: file.id,
            projectId: project.id,
            sessionId: session.id,
            chunkIndex: 0,
            content: 'existing chunk',
            tokenEstimate: 4,
            charStart: 0,
            charEnd: 14,
            embeddingStatus: 'embedded',
            vectorId: 'vector-existing',
          },
        ],
      });

      await expect(
        repos.files.replaceFileChunks({
          fileId: file.id,
          chunks: [
            {
              id: 'chunk-wrong-file',
              fileId: 'other-file',
              projectId: project.id,
              sessionId: session.id,
              chunkIndex: 0,
              content: 'wrong file',
              tokenEstimate: 3,
              charStart: 0,
              charEnd: 10,
              embeddingStatus: 'embedded',
              vectorId: 'vector-new',
            },
          ],
        }),
      ).rejects.toThrow(/chunk fileId must match replacement fileId/i);

      const chunks = await db
        .selectFrom('file_chunks')
        .select(['id', 'content', 'vector_id'])
        .where('file_id', '=', file.id)
        .execute();

      expect(chunks).toEqual([
        {
          id: 'chunk-existing',
          content: 'existing chunk',
          vector_id: 'vector-existing',
        },
      ]);
    } finally {
      await db.destroy();
      await fixture.cleanup();
    }
  });
});
