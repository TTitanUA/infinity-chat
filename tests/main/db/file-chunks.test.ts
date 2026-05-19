// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { sqlMigrations } from '@main/db/migrations';
import { runSqlMigrations } from '@main/db/migration-runner';
import { createRepositories } from '@main/db/repositories';
import { createTemporaryDb } from './test-db';

async function createFixture() {
  const temporaryDb = await createTemporaryDb();
  runSqlMigrations(temporaryDb.connection.native, sqlMigrations);
  const repos = createRepositories(temporaryDb.connection.db);
  const project = await repos.projects.createProject({ title: 'Files', type: 'chat', tags: [] });
  const session = await repos.sessions.createSession({ projectId: project.id, title: 'Default' });
  const file = await repos.files.registerFile({
    projectId: project.id,
    sessionId: session.id,
    originalName: 'notes.md',
    mimeType: 'text/markdown',
    filePath: 'F:\\stored\\notes.md',
    sha256: 'notes-hash',
    sizeBytes: 128,
    metadata: { kind: 'rag-text' },
  });

  return { ...temporaryDb, file, project, repos, session };
}

describe('file chunks persistence', () => {
  it('stores chunks, replaces previous chunks, and indexes text with FTS', async () => {
    const fixture = await createFixture();

    try {
      const first = await fixture.repos.files.replaceFileChunks({
        fileId: fixture.file.id,
        projectId: fixture.project.id,
        sessionId: fixture.session.id,
        chunks: [
          {
            chunkIndex: 0,
            content: 'Первая заметка про локальную память.',
            charStart: 0,
            charEnd: 36,
            tokenEstimate: 6,
            vectorId: 'vector-a',
            metadata: { heading: 'Intro' },
          },
          {
            chunkIndex: 1,
            content: 'Вторая заметка про RAG pipeline.',
            charStart: 37,
            charEnd: 70,
            tokenEstimate: 5,
            vectorId: 'vector-b',
          },
        ],
      });

      expect(first).toHaveLength(2);
      expect(first[0]).toMatchObject({
        file_id: fixture.file.id,
        project_id: fixture.project.id,
        session_id: fixture.session.id,
        chunk_index: 0,
        embedding_status: 'embedded',
        vector_id: 'vector-a',
      });

      await fixture.repos.files.replaceFileChunks({
        fileId: fixture.file.id,
        projectId: fixture.project.id,
        sessionId: fixture.session.id,
        chunks: [
          {
            chunkIndex: 0,
            content: 'Обновленная заметка про поиск.',
            charStart: 0,
            charEnd: 31,
            tokenEstimate: 4,
            vectorId: 'vector-c',
          },
        ],
      });

      const chunks = await fixture.repos.files.listFileChunks(fixture.file.id);
      const searchResults = await fixture.repos.files.searchFileChunks({
        projectId: fixture.project.id,
        query: 'поиск',
      });

      expect(chunks).toHaveLength(1);
      expect(chunks[0]?.vector_id).toBe('vector-c');
      expect(searchResults[0]?.chunk.content).toContain('поиск');
    } finally {
      await fixture.cleanup();
    }
  });

  it('updates file status and metadata without dropping existing metadata keys', async () => {
    const fixture = await createFixture();

    try {
      const updated = await fixture.repos.files.updateFileIngestionState(fixture.file.id, {
        status: 'embedding',
        metadataPatch: {
          chunkCount: 2,
          ingestionStage: 'embedding',
        },
      });

      expect(updated.status).toBe('embedding');
      expect(updated.metadata_json).toContain('"kind":"rag-text"');
      expect(updated.metadata_json).toContain('"chunkCount":2');
    } finally {
      await fixture.cleanup();
    }
  });
});
