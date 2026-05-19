// @vitest-environment node

import { mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createPostgresKysely } from '@main/db/postgres';
import { postgresMigrations } from '@main/db/postgres-migrations';
import { runPostgresMigrations } from '@main/db/postgres-migration-runner';
import { createRepositories } from '@main/db/repositories';
import { createPostgresJobQueue } from '@main/jobs/postgres-job-queue';
import { createFilesService } from '@main/services/files-service';
import { createPostgresTestDb } from '../db/postgres-test-db';
import type { FileVaultClient } from '@main/files/file-vault-client';
import type { PostgresJobQueue } from '@main/jobs/postgres-job-queue';

class FakeFileVaultClient implements FileVaultClient {
  readonly puts: Array<{ fileId: string; bytes: Buffer }> = [];
  readonly deletes: string[] = [];

  async put(fileId: string, body: BodyInit) {
    const bytes = Buffer.from(await new Response(body).arrayBuffer());
    this.puts.push({ fileId, bytes });

    return {
      fileId,
      sha256: 'a'.repeat(64),
      sizeBytes: bytes.byteLength,
    };
  }

  async get() {
    throw new Error('Not needed in this service test.');
  }

  async head() {
    throw new Error('Not needed in this service test.');
  }

  async delete(fileId: string) {
    this.deletes.push(fileId);
  }
}

async function createFilesFixture() {
  const postgres = await createPostgresTestDb();
  const db = createPostgresKysely(postgres.pool);
  const tempDir = join(tmpdir(), `infinity-chat-files-service-${crypto.randomUUID()}`);
  await mkdir(tempDir, { recursive: true });
  await runPostgresMigrations(postgres.pool, postgresMigrations);

  const repositories = createRepositories(db);
  const jobQueue = createPostgresJobQueue(db, { workerId: 'files-service-test' });
  const fileVault = new FakeFileVaultClient();
  const service = createFilesService(repositories, { fileVault, jobQueue });
  const project = await repositories.projects.createProject({
    title: 'Files Project',
    type: 'chat',
    tags: [],
  });
  const session = await repositories.sessions.createSession({
    projectId: project.id,
    title: 'Files Session',
  });

  return {
    db,
    fileVault,
    jobQueue,
    postgres,
    project,
    repositories,
    service,
    session,
    tempDir,
    cleanup: async () => {
      await db.destroy();
      await postgres.cleanup();
      await rm(tempDir, { force: true, recursive: true });
    },
  };
}

