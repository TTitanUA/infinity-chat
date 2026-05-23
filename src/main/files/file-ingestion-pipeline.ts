import { randomUUID } from 'node:crypto';
import type {
  CreateMemoryCandidateInput,
  CreateMemoryCandidatesFromExtractionResult,
  ReplaceFileChunkInput,
} from '@main/db/repositories';
import type { FileChunkRow, FileRow } from '@main/db/schema';
import type { FileVaultClient } from '@main/files/file-vault-client';
import { parseTextContent, parseTextFile } from '@main/files/file-parser';
import { chunkText } from '@main/files/text-chunker';
import type { PostgresJobQueue } from '@main/jobs/postgres-job-queue';
import type { EmbeddingRuntime } from '@main/rag/embedding-runtime';
import {
  assertEmbeddingBatchDimensions,
  embeddingRuntimePayload,
} from '@main/rag/embedding-runtime';
import type { SemanticIndex, SemanticPoint } from '@main/rag/semantic-index';

export type { EmbeddingRuntime } from '@main/rag/embedding-runtime';

export type FileIngestionRepositories = {
  readonly files: {
    readonly getFile: (id: string) => Promise<FileRow | null>;
    readonly updateFileStatus: (id: string, status: FileRow['status']) => Promise<FileRow>;
    readonly updateFileIngestionState?: (input: {
      readonly id: string;
      readonly status: FileRow['status'];
      readonly metadataPatch?: Readonly<Record<string, unknown>>;
    }) => Promise<FileRow>;
    readonly replaceFileChunks: (input: {
      readonly fileId: string;
      readonly chunks: readonly ReplaceFileChunkInput[];
    }) => Promise<readonly FileChunkRow[] | readonly ReplaceFileChunkInput[]>;
  };
  readonly projects?: {
    readonly withProjectIndexingLock: <T>(
      projectId: string,
      operation: () => Promise<T>,
    ) => Promise<T | null>;
  };
  readonly memory?: {
    readonly createMemoryCandidatesFromExtraction: (
      inputs: readonly CreateMemoryCandidateInput[],
    ) => Promise<CreateMemoryCandidatesFromExtractionResult>;
  };
};

export type RunFileIngestionPipelineInput = {
  readonly fileId: string;
  readonly projectId?: string;
  readonly sessionId?: string | null;
  readonly originalName?: string;
  readonly text?: string;
  readonly repositories: FileIngestionRepositories;
  readonly semanticIndex: SemanticIndex;
  readonly embeddingRuntime: EmbeddingRuntime;
  readonly collectionName: string;
  readonly fileVault?: Pick<FileVaultClient, 'get'>;
  readonly jobQueue?: Pick<PostgresJobQueue, 'complete' | 'fail' | 'updateProgress'>;
  readonly jobId?: string;
};

export type FileIngestionPipelineResult = {
  readonly fileId: string;
  readonly chunkCount: number;
  readonly vectorIds: readonly string[];
  readonly memoryCandidateCount?: number;
  readonly memoryCandidateCreatedCount?: number;
  readonly memoryCandidateReusedCount?: number;
};

type FileContext = {
  readonly fileId: string;
  readonly projectId: string;
  readonly sessionId: string | null;
  readonly originalName: string;
  readonly storageKey: string | null;
};

function createMissingFieldError(field: string): Error {
  return new Error(`Cannot ingest file without ${field}.`);
}

function resolveFileContext(
  input: RunFileIngestionPipelineInput,
  file: FileRow | null,
): FileContext {
  const projectId = input.projectId ?? file?.project_id;
  const sessionId = input.sessionId ?? file?.session_id ?? null;
  const originalName = input.originalName ?? file?.original_name;

  if (projectId === undefined) {
    throw createMissingFieldError('projectId');
  }

  if (originalName === undefined) {
    throw createMissingFieldError('originalName');
  }

  return {
    fileId: input.fileId,
    projectId,
    sessionId,
    originalName,
    storageKey: file?.storage_key ?? file?.file_path ?? null,
  };
}

