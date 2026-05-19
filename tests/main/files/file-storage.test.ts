// @vitest-environment node

import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, sep, win32 } from 'node:path';
import { describe, expect, it } from 'vitest';
import { copySelectedFileIntoProjectStorage } from '@main/files/file-storage';

describe('file storage', () => {
  it('copies a selected file into app data and computes sha256', async () => {
    const root = join(tmpdir(), `infinity-file-storage-${crypto.randomUUID()}`);
    const sourceDir = join(root, 'source');
    const dataDir = join(root, 'data');
    await mkdir(sourceDir, { recursive: true });
    const sourcePath = join(sourceDir, 'notes.md');
    await writeFile(sourcePath, '# Notes\n\nLocal RAG.', 'utf8');

    try {
      const stored = await copySelectedFileIntoProjectStorage({
        dataDir,
        fileId: 'file-1',
        projectId: 'project-1',
        sourcePath,
      });

      expect(stored.originalName).toBe('notes.md');
      expect(stored.relativePath).toBe('files\\project-1\\file-1\\notes.md');
      expect(stored.sizeBytes).toBeGreaterThan(0);
      expect(stored.sha256).toMatch(/^[a-f0-9]{64}$/);
      await expect(readFile(stored.filePath, 'utf8')).resolves.toContain('Local RAG');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('keeps hostile path segments inside the intended storage root', async () => {
    const root = join(tmpdir(), `infinity-file-storage-${crypto.randomUUID()}`);
    const sourceDir = join(root, 'source');
    const dataDir = join(root, 'data');
    const storageRoot = join(dataDir, 'files');
    await mkdir(sourceDir, { recursive: true });
    const sourcePath = join(sourceDir, '..evil..name.md');
    await writeFile(sourcePath, 'safe content', 'utf8');

    try {
      const stored = await copySelectedFileIntoProjectStorage({
        dataDir,
        fileId: '..\\file/../../escape',
        projectId: '../project/../../escape',
        sourcePath,
      });
      const relativeToStorageRoot = relative(storageRoot, stored.filePath);
      const relativeSegments = stored.relativePath.split(win32.sep);

      expect(relativeToStorageRoot).not.toBe('');
      expect(relativeToStorageRoot.startsWith(`..${sep}`)).toBe(false);
      expect(isAbsolute(relativeToStorageRoot)).toBe(false);
      expect(relativeSegments).not.toContain('..');
      expect(relativeSegments.every((segment) => !segment.includes('..'))).toBe(true);
      expect(stored.relativePath).toMatch(
        /^files\\[ a-zA-Z0-9._-]+\\[ a-zA-Z0-9._-]+\\[ a-zA-Z0-9._-]+$/u,
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
