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

  it('rejects retry for indexed text files', async () => {
    const root = join(tmpdir(), `infinity-files-retry-indexed-${crypto.randomUUID()}`);
    const userDataPath = join(root, 'user-data');
    const storedPath = join(root, 'stored', 'notes.md');
    await mkdir(join(root, 'stored'), { recursive: true });
    await writeFile(storedPath, '# Notes', 'utf8');
    const paths = await ensureDatabasePaths(userDataPath);
    const connection = openSqliteConnection(paths.dbPath);
    runSqlMigrations(connection.native, sqlMigrations);
    const repos = createRepositories(connection.db);
    const project = await repos.projects.createProject({ title: 'Files', type: 'chat', tags: [] });
    const file = await repos.files.registerFile({
      projectId: project.id,
      originalName: 'notes.md',
      mimeType: 'text/markdown',
      filePath: storedPath,
      sha256: 'hash',
      sizeBytes: 7,
      metadata: { kind: 'rag-text' },
    });
    await repos.files.updateFileStatus(file.id, 'indexed');
    const service = createFilesService(repos, paths, {
      enqueueIngestion: vi.fn(async () => undefined),
      pickFiles: async () => [],
    });

    try {
      await expect(service.retryIngestion({ fileId: file.id })).rejects.toThrow(
        new RangeError('Повторная индексация доступна только для файлов с ошибкой.'),
      );
    } finally {
      await closeSqliteConnection(connection);
      await rm(root, { recursive: true, force: true });
    }
  });

  it('rejects retry when an active ingestion job already exists for the file', async () => {
    const root = join(tmpdir(), `infinity-files-retry-active-${crypto.randomUUID()}`);
    const userDataPath = join(root, 'user-data');
    const storedPath = join(root, 'stored', 'notes.md');
    await mkdir(join(root, 'stored'), { recursive: true });
    await writeFile(storedPath, '# Notes', 'utf8');
    const paths = await ensureDatabasePaths(userDataPath);
    const connection = openSqliteConnection(paths.dbPath);
    runSqlMigrations(connection.native, sqlMigrations);
    const repos = createRepositories(connection.db);
    const project = await repos.projects.createProject({ title: 'Files', type: 'chat', tags: [] });
    const file = await repos.files.registerFile({
      projectId: project.id,
      originalName: 'notes.md',
      mimeType: 'text/markdown',
      filePath: storedPath,
      sha256: 'hash',
      sizeBytes: 7,
      metadata: { kind: 'rag-text' },
    });
    await repos.files.updateFileStatus(file.id, 'error');
    await repos.jobs.createJob({
      type: 'file.ingestion',
      userStatus: 'Файл ожидает индексации',
      scopeType: 'file',
      projectId: project.id,
      fileId: file.id,
    });
    const service = createFilesService(repos, paths, {
      enqueueIngestion: vi.fn(async () => undefined),
      pickFiles: async () => [],
    });

    try {
      await expect(service.retryIngestion({ fileId: file.id })).rejects.toThrow(
        new RangeError('Файл уже ожидает индексации.'),
      );
    } finally {
      await closeSqliteConnection(connection);
      await rm(root, { recursive: true, force: true });
    }
  });

  it('allows only one concurrent retry job for the same errored text file', async () => {
    const root = join(tmpdir(), `infinity-files-retry-race-${crypto.randomUUID()}`);
    const userDataPath = join(root, 'user-data');
    const storedPath = join(root, 'stored', 'notes.md');
    await mkdir(join(root, 'stored'), { recursive: true });
    await writeFile(storedPath, '# Notes', 'utf8');
    const paths = await ensureDatabasePaths(userDataPath);
    const connection = openSqliteConnection(paths.dbPath);
    runSqlMigrations(connection.native, sqlMigrations);
    const repos = createRepositories(connection.db);
    const project = await repos.projects.createProject({ title: 'Files', type: 'chat', tags: [] });
    const file = await repos.files.registerFile({
      projectId: project.id,
      originalName: 'notes.md',
      mimeType: 'text/markdown',
      filePath: storedPath,
      sha256: 'hash',
      sizeBytes: 7,
      metadata: { kind: 'rag-text' },
    });
    await repos.files.updateFileStatus(file.id, 'error');
    const service = createFilesService(repos, paths, {
      enqueueIngestion: vi.fn(async () => undefined),
      pickFiles: async () => [],
    });

    try {
      const results = await Promise.allSettled([
        service.retryIngestion({ fileId: file.id }),
        service.retryIngestion({ fileId: file.id }),
      ]);
      const activeFileJobs = (await repos.jobs.listActiveJobs()).filter(
        (job) => job.file_id === file.id && job.type === 'file.ingestion',
      );

      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
      expect(activeFileJobs).toHaveLength(1);
    } finally {
      await closeSqliteConnection(connection);
      await rm(root, { recursive: true, force: true });
    }
  });
});