async function readText(
  input: RunFileIngestionPipelineInput,
  context: FileContext,
): Promise<string> {
  if (input.text !== undefined) {
    return parseTextContent(input.text);
  }

  if (input.fileVault === undefined) {
    throw new Error('File-vault client is required to ingest stored files.');
  }

  if (context.storageKey === null) {
    throw new Error('Stored file is missing a storage key.');
  }

  const blob = await input.fileVault.get(context.storageKey);
  const bytes = new Uint8Array(await blob.arrayBuffer());

  return parseTextFile(bytes);
}

function createPoint(
  context: FileContext,
  chunk: ReturnType<typeof chunkText>[number],
  vector: readonly number[],
  vectorId: string,
  embeddingRuntime: EmbeddingRuntime,
): SemanticPoint {
  return {
    id: vectorId,
    vector,
    payload: {
      fileId: context.fileId,
      projectId: context.projectId,
      sessionId: context.sessionId,
      chunkIndex: chunk.chunkIndex,
      sourceType: 'file',
      originalName: context.originalName,
      ...embeddingRuntimePayload(embeddingRuntime),
    },
  };
}

function createChunkRow(
  context: FileContext,
  chunk: ReturnType<typeof chunkText>[number],
  vectorId: string,
  embeddingRuntime: EmbeddingRuntime,
): ReplaceFileChunkInput {
  return {
    id: vectorId,
    fileId: context.fileId,
    projectId: context.projectId,
    sessionId: context.sessionId,
    chunkIndex: chunk.chunkIndex,
    content: chunk.content,
    tokenEstimate: chunk.tokenEstimate,
    charStart: chunk.charStart,
    charEnd: chunk.charEnd,
    embeddingStatus: 'embedded',
    vectorId,
    metadata: {
      embeddingRuntime: {
        name: embeddingRuntime.name,
        version: embeddingRuntime.version,
        dimensions: embeddingRuntime.dimensions,
      },
    },
  };
}

function createFileMemoryCandidates(
  context: FileContext,
  chunks: ReturnType<typeof chunkText>,
): CreateMemoryCandidateInput[] {
  return chunks.map((chunk) => ({
    scopeType: 'file',
    projectId: context.projectId,
    sessionId: context.sessionId,
    type: 'fact',
    content: chunk.content,
    confidence: 0.64,
    sourceType: 'file',
    sourceFileId: context.fileId,
    metadata: {
      extractor: 'file-ingestion-chunk-v0',
      chunkIndex: chunk.chunkIndex,
      charStart: chunk.charStart,
      charEnd: chunk.charEnd,
      tokenEstimate: chunk.tokenEstimate,
    },
  }));
}

async function updateJobProgress(
  input: RunFileIngestionPipelineInput,
  progress: number,
  userStatus: string,
  phase: string,
  detailsPatch: Readonly<Record<string, unknown>> = {},
): Promise<void> {
  if (input.jobQueue === undefined || input.jobId === undefined) {
    return;
  }

  await input.jobQueue.updateProgress(input.jobId, {
    progress,
    userStatus,
    detailsPatch: { phase, ...detailsPatch },
  });
}

async function updateFileStatus(
  input: RunFileIngestionPipelineInput,
  status: FileRow['status'],
  metadataPatch?: Readonly<Record<string, unknown>>,
): Promise<void> {
  if (
    metadataPatch !== undefined &&
    input.repositories.files.updateFileIngestionState !== undefined
  ) {
    await input.repositories.files.updateFileIngestionState({
      id: input.fileId,
      status,
      metadataPatch,
    });

    return;
  }

  await input.repositories.files.updateFileStatus(input.fileId, status);
}

async function markFileError(input: RunFileIngestionPipelineInput, error: unknown): Promise<void> {
  try {
    await updateFileStatus(input, 'error', {
      ingestion: {
        errorMessage: serializeError(error).message,
        failedAt: new Date().toISOString(),
      },
    });
  } catch {
    return undefined;
  }
}

async function failJob(input: RunFileIngestionPipelineInput, error: unknown): Promise<void> {
  if (input.jobQueue !== undefined && input.jobId !== undefined) {
    try {
      await input.jobQueue.fail(input.jobId, error);
    } catch {
      return undefined;
    }
  }
}

function serializeError(error: unknown): { readonly name: string; readonly message: string } {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
    };
  }

  return {
    name: 'Error',
    message: String(error),
  };
}

function createFailureContext(error: unknown, cleanupError?: unknown): unknown {
  if (cleanupError === undefined) {
    return error;
  }

  return {
    ...serializeError(error),
    cleanupError: serializeError(cleanupError),
  };
}