describe('FilesService', () => {
  it('stores text file bytes in file-vault, hides storage keys and enqueues ingestion', async () => {
    const fixture = await createFilesFixture();

    try {
      const localPath = join(fixture.tempDir, 'notes.md');
      await writeFile(localPath, '# Notes\n\nHello file vault.', 'utf8');

      const dto = await fixture.service.registerLocalFile({
        projectId: fixture.project.id,
        sessionId: fixture.session.id,
        localPath,
        mimeType: 'text/markdown',
      });
      const row = await fixture.repositories.files.getFile(dto.id);
      const jobs = await fixture.jobQueue.listActive();

      expect(fixture.fileVault.puts).toHaveLength(1);
      expect(fixture.fileVault.puts[0]?.bytes.toString('utf8')).toBe(
        '# Notes\n\nHello file vault.',
      );
      expect(row?.file_path).toBe(fixture.fileVault.puts[0]?.fileId);
      expect(row?.file_path).not.toBe(localPath);
      expect(row?.storage_key).toBe(fixture.fileVault.puts[0]?.fileId);
      expect(row?.kind).toBe('rag-text');
      expect(dto).not.toHaveProperty('filePath');
      expect(dto).not.toHaveProperty('storageKey');
      expect(dto).toEqual(
        expect.objectContaining({
          id: row?.id,
          kind: 'rag-text',
          originalName: 'notes.md',
          mimeType: 'text/markdown',
          sha256: 'a'.repeat(64),
          sizeBytes: Buffer.byteLength('# Notes\n\nHello file vault.'),
          status: 'registered',
        }),
      );
      expect(jobs).toEqual([
        expect.objectContaining({
          type: 'file.ingest',
          scope_type: 'file',
          project_id: fixture.project.id,
          session_id: fixture.session.id,
          file_id: dto.id,
          details_json: expect.objectContaining({
            fileId: dto.id,
            originalName: 'notes.md',
          }),
        }),
      ]);
      expect(jobs[0]?.details_json).not.toHaveProperty('storageKey');
    } finally {
      await fixture.cleanup();
    }
  });

  it('cleans up vault bytes and marks metadata errored when ingestion enqueue fails', async () => {
    const fixture = await createFilesFixture();
    const failingJobQueue = {
      enqueue: vi.fn().mockRejectedValue(new Error('queue unavailable')),
      listActive: vi.fn().mockResolvedValue([]),
    } as unknown as PostgresJobQueue;
    const service = createFilesService(fixture.repositories, {
      fileVault: fixture.fileVault,
      jobQueue: failingJobQueue,
    });

    try {
      const localPath = join(fixture.tempDir, 'broken.md');
      await writeFile(localPath, 'queue failure should clean up', 'utf8');

      await expect(
        service.registerLocalFile({
          projectId: fixture.project.id,
          localPath,
          mimeType: 'text/markdown',
        }),
      ).rejects.toThrow('queue unavailable');

      const stored = fixture.fileVault.puts[0];
      const rows = await fixture.repositories.files.listProjectFiles(fixture.project.id);

      expect(stored).toBeDefined();
      expect(fixture.fileVault.deletes).toEqual([stored?.fileId]);
      expect(await fixture.jobQueue.listActive()).toEqual([]);
      expect(rows).toEqual([
        expect.objectContaining({
          file_path: stored?.fileId,
          status: 'error',
        }),
      ]);
    } finally {
      await fixture.cleanup();
    }
  });

  it('registers image files without enqueuing ingestion', async () => {
    const fixture = await createFilesFixture();

    try {
      const localPath = join(fixture.tempDir, 'image.png');
      const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      await writeFile(localPath, pngBytes);

      const dto = await fixture.service.registerLocalFile({
        projectId: fixture.project.id,
        localPath,
        mimeType: 'image/png',
      });

      expect(fixture.fileVault.puts).toHaveLength(1);
      expect(fixture.fileVault.puts[0]?.bytes).toEqual(pngBytes);
      expect(dto.kind).toBe('image-attachment');
      expect(dto).not.toHaveProperty('filePath');
      expect(await fixture.jobQueue.listActive()).toEqual([]);
    } finally {
      await fixture.cleanup();
    }
  });

  it('registers multiple selected files and returns safe partial results', async () => {
    const fixture = await createFilesFixture();

    try {
      const notesPath = join(fixture.tempDir, 'notes.md');
      const unsupportedPath = join(fixture.tempDir, 'archive.zip');
      await writeFile(notesPath, '# Notes', 'utf8');
      await writeFile(unsupportedPath, Buffer.from('zip-ish'));

      const result = await fixture.service.registerLocalFiles({
        projectId: fixture.project.id,
        sessionId: fixture.session.id,
        localPaths: [notesPath, unsupportedPath],
      });

      expect(result.cancelled).toBe(false);
      expect(result.files).toEqual([
        expect.objectContaining({
          originalName: 'notes.md',
          kind: 'rag-text',
        }),
      ]);
      expect(result.rejected).toEqual([
        {
          originalName: 'archive.zip',
          message: 'Этот тип файла пока не поддерживается.',
        },
      ]);
    } finally {
      await fixture.cleanup();
    }
  });

  it('registers image attachments with vision availability metadata', async () => {
    const fixture = await createFilesFixture();

    try {
      const imagePath = join(fixture.tempDir, 'image.png');
      await writeFile(imagePath, Buffer.from([0x89, 0x50, 0x4e, 0x47]));

      const dto = await fixture.service.registerLocalFile({
        projectId: fixture.project.id,
        sessionId: fixture.session.id,
        localPath: imagePath,
        mimeType: 'image/png',
      });

      expect(dto.kind).toBe('image-attachment');
      expect(dto.metadata).toEqual({
        vision: { available: false, reason: 'chat-model-missing' },
      });
      expect(await fixture.jobQueue.listActive()).toEqual([]);
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects unsupported files before storing bytes', async () => {
    const fixture = await createFilesFixture();

    try {
      const localPath = join(fixture.tempDir, 'archive.zip');
      await writeFile(localPath, Buffer.from('zip-ish'));

      await expect(
        fixture.service.registerLocalFile({
          projectId: fixture.project.id,
          localPath,
          mimeType: 'application/zip',
        }),
      ).rejects.toThrow('Unsupported file type.');
      expect(fixture.fileVault.puts).toEqual([]);
      expect(await fixture.jobQueue.listActive()).toEqual([]);
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects spoofed text MIME when the file extension is unsupported', async () => {
    const fixture = await createFilesFixture();

    try {
      const localPath = join(fixture.tempDir, 'archive.zip');
      await writeFile(localPath, Buffer.from('not really text'));

      await expect(
        fixture.service.registerLocalFile({
          projectId: fixture.project.id,
          localPath,
          mimeType: 'text/plain',
        }),
      ).rejects.toThrow('Unsupported file type.');
      expect(fixture.fileVault.puts).toEqual([]);
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects supported extensions with contradictory unsupported MIME', async () => {
    const fixture = await createFilesFixture();

    try {
      const localPath = join(fixture.tempDir, 'notes.md');
      await writeFile(localPath, '# Notes', 'utf8');

      await expect(
        fixture.service.registerLocalFile({
          projectId: fixture.project.id,
          localPath,
          mimeType: 'application/zip',
        }),
      ).rejects.toThrow('Unsupported file type.');
      expect(fixture.fileVault.puts).toEqual([]);
    } finally {
      await fixture.cleanup();
    }
  });
});
