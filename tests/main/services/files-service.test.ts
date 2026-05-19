// @vitest-environment node

import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { sqlMigrations } from '@main/db/migrations';
import { runSqlMigrations } from '@main/db/migration-runner';
import { ensureDatabasePaths } from '@main/db/paths';
import { createRepositories } from '@main/db/repositories';
import { openSqliteConnection, closeSqliteConnection } from '@main/db/sqlite';
import { createFilesService } from '@main/services/files-service';

describe('files service', () => {
  it('selects, copies and queues text files for ingestion', async () => {
    const root = join(tmpdir(), `infinity-files-service-${crypto.randomUUID()}`);
    const sourceDir = join(root, 'selected');
    const userDataPath = join(root, 'user-data');
    await mkdir(sourceDir, { recursive: true });
    const sourcePath = join(sourceDir, 'notes.md');
    await writeFile(sourcePath, '# Notes\n\nLocal RAG.', 'utf8');
    const paths = await ensureDatabasePaths(userDataPath);
    const connection = openSqliteConnection(paths.dbPath);
    runSqlMigrations(connection.native, sqlMigrations);
    const repos = createRepositories(connection.db);
    const project = await repos.projects.createProject({ title: 'Files', type: 'chat', tags: [] });
    const session = await repos.sessions.createSession({ projectId: project.id, title: 'Default' });
    const enqueue = vi.fn(async () => undefined);
    const service = createFilesService(repos, paths, {
      enqueueIngestion: enqueue,
      pickFiles: async () => [sourcePath],
    });

    try {
      const result = await service.selectAndRegister({
        projectId: project.id,
        sessionId: session.id,
      });

      expect(result.cancelled).toBe(false);
      expect(result.registered[0]?.kind).toBe('rag-text');
      expect(result.registered[0]?.job).toMatchObject({
        type: 'file.ingestion',
        status: 'queued',
        fileId: result.registered[0]?.file.id,
      });
      expect(enqueue).toHaveBeenCalledWith(
        expect.objectContaining({
          fileId: result.registered[0]?.file.id,
          jobId: result.registered[0]?.job?.id,
        }),
      );
    } finally {
      await closeSqliteConnection(connection);
      await rm(root, { recursive: true, force: true });
    }
  });

  it('registers images without ingestion jobs and includes a vision warning', async () => {
    const root = join(tmpdir(), `infinity-files-image-${crypto.randomUUID()}`);
    const sourceDir = join(root, 'selected');
    const userDataPath = join(root, 'user-data');
    await mkdir(sourceDir, { recursive: true });
    const sourcePath = join(sourceDir, 'image.png');
    await writeFile(sourcePath, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const paths = await ensureDatabasePaths(userDataPath);
    const connection = openSqliteConnection(paths.dbPath);
    runSqlMigrations(connection.native, sqlMigrations);
    const repos = createRepositories(connection.db);
    const project = await repos.projects.createProject({ title: 'Images', type: 'chat', tags: [] });
    const service = createFilesService(repos, paths, {
      enqueueIngestion: vi.fn(async () => undefined),
      pickFiles: async () => [sourcePath],
    });

    try {
      const result = await service.selectAndRegister({ projectId: project.id });

      expect(result.registered[0]).toMatchObject({
        kind: 'image-attachment',
        job: null,
        warning: 'Vision недоступен для выбранной модели.',
      });
    } finally {
      await closeSqliteConnection(connection);
      await rm(root, { recursive: true, force: true });
    }
  });

  it('rejects an unknown project before copying selected files', async () => {
    const root = join(tmpdir(), `infinity-files-invalid-project-${crypto.randomUUID()}`);
    const sourceDir = join(root, 'selected');
    const userDataPath = join(root, 'user-data');
    await mkdir(sourceDir, { recursive: true });
    const sourcePath = join(sourceDir, 'notes.md');
    await writeFile(sourcePath, '# Notes\n\nLocal RAG.', 'utf8');
    const paths = await ensureDatabasePaths(userDataPath);
    const connection = openSqliteConnection(paths.dbPath);
    runSqlMigrations(connection.native, sqlMigrations);
    const repos = createRepositories(connection.db);
    const service = createFilesService(repos, paths, {
      enqueueIngestion: vi.fn(async () => undefined),
      pickFiles: async () => [sourcePath],
    });

    try {
      await expect(service.selectAndRegister({ projectId: 'missing-project' })).rejects.toThrow(
        new RangeError('Проект не найден.'),
      );
      await expect(readdir(join(paths.filesDir, 'missing-project'))).rejects.toThrow();
    } finally {
      await closeSqliteConnection(connection);
      await rm(root, { recursive: true, force: true });
    }
  });

  it('rejects a session from another project before copying selected files', async () => {
    const root = join(tmpdir(), `infinity-files-wrong-session-${crypto.randomUUID()}`);
    const sourceDir = join(root, 'selected');
    const userDataPath = join(root, 'user-data');
    await mkdir(sourceDir, { recursive: true });
    const sourcePath = join(sourceDir, 'notes.md');
    await writeFile(sourcePath, '# Notes\n\nLocal RAG.', 'utf8');
    const paths = await ensureDatabasePaths(userDataPath);
    const connection = openSqliteConnection(paths.dbPath);
    runSqlMigrations(connection.native, sqlMigrations);
    const repos = createRepositories(connection.db);
    const project = await repos.projects.createProject({
      title: 'Files',
      type: 'chat',
      tags: [],
    });
    const otherProject = await repos.projects.createProject({
      title: 'Other',
      type: 'chat',
      tags: [],
    });
    const otherSession = await repos.sessions.createSession({
      projectId: otherProject.id,
      title: 'Other session',
    });
    const service = createFilesService(repos, paths, {
      enqueueIngestion: vi.fn(async () => undefined),
      pickFiles: async () => [sourcePath],
    });

    try {
      await expect(
        service.selectAndRegister({
          projectId: project.id,
          sessionId: otherSession.id,
        }),
      ).rejects.toThrow(new RangeError('Сессия не принадлежит выбранному проекту.'));
      await expect(readdir(join(paths.filesDir, project.id))).rejects.toThrow();
    } finally {
      await closeSqliteConnection(connection);
      await rm(root, { recursive: true, force: true });
    }
  });
});
