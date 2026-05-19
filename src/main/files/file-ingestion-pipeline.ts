import type { Repositories } from '@main/db/repositories';
import type { LanceDbFileChunkStore } from '@main/rag/lancedb-store';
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
  readonly vectorStore?: Pick<LanceDbFileChunkStore, 'addFileChunks' | 'deleteFileChunks'>;
  readonly getVectorStore?: () => Promise<
    Pick<LanceDbFileChunkStore, 'addFileChunks' | 'deleteFileChunks'>
  >;
  readonly runTask?: FileIngestionTaskRunner;
};

export async function runFileIngestionPipeline(
  input: RunFileIngestionPipelineInput,
): Promise<void> {
  const runTask = input.runTask ?? createFileIngestionWorkerTaskRunner();
  let vectorStoreForCleanup: Pick<
    LanceDbFileChunkStore,
    'addFileChunks' | 'deleteFileChunks'
  > | null = null;
  let vectorsWritten = false;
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
    const vectorStore =
      input.vectorStore ?? (input.getVectorStore !== undefined ? await input.getVectorStore() : null);
    vectorStoreForCleanup = vectorStore;

    if (vectorStore === null) {
      throw new Error('File ingestion vector store is not configured.');
    }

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
      vectorsWritten = true;
    } else {
      await vectorStore.deleteFileChunks(input.fileId);
    }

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
        vectorId:
          result.vectorRows.find((row) => row.chunkIndex === chunk.chunkIndex)?.id ?? null,
      })),
    });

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

    if (vectorsWritten && vectorStoreForCleanup !== null) {
      try {
        await vectorStoreForCleanup.deleteFileChunks(input.fileId);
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
