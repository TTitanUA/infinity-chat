import type { FilesRepository } from '@main/db/repositories';
import type { EmbeddingRuntime } from '@main/files/file-ingestion-pipeline';
import type { ProviderChatMessage } from '@main/providers/types';
import type { SemanticIndex } from '@main/rag/semantic-index';

const DEFAULT_SEARCH_LIMIT = 8;
const MAX_CONTEXT_CHUNKS = 5;
const MAX_CONTEXT_CONTENT_CHARS = 6000;

export type RetrievedFileContextChunk = {
  readonly fileId: string;
  readonly originalName: string;
  readonly chunkIndex: number;
  readonly content: string;
  readonly score: number;
};

export type RetrievedFileContext = {
  readonly chunks: readonly RetrievedFileContextChunk[];
  readonly message: ProviderChatMessage | null;
};

export type RetrieveFileContextInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly query: string;
  readonly referencedFileIds?: readonly string[];
  readonly limit?: number;
};

export type FileContextRetriever = {
  retrieve(input: RetrieveFileContextInput): Promise<RetrievedFileContext>;
};

export type FileContextRetrieverDependencies = {
  readonly collectionName: string;
  readonly embeddingRuntime: EmbeddingRuntime;
  readonly filesRepository: Pick<FilesRepository, 'listChunksByVectorIds'>;
  readonly semanticIndex: SemanticIndex;
};

export function createFileContextRetriever(
  dependencies: FileContextRetrieverDependencies,
): FileContextRetriever {
  return {
    async retrieve(input) {
      const [vector] = await dependencies.embeddingRuntime.embed([input.query]);

      if (vector === undefined) {
        return { chunks: [], message: null };
      }

      const hits = await searchFileContextHits(dependencies, input, vector);

      if (hits.length === 0) {
        return { chunks: [], message: null };
      }

      const rows = await dependencies.filesRepository.listChunksByVectorIds(
        hits.map((hit) => hit.id),
      );
      const referencedFileIds = normalizeReferencedFileIds(input.referencedFileIds);
      const referencedFileIdSet = new Set(referencedFileIds);
      const scoreByVectorId = new Map(hits.map((hit) => [hit.id, hit.score]));
      const chunks = rows
        .filter((row) => row.project_id === input.projectId)
        .filter(
          (row) => referencedFileIdSet.size === 0 || referencedFileIdSet.has(row.file_id),
        )
        .filter((row) => row.session_id === null || row.session_id === input.sessionId)
        .slice(0, MAX_CONTEXT_CHUNKS)
        .map((row) => ({
          fileId: row.file_id,
          originalName: row.original_name,
          chunkIndex: row.chunk_index,
          content: trimChunkContent(row.content),
          score: scoreByVectorId.get(row.vector_id ?? '') ?? 0,
        }));

      return {
        chunks,
        message: buildFilesContextMessage(chunks),
      };
    },
  };
}

async function searchFileContextHits(
  dependencies: FileContextRetrieverDependencies,
  input: RetrieveFileContextInput,
  vector: readonly number[],
): Promise<readonly { readonly id: string; readonly score: number }[]> {
  const limit = input.limit ?? DEFAULT_SEARCH_LIMIT;
  const referencedFileIds = normalizeReferencedFileIds(input.referencedFileIds);

  if (referencedFileIds.length === 0) {
    return dependencies.semanticIndex.search(dependencies.collectionName, {
      vector,
      limit,
      filter: { projectId: input.projectId, sourceType: 'file' },
    });
  }

  return mergeFileContextHits(
    await Promise.all(
      referencedFileIds.map((fileId) =>
        dependencies.semanticIndex.search(dependencies.collectionName, {
          vector,
          limit,
          filter: { projectId: input.projectId, sourceType: 'file', fileId },
        }),
      ),
    ),
  ).slice(0, limit);
}

function mergeFileContextHits(
  hitGroups: readonly (readonly { readonly id: string; readonly score: number }[])[],
): { readonly id: string; readonly score: number }[] {
  const byId = new Map<string, { readonly id: string; readonly score: number }>();

  for (const hit of hitGroups.flat()) {
    const existing = byId.get(hit.id);

    if (existing === undefined || hit.score > existing.score) {
      byId.set(hit.id, hit);
    }
  }

  return [...byId.values()].sort((left, right) => right.score - left.score);
}

function normalizeReferencedFileIds(fileIds: readonly string[] | undefined): string[] {
  const normalized: string[] = [];
  const seen = new Set<string>();

  for (const fileId of fileIds ?? []) {
    if (fileId.length === 0 || seen.has(fileId)) {
      continue;
    }

    normalized.push(fileId);
    seen.add(fileId);
  }

  return normalized;
}

function trimChunkContent(content: string): string {
  const maxChunkChars = Math.floor(MAX_CONTEXT_CONTENT_CHARS / MAX_CONTEXT_CHUNKS);

  if (content.length <= maxChunkChars) {
    return content;
  }

  return content.slice(0, maxChunkChars).trimEnd();
}

function buildFilesContextMessage(
  chunks: readonly RetrievedFileContextChunk[],
): ProviderChatMessage | null {
  if (chunks.length === 0) {
    return null;
  }

  return {
    role: 'system',
    content: [
      'Контекст из индексированных файлов проекта.',
      'Используй эти выдержки только если они помогают ответить на вопрос. Если ответа в них нет, скажи, что в доступных файлах этого не найдено.',
      '',
      chunks
        .map(
          (chunk) =>
            `Файл: ${chunk.originalName}, фрагмент ${chunk.chunkIndex + 1}\n${chunk.content}`,
        )
        .join('\n\n---\n\n'),
    ].join('\n'),
  };
}
