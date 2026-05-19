import { randomUUID } from 'node:crypto';
import { parseTextFile } from '../main/files/file-parser';
import { chunkTextForRag, type RagTextChunk } from '../main/files/text-chunker';
import { createLocalEmbeddingRuntime } from '../main/rag/local-embedding-runtime';
import type { FileChunkVectorRow } from '../main/rag/lancedb-store';

export type RunFileIngestionTaskInput = {
  readonly fileId: string;
  readonly projectId: string;
  readonly sessionId?: string | null;
  readonly originalName: string;
  readonly sha256: string;
  readonly filePath: string;
};

export type FileIngestionTaskResult = {
  readonly fileId: string;
  readonly projectId: string;
  readonly sessionId: string | null;
  readonly lineCount: number;
  readonly chunks: readonly RagTextChunk[];
  readonly vectorRows: readonly FileChunkVectorRow[];
};

const chunkerOptions = {
  targetChars: 1_600,
  overlapChars: 200,
  minChunkChars: 400,
} as const;

export async function runFileIngestionTask(
  input: RunFileIngestionTaskInput,
): Promise<FileIngestionTaskResult> {
  const parsed = await parseTextFile(input.filePath);
  const chunks = chunkTextForRag(parsed.text, chunkerOptions);
  const embeddings = createLocalEmbeddingRuntime();
  const vectorRows = await Promise.all(
    chunks.map(async (chunk): Promise<FileChunkVectorRow> => {
      const embedding = await embeddings.embedText(chunk.content);

      return {
        id: randomUUID(),
        fileId: input.fileId,
        projectId: input.projectId,
        sessionId: input.sessionId ?? null,
        chunkIndex: chunk.chunkIndex,
        content: chunk.content,
        sourceName: input.originalName,
        sha256: input.sha256,
        charStart: chunk.charStart,
        charEnd: chunk.charEnd,
        vector: embedding.vector,
        embeddingRuntime: embedding.runtime,
        embeddingVersion: embedding.version,
      };
    }),
  );

  return {
    fileId: input.fileId,
    projectId: input.projectId,
    sessionId: input.sessionId ?? null,
    lineCount: parsed.lineCount,
    chunks,
    vectorRows,
  };
}
