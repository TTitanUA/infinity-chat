// @vitest-environment node

import { mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runFileIngestionTask } from '@workers/file-ingestion-task';

describe('file ingestion worker task', () => {
  it('parses, chunks and embeds a markdown file', async () => {
    const root = join(tmpdir(), `infinity-ingestion-task-${crypto.randomUUID()}`);
    await mkdir(root, { recursive: true });
    const filePath = join(root, 'notes.md');
    await writeFile(filePath, '# Notes\n\nЛокальная память помогает RAG.\n'.repeat(20), 'utf8');

    try {
      const result = await runFileIngestionTask({
        fileId: 'file-1',
        projectId: 'project-1',
        sessionId: 'session-1',
        originalName: 'notes.md',
        sha256: 'hash',
        filePath,
      });

      expect(result.fileId).toBe('file-1');
      expect(result.lineCount).toBeGreaterThan(1);
      expect(result.chunks.length).toBeGreaterThan(0);
      expect(result.vectorRows[0]).toMatchObject({
        fileId: 'file-1',
        projectId: 'project-1',
        sourceName: 'notes.md',
        embeddingRuntime: 'local-hash-v1',
        embeddingVersion: 1,
      });
      expect(result.vectorRows[0]?.vector).toHaveLength(64);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