export async function runFileIngestionPipeline(
  input: RunFileIngestionPipelineInput,
): Promise<FileIngestionPipelineResult> {
  const file = await input.repositories.files.getFile(input.fileId);
  const context = resolveFileContext(input, file);
  let rollbackVectorIds: readonly string[] = [];
  let replacedPostgresChunks = false;

  try {
    await updateJobProgress(input, 0.2, 'Читаем файл', 'parsing');
    await updateFileStatus(input, 'parsing');
    const text = await readText(input, context);

    await updateFileStatus(input, 'chunking');
    const chunks = chunkText(text);
    await updateJobProgress(input, 0.45, 'Разбиваем файл на фрагменты', 'chunking', {
      chunkCount: chunks.length,
    });

    if (chunks.length === 0) {
      throw new Error('Text file did not produce any chunks.');
    }

    await updateFileStatus(input, 'embedding');
    await updateJobProgress(input, 0.7, 'Строим локальные embeddings', 'embedding', {
      chunkCount: chunks.length,
    });
    const embeddings = await input.embeddingRuntime.embed(chunks.map((chunk) => chunk.content));
    assertEmbeddingBatchDimensions(embeddings, chunks.length, input.embeddingRuntime.dimensions);

    const chunkPlans = chunks.map((chunk, index) => {
      const vector = embeddings[index];

      if (vector === undefined) {
        throw new Error('Embedding count does not match chunk count.');
      }

      return {
        chunk,
        vector,
        vectorId: randomUUID(),
      };
    });
    const vectorIds = chunkPlans.map((plan) => plan.vectorId);
    const points = chunkPlans.map((plan) =>
      createPoint(context, plan.chunk, plan.vector, plan.vectorId, input.embeddingRuntime),
    );
    let memoryCandidateResult: CreateMemoryCandidatesFromExtractionResult | undefined;
    await updateJobProgress(input, 0.9, 'Записываем индекс', 'indexing', {
      vectorCount: vectorIds.length,
    });

    const writeIndexedFile = async (): Promise<void> => {
      await input.semanticIndex.upsert(input.collectionName, points);
      rollbackVectorIds = vectorIds;
      await input.repositories.files.replaceFileChunks({
        fileId: input.fileId,
        chunks: chunkPlans.map((plan) =>
          createChunkRow(context, plan.chunk, plan.vectorId, input.embeddingRuntime),
        ),
      });
      replacedPostgresChunks = true;

      memoryCandidateResult =
        input.repositories.memory === undefined
          ? undefined
          : await input.repositories.memory.createMemoryCandidatesFromExtraction(
              createFileMemoryCandidates(
                context,
                chunkPlans.map((plan) => plan.chunk),
              ),
            );
    };

    if (input.repositories.projects === undefined) {
      await writeIndexedFile();
    } else {
      const lockResult = await input.repositories.projects.withProjectIndexingLock(
        context.projectId,
        writeIndexedFile,
      );

      if (lockResult === null) {
        throw new Error('Project no longer exists for file ingestion.');
      }
    }

    const result: FileIngestionPipelineResult = {
      fileId: input.fileId,
      chunkCount: chunks.length,
      vectorIds,
      ...(memoryCandidateResult === undefined
        ? {}
        : {
            memoryCandidateCount: memoryCandidateResult.matchedCount,
            memoryCandidateCreatedCount: memoryCandidateResult.createdCount,
            memoryCandidateReusedCount: memoryCandidateResult.reusedCount,
          }),
    };

    await input.repositories.files.updateFileStatus(input.fileId, 'indexed');

    if (input.jobQueue !== undefined && input.jobId !== undefined) {
      await input.jobQueue.complete(input.jobId, result);
    }

    return result;
  } catch (error) {
    let cleanupError: unknown;

    if (rollbackVectorIds.length > 0 && !replacedPostgresChunks) {
      try {
        await input.semanticIndex.deleteByIds(input.collectionName, rollbackVectorIds);
      } catch (caughtCleanupError) {
        cleanupError = caughtCleanupError;
      }
    }

    const failureContext = createFailureContext(error, cleanupError);

    await markFileError(input, error);
    await failJob(input, failureContext);
    throw error;
  }
}
