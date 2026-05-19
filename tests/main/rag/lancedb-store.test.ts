// @vitest-environment node

import { mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createLocalEmbeddingRuntime } from '@main/rag/local-embedding-runtime';
import { createLanceDbFileChunkStore } from '@main/rag/lancedb-store';

describe('LanceDB file chunk store', () => {
  it('adds file chunk vectors and searches them', async () => {
    const root = join(tmpdir(), `infinity-lancedb-${crypto.randomUUID()}`);
    await mkdir(root, { recursive: true });
    const runtime = createLocalEmbeddingRuntime();
    const store = await createLanceDbFileChunkStore({ vectorDir: root, dimension: runtime.dimension });

    try {
      const local = await runtime.embedText('локальная память и файлы');
      const remote = await runtime.embedText('другая тема');

      await store.addFileChunks([
        {
          id: 'chunk-1',
          fileId: 'file-1',
          projectId: 'project-1',
          sessionId: 'session-1',
          chunkIndex: 0,
          content: 'локальная память и файлы',
          sourceName: 'notes.md',
          sha256: 'hash-1',
          charStart: 0,
          charEnd: 24,
          vector: local.vector,
          embeddingRuntime: local.runtime,
          embeddingVersion: local.version,
        },
        {
          id: 'chunk-2',
          fileId: 'file-2',
          projectId: 'project-1',
          sessionId: null,
          chunkIndex: 0,
          content: 'другая тема',
          sourceName: 'other.md',
          sha256: 'hash-2',
          charStart: 0,
          charEnd: 11,
          vector: remote.vector,
          embeddingRuntime: remote.runtime,
          embeddingVersion: remote.version,
        },
      ]);

      const results = await store.searchFileChunks({
        projectId: 'project-1',
        vector: local.vector,
        limit: 1,
      });

      expect(results[0]).toMatchObject({
        id: 'chunk-1',
        fileId: 'file-1',
        projectId: 'project-1',
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
