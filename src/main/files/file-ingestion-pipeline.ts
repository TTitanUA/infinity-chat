import type { Repositories } from '@main/db/repositories';
import type { FileChunkVectorRow, LanceDbFileChunkStore } from '@main/rag/lancedb-store';
import {
  createFileIngestionWorkerTaskRunner,
  type FileIngestionTaskRunner,
} from './file-ingestion-worker-runner';
import type {
  FileIngestionTaskResult,
  RunFileIngestionTaskInput,
} from '../../workers/file-ingestion-task';

export type RunFileIngestionPipelineInput = RunFileIngestionTaskInput & {
  readonly jobId: string;
  readonly repositories: Repositories;
  readonly vectorStore?: Pick<
    LanceDbFileChunkStore,
    'addFileChunks' | 'deleteFileChunks' | 'listFileChunks'
  >;
  readonly getVectorStore?: () => Promise<
    Pick<LanceDbFileChunkStore, 'addFileChunks' | 'deleteFileChunks' | 'listFileChunks'>
  >;
  readonly runTask?: FileIngestionTaskRunner;
};

export async function runFileIngestionPipeline(
  input: RunFileIngestionPipelineInput,
): Promise<void> {
  const runTask = input.runTask ?? createFileIngestionWorkerTaskRunner();
  let vectorStoreForCleanup: Pick<
    LanceDbFileChunkStore,
    'addFileChunks' | 'deleteFileChunks' | 'listFileChunks'
  > | null = null;
  let previousVectorRows: readonly FileChunkVectorRow[] | null = null;
  let vectorsMutated = false;
  let vectorsCommittedToSqlite = false;
  const taskInput: RunFileIngestionTaskInput = {
    fileId: input.fileId,
    projectId: input.projectId,
    sessionId: input.sessionId ?? null,
    originalName: input.originalName,
    sha256: input.sha256,
    filePath: input.filePath,
  };

  try {
    await input.repositories.jobs.updateJob(input.jobId, {
      status: 'running',
      progress: 0.1,
      userStatus: 'Читаем файл',
    });
    await input.repositories.files.updateFileStatus(input.fileId, 'parsing');

    const result: FileIngestionTaskResult = await runTask(taskInput);
    validateTaskResult(taskInput, result);
    const vectorStore =
      input.vectorStore ?? (input.getVectorStore !== undefined ? await input.getVectorStore() : null);
    vectorStoreForCleanup = vectorStore;

    if (vectorStore === null) {
      throw new Error('File ingestion vector store is not configured.');
    }
    previousVectorRows = await vectorStore.listFileChunks(input.fileId);

    await input.repositories.files.updateFileStatus(input.fileId, 'chunking');
    await input.repositories.jobs.updateJob(input.jobId, {
      progress: 0.35,
      userStatus: 'Разбиваем файл на фрагменты',
    });
    await input.repositories.files.updateFileStatus(input.fileId, 'embedding');
    await input.repositories.jobs.updateJob(input.jobId, {
      progress: 0.65,
      userStatus: 'Создаём embeddings',
    });

    if (result.vectorRows.length > 0) {
      await vectorStore.addFileChunks(result.vectorRows);
      vectorsMutated = true;
    } else {
      await vectorStore.deleteFileChunks(input.fileId);
      vectorsMutated = true;
    }

    const vectorRowsByChunkIndex = new Map(
      result.vectorRows.map((row) => [row.chunkIndex, row] as const),
    );

    await input.repositories.files.replaceFileChunks({
      fileId: input.fileId,
      projectId: input.projectId,
      sessionId: input.sessionId ?? null,
      chunks: result.chunks.map((chunk) => ({
        chunkIndex: chunk.chunkIndex,
        content: chunk.content,
        tokenEstimate: chunk.tokenEstimate,
        charStart: chunk.charStart,
        charEnd: chunk.charEnd,
        vectorId: vectorRowsByChunkIndex.get(chunk.chunkIndex)?.id ?? null,
      })),
    });
    vectorsCommittedToSqlite = true;

    const firstVector = result.vectorRows[0];
    await input.repositories.files.updateFileIngestionState(input.fileId, {
      status: 'indexed',
      metadataPatch: {
        chunkCount: result.chunks.length,
        lineCount: result.lineCount,
        embeddingRuntime: firstVector?.embeddingRuntime ?? 'local-hash-v1',
        embeddingVersion: firstVector?.embeddingVersion ?? 1,
        indexedAt: new Date().toISOString(),
      },
    });
    await input.repositories.jobs.updateJob(input.jobId, {
      status: 'succeeded',
      progress: 1,
      userStatus: 'Файл проиндексирован',
      error: null,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Не удалось обработать файл.';

    if (vectorsMutated && !vectorsCommittedToSqlite && vectorStoreForCleanup !== null) {
      try {
        if (previousVectorRows !== null && previousVectorRows.length > 0) {
          await vectorStoreForCleanup.addFileChunks(previousVectorRows);
        } else {
          await vectorStoreForCleanup.deleteFileChunks(input.fileId);
        }
      } catch {
        // Preserve the original ingestion failure while still updating user-visible state below.
      }
    }

    await input.repositories.files.updateFileIngestionState(input.fileId, {
      status: 'error',
      metadataPatch: { ingestionError: message },
    });
    await input.repositories.jobs.updateJob(input.jobId, {
      status: 'failed',
      userStatus: 'Не удалось проиндексировать файл',
      error: { message },
    });

    throw error;
  }
}

function validateTaskResult(
  input: RunFileIngestionTaskInput,
  result: FileIngestionTaskResult,
): void {
  const sessionId = input.sessionId ?? null;

  if (
    result.fileId !== input.fileId ||
    result.projectId !== input.projectId ||
    result.sessionId !== sessionId
  ) {
    throw new Error('File ingestion worker returned mismatched file metadata.');
  }

  const chunkIndexes = new Set<number>();

  for (const chunk of result.chunks) {
    if (chunkIndexes.has(chunk.chunkIndex)) {
      throw new Error('File ingestion worker returned duplicate chunk indexes.');
    }

    chunkIndexes.add(chunk.chunkIndex);
  }

  const vectorChunkIndexes = new Set<number>();

  for (const row of result.vectorRows) {
    if (row.fileId !== input.fileId || row.projectId !== input.projectId || row.sessionId !== sessionId) {
      throw new Error('File ingestion worker returned mismatched file metadata.');
    }

    if (!chunkIndexes.has(row.chunkIndex)) {
      throw new Error('File ingestion worker returned a vector for an unknown chunk.');
    }

    if (vectorChunkIndexes.has(row.chunkIndex)) {
      throw new Error('File ingestion worker returned duplicate vectors for a chunk.');
    }

    vectorChunkIndexes.add(row.chunkIndex);
  }

  if (vectorChunkIndexes.size !== chunkIndexes.size) {
    throw new Error('File ingestion worker returned incomplete vector rows.');
  }
}
