import type { ReplaceFileChunkInput } from '@main/db/repositories';
import type { FileChunkRow, FileRow } from '@main/db/schema';
import type { FileVaultClient } from '@main/files/file-vault-client';
import { parseTextContent, parseTextFile } from '@main/files/file-parser';
import { chunkText } from '@main/files/text-chunker';
import type { PostgresJobQueue } from '@main/jobs/postgres-job-queue';
import type { SemanticIndex, SemanticPoint } from '@main/rag/semantic-index';

export type EmbeddingRuntime = {
  readonly name: string;
  readonly version: string;
  readonly dimensions: number;
  readonly embed: (texts: readonly string[]) => Promise<readonly (readonly number[])[]>;
};

export type FileIngestionRepositories = {
  readonly files: {
    readonly getFile: (id: string) => Promise<FileRow | null>;
    readonly updateFileStatus: (id: string, status: FileRow['status']) => Promise<FileRow>;
    readonly replaceFileChunks: (input: {
      readonly fileId: string;
      readonly chunks: readonly ReplaceFileChunkInput[];
    }) => Promise<readonly FileChunkRow[] | readonly ReplaceFileChunkInput[]>;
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
  readonly jobQueue?: Pick<PostgresJobQueue, 'complete' | 'fail'>;
  readonly jobId?: string;
};

export type FileIngestionPipelineResult = {
  readonly fileId: string;
  readonly chunkCount: number;
  readonly vectorIds: readonly string[];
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

function resolveFileContext(input: RunFileIngestionPipelineInput, file: FileRow | null): FileContext {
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

async function readText(input: RunFileIngestionPipelineInput, context: FileContext): Promise<string> {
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

function assertEmbeddings(
  chunksLength: number,
  embeddings: readonly (readonly number[])[],
  dimensions: number,
): void {
  if (embeddings.length !== chunksLength) {
    throw new Error('Embedding count does not match chunk count.');
  }

  for (const embedding of embeddings) {
    if (embedding.length !== dimensions) {
      throw new Error('Embedding dimensions do not match runtime dimensions.');
    }
  }
}

function createPoint(
  context: FileContext,
  chunk: ReturnType<typeof chunkText>[number],
  vector: readonly number[],
): SemanticPoint {
  return {
    id: `${context.fileId}:chunk:${chunk.chunkIndex}`,
    vector,
    payload: {
      fileId: context.fileId,
      projectId: context.projectId,
      sessionId: context.sessionId,
      chunkIndex: chunk.chunkIndex,
      sourceType: 'file',
      originalName: context.originalName,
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

async function markFileError(input: RunFileIngestionPipelineInput): Promise<void> {
  await input.repositories.files.updateFileStatus(input.fileId, 'error').catch(() => undefined);
}

async function failJob(input: RunFileIngestionPipelineInput, error: unknown): Promise<void> {
  if (input.jobQueue !== undefined && input.jobId !== undefined) {
    await input.jobQueue.fail(input.jobId, error).catch(() => undefined);
  }
}

export async function runFileIngestionPipeline(
  input: RunFileIngestionPipelineInput,
): Promise<FileIngestionPipelineResult> {
  const file = await input.repositories.files.getFile(input.fileId);
  const context = resolveFileContext(input, file);
  let upsertedVectorIds: readonly string[] = [];
  let replacedPostgresChunks = false;

  try {
    await input.repositories.files.updateFileStatus(input.fileId, 'parsing');
    const text = await readText(input, context);

    await input.repositories.files.updateFileStatus(input.fileId, 'chunking');
    const chunks = chunkText(text);

    if (chunks.length === 0) {
      throw new Error('Text file did not produce any chunks.');
    }

    await input.repositories.files.updateFileStatus(input.fileId, 'embedding');
    const embeddings = await input.embeddingRuntime.embed(chunks.map((chunk) => chunk.content));
    assertEmbeddings(chunks.length, embeddings, input.embeddingRuntime.dimensions);

    const points = chunks.map((chunk, index) =>
      createPoint(context, chunk, embeddings[index] ?? []),
    );
    upsertedVectorIds = points.map((point) => point.id);

    await input.semanticIndex.upsert(input.collectionName, points);
    await input.repositories.files.replaceFileChunks({
      fileId: input.fileId,
      chunks: chunks.map((chunk, index) =>
        createChunkRow(context, chunk, points[index]?.id ?? '', input.embeddingRuntime),
      ),
    });
    replacedPostgresChunks = true;

    const result = {
      fileId: input.fileId,
      chunkCount: chunks.length,
      vectorIds: upsertedVectorIds,
    };

    await input.repositories.files.updateFileStatus(input.fileId, 'indexed');

    if (input.jobQueue !== undefined && input.jobId !== undefined) {
      await input.jobQueue.complete(input.jobId, result);
    }

    return result;
  } catch (error) {
    if (upsertedVectorIds.length > 0 && !replacedPostgresChunks) {
      await input.semanticIndex.deleteByIds(input.collectionName, upsertedVectorIds);
    }

    await markFileError(input);
    await failJob(input, error);
    throw error;
  }
}
