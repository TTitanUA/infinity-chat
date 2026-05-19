// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { sqlMigrations } from '@main/db/migrations';
import { runSqlMigrations } from '@main/db/migration-runner';
import { createRepositories } from '@main/db/repositories';
import type { FileRow, ProjectRow, SessionRow } from '@main/db/schema';
import { createTemporaryDb } from './test-db';

type MetadataObject = Record<string, unknown>;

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

async function createCrossProjectFixture() {
  const temporaryDb = await createTemporaryDb();
  runSqlMigrations(temporaryDb.connection.native, sqlMigrations);
  const repos = createRepositories(temporaryDb.connection.db);
  const projectA = await repos.projects.createProject({
    title: 'Project A',
    type: 'chat',
    tags: [],
  });
  const projectB = await repos.projects.createProject({
    title: 'Project B',
    type: 'chat',
    tags: [],
  });
  const sessionA = await repos.sessions.createSession({
    projectId: projectA.id,
    title: 'Session A',
  });
  const sessionB = await repos.sessions.createSession({
    projectId: projectB.id,
    title: 'Session B',
  });
  const fileA = await repos.files.registerFile({
    projectId: projectA.id,
    sessionId: sessionA.id,
    originalName: 'a.md',
    mimeType: 'text/markdown',
    filePath: 'F:\\stored\\a.md',
    sha256: 'a-hash',
    sizeBytes: 64,
  });

  return { ...temporaryDb, fileA, projectA, projectB, repos, sessionA, sessionB };
}

function insertRawFileChunk(
  connection: Awaited<ReturnType<typeof createTemporaryDb>>['connection'],
  scope: {
    readonly id: string;
    readonly file: FileRow;
    readonly project: ProjectRow;
    readonly session: SessionRow;
  },
): void {
  connection.native
    .prepare(
      `
        INSERT INTO file_chunks (
          id,
          file_id,
          project_id,
          session_id,
          chunk_index,
          content,
          token_estimate,
          char_start,
          char_end
        )
        VALUES (?, ?, ?, ?, 0, 'scope mismatch chunk', 3, 0, 20)
      `,
    )
    .run(scope.id, scope.file.id, scope.project.id, scope.session.id);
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
      const oldSearchResults = await fixture.repos.files.searchFileChunks({
        projectId: fixture.project.id,
        query: 'локальную',
      });

      expect(chunks).toHaveLength(1);
      expect(chunks[0]?.vector_id).toBe('vector-c');
      expect(searchResults[0]?.chunk.content).toContain('поиск');
      expect(oldSearchResults).toEqual([]);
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
      expect(JSON.parse(updated.metadata_json) as MetadataObject).toEqual({
        chunkCount: 2,
        ingestionStage: 'embedding',
        kind: 'rag-text',
      });
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects raw chunks whose file, project, and session scopes do not match', async () => {
    const fixture = await createCrossProjectFixture();

    try {
      expect(() =>
        insertRawFileChunk(fixture.connection, {
          id: 'wrong-project-chunk',
          file: fixture.fileA,
          project: fixture.projectB,
          session: fixture.sessionB,
        }),
      ).toThrow(/project mismatch/i);

      expect(() =>
        insertRawFileChunk(fixture.connection, {
          id: 'wrong-session-chunk',
          file: fixture.fileA,
          project: fixture.projectA,
          session: fixture.sessionB,
        }),
      ).toThrow(/session_id project mismatch/i);
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects repository replacements with mismatched file ownership without deleting existing chunks', async () => {
    const fixture = await createCrossProjectFixture();

    try {
      await fixture.repos.files.replaceFileChunks({
        fileId: fixture.fileA.id,
        projectId: fixture.projectA.id,
        sessionId: fixture.sessionA.id,
        chunks: [
          {
            chunkIndex: 0,
            content: 'original chunk',
            charStart: 0,
            charEnd: 14,
            tokenEstimate: 2,
          },
        ],
      });

      await expect(
        fixture.repos.files.replaceFileChunks({
          fileId: fixture.fileA.id,
          projectId: fixture.projectB.id,
          sessionId: fixture.sessionB.id,
          chunks: [
            {
              chunkIndex: 0,
              content: 'wrong project chunk',
              charStart: 0,
              charEnd: 19,
              tokenEstimate: 3,
            },
          ],
        }),
      ).rejects.toThrow(/project mismatch/i);

      const chunks = await fixture.repos.files.listFileChunks(fixture.fileA.id);

      expect(chunks).toHaveLength(1);
      expect(chunks[0]?.content).toBe('original chunk');
    } finally {
      await fixture.cleanup();
    }
  });

  it('sets chunk session to null when deleting the tied session', async () => {
    const fixture = await createFixture();

    try {
      await fixture.repos.files.replaceFileChunks({
        fileId: fixture.file.id,
        projectId: fixture.project.id,
        sessionId: fixture.session.id,
        chunks: [
          {
            chunkIndex: 0,
            content: 'session scoped chunk',
            charStart: 0,
            charEnd: 20,
            tokenEstimate: 3,
          },
        ],
      });

      fixture.connection.native
        .prepare('DELETE FROM sessions WHERE id = ?')
        .run(fixture.session.id);

      const chunk = await fixture.repos.files.listFileChunks(fixture.file.id);
      const file = await fixture.repos.files.getFile(fixture.file.id);

      expect(chunk).toHaveLength(1);
      expect(chunk[0]?.project_id).toBe(fixture.project.id);
      expect(chunk[0]?.session_id).toBeNull();
      expect(file?.project_id).toBe(fixture.project.id);
      expect(file?.session_id).toBeNull();
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects file scope updates that would orphan existing chunk scope', async () => {
    const fixture = await createCrossProjectFixture();

    try {
      await fixture.repos.files.replaceFileChunks({
        fileId: fixture.fileA.id,
        projectId: fixture.projectA.id,
        sessionId: fixture.sessionA.id,
        chunks: [
          {
            chunkIndex: 0,
            content: 'project scoped chunk',
            charStart: 0,
            charEnd: 20,
            tokenEstimate: 3,
          },
        ],
      });

      expect(() =>
        fixture.connection.native
          .prepare('UPDATE files SET project_id = ?, session_id = NULL WHERE id = ?')
          .run(fixture.projectB.id, fixture.fileA.id),
      ).toThrow(/project mismatch/i);
    } finally {
      await fixture.cleanup();
    }
  });
});
