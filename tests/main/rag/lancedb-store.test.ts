// @vitest-environment node

import { mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createLocalEmbeddingRuntime } from '@main/rag/local-embedding-runtime';
import { createLanceDbFileChunkStore, type FileChunkVectorRow } from '@main/rag/lancedb-store';

describe('LanceDB file chunk store', () => {
  it('adds file chunk vectors and searches them', async () => {
    const root = await createTempVectorRoot();
    const runtime = createLocalEmbeddingRuntime();
    const store = await createLanceDbFileChunkStore({
      vectorDir: root,
      dimension: runtime.dimension,
    });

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

  it('replaces existing rows for affected files when adding chunks again', async () => {
    const root = await createTempVectorRoot();
    const runtime = createLocalEmbeddingRuntime();
    const store = await createLanceDbFileChunkStore({
      vectorDir: root,
      dimension: runtime.dimension,
    });

    try {
      const vector = (await runtime.embedText('повторная индексация')).vector;
      const row = createVectorRow({
        id: 'chunk-retry',
        fileId: 'file-retry',
        content: 'повторная индексация',
        vector,
      });

      await store.addFileChunks([row]);
      await store.addFileChunks([{ ...row, content: 'повторная индексация обновлена' }]);

      const results = await store.searchFileChunks({
        projectId: row.projectId,
        vector,
        limit: 20,
      });

      expect(results.filter((result) => result.fileId === row.fileId)).toHaveLength(1);
      expect(results.find((result) => result.fileId === row.fileId)?.content).toBe(
        'повторная индексация обновлена',
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('replaces existing rows for one file without deleting rows for another file', async () => {
    const root = await createTempVectorRoot();
    const runtime = createLocalEmbeddingRuntime();
    const store = await createLanceDbFileChunkStore({
      vectorDir: root,
      dimension: runtime.dimension,
    });

    try {
      const first = (await runtime.embedText('основной файл')).vector;
      const second = (await runtime.embedText('соседний файл')).vector;
      const firstRow = createVectorRow({
        id: 'chunk-first',
        fileId: 'file-first',
        content: 'основной файл',
        vector: first,
      });
      const secondRow = createVectorRow({
        id: 'chunk-second',
        fileId: 'file-second',
        content: 'соседний файл',
        vector: second,
      });

      await store.addFileChunks([firstRow, secondRow]);
      await store.addFileChunks([{ ...firstRow, content: 'основной файл обновлен' }]);

      const results = await store.searchFileChunks({
        projectId: firstRow.projectId,
        vector: second,
        limit: 20,
      });

      expect(results.some((result) => result.fileId === 'file-second')).toBe(true);
      expect(results.filter((result) => result.fileId === 'file-first')).toHaveLength(1);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('deletes file chunk vectors by file id', async () => {
    const root = await createTempVectorRoot();
    const runtime = createLocalEmbeddingRuntime();
    const store = await createLanceDbFileChunkStore({
      vectorDir: root,
      dimension: runtime.dimension,
    });

    try {
      const vector = (await runtime.embedText('удаляемый файл')).vector;
      const row = createVectorRow({
        id: 'chunk-delete',
        fileId: 'file-delete',
        content: 'удаляемый файл',
        vector,
      });

      await store.addFileChunks([row]);
      await store.deleteFileChunks(row.fileId);

      const results = await store.searchFileChunks({
        projectId: row.projectId,
        vector,
        limit: 20,
      });

      expect(results.some((result) => result.fileId === row.fileId)).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('filters search results by session id including project-level rows', async () => {
    const root = await createTempVectorRoot();
    const runtime = createLocalEmbeddingRuntime();
    const store = await createLanceDbFileChunkStore({
      vectorDir: root,
      dimension: runtime.dimension,
    });

    try {
      const sessionVector = (await runtime.embedText('сессионный файл')).vector;
      const projectVector = (await runtime.embedText('проектный файл')).vector;
      const sessionRow = createVectorRow({
        id: 'chunk-session',
        fileId: 'file-session',
        sessionId: 'session-1',
        content: 'сессионный файл',
        vector: sessionVector,
      });
      const projectRow = createVectorRow({
        id: 'chunk-project',
        fileId: 'file-project',
        sessionId: null,
        content: 'проектный файл',
        vector: projectVector,
      });

      await store.addFileChunks([sessionRow, projectRow]);

      const sessionResults = await store.searchFileChunks({
        projectId: 'project-1',
        sessionId: 'session-1',
        vector: sessionVector,
        limit: 20,
      });
      const projectResults = await store.searchFileChunks({
        projectId: 'project-1',
        sessionId: null,
        vector: projectVector,
        limit: 20,
      });

      expect(sessionResults.map((result) => result.sessionId)).toEqual(['session-1']);
      expect(projectResults.map((result) => result.sessionId)).toEqual([null]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('rejects invalid vector dimensions before add and search', async () => {
    const root = await createTempVectorRoot();
    const runtime = createLocalEmbeddingRuntime();
    const store = await createLanceDbFileChunkStore({
      vectorDir: root,
      dimension: runtime.dimension,
    });
    const validVector = (await runtime.embedText('валидный вектор')).vector;
    const shortVector = validVector.slice(1);

    try {
      await expect(
        store.addFileChunks([
          createVectorRow({
            id: 'chunk-short',
            fileId: 'file-short',
            vector: shortVector,
          }),
        ]),
      ).rejects.toThrow(RangeError);
      await expect(
        store.searchFileChunks({
          projectId: 'project-1',
          vector: shortVector,
        }),
      ).rejects.toThrow(RangeError);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('rejects non-finite vectors before add and search', async () => {
    const root = await createTempVectorRoot();
    const runtime = createLocalEmbeddingRuntime();
    const store = await createLanceDbFileChunkStore({
      vectorDir: root,
      dimension: runtime.dimension,
    });
    const vectorWithNan = [...(await runtime.embedText('нечисловой вектор')).vector];
    const vectorWithInfinity = [...(await runtime.embedText('бесконечный вектор')).vector];
    vectorWithNan[0] = Number.NaN;
    vectorWithInfinity[0] = Number.POSITIVE_INFINITY;

    try {
      await expect(
        store.addFileChunks([
          createVectorRow({
            id: 'chunk-nan',
            fileId: 'file-nan',
            vector: vectorWithNan,
          }),
        ]),
      ).rejects.toThrow(RangeError);
      await expect(
        store.searchFileChunks({
          projectId: 'project-1',
          vector: vectorWithInfinity,
        }),
      ).rejects.toThrow(RangeError);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('rejects opening an existing table with a mismatched vector dimension', async () => {
    const root = await createTempVectorRoot();

    try {
      await createLanceDbFileChunkStore({ vectorDir: root, dimension: 64 });

      await expect(createLanceDbFileChunkStore({ vectorDir: root, dimension: 32 })).rejects.toThrow(
        RangeError,
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

async function createTempVectorRoot(): Promise<string> {
  const root = join(tmpdir(), `infinity-lancedb-${crypto.randomUUID()}`);
  await mkdir(root, { recursive: true });
  return root;
}

function createVectorRow(
  overrides: Partial<FileChunkVectorRow> & Pick<FileChunkVectorRow, 'id' | 'fileId' | 'vector'>,
): FileChunkVectorRow {
  return {
    id: overrides.id,
    fileId: overrides.fileId,
    projectId: overrides.projectId ?? 'project-1',
    sessionId: overrides.sessionId ?? null,
    chunkIndex: overrides.chunkIndex ?? 0,
    content: overrides.content ?? 'content',
    sourceName: overrides.sourceName ?? 'notes.md',
    sha256: overrides.sha256 ?? `${overrides.id}-hash`,
    charStart: overrides.charStart ?? 0,
    charEnd: overrides.charEnd ?? overrides.content?.length ?? 7,
    vector: overrides.vector,
    embeddingRuntime: overrides.embeddingRuntime ?? 'local-hash-v1',
    embeddingVersion: overrides.embeddingVersion ?? 1,
  };
}
