import { sql, type Kysely, type Updateable } from 'kysely';
import { createId, nowIso } from '../ids';
import { jsonb } from '../json';
import type { FileChunkRow, FileRow, FilesTable, InfinityDatabase } from '../schema';

export type RegisterFileInput = {
  readonly projectId: string;
  readonly sessionId?: string | null;
  readonly originalName: string;
  readonly mimeType: string;
  readonly filePath: string;
  readonly storageKey?: string | null;
  readonly kind?: FileRow['kind'];
  readonly sha256: string;
  readonly sizeBytes: number;
  readonly metadata?: unknown;
};

export type UpdateFileIngestionStateInput = {
  readonly id: string;
  readonly status: FileRow['status'];
  readonly metadataPatch?: Readonly<Record<string, unknown>>;
};

export type ReplaceFileChunkInput = {
  readonly id: string;
  readonly fileId: string;
  readonly projectId: string;
  readonly sessionId: string | null;
  readonly chunkIndex: number;
  readonly content: string;
  readonly tokenEstimate: number;
  readonly charStart: number;
  readonly charEnd: number;
  readonly embeddingStatus: FileChunkRow['embedding_status'];
  readonly vectorId: string | null;
  readonly metadata?: unknown;
};

export type RetrievedFileChunkRow = FileChunkRow & {
  readonly original_name: string;
  readonly file_kind: FileRow['kind'];
  readonly file_status: FileRow['status'];
};

export type FilesRepository = {
  registerFile(input: RegisterFileInput): Promise<FileRow>;
  getFile(id: string): Promise<FileRow | null>;
  updateFileStatus(id: string, status: FileRow['status']): Promise<FileRow>;
  updateFileIngestionState(input: UpdateFileIngestionStateInput): Promise<FileRow>;
  replaceFileChunks(input: {
    readonly fileId: string;
    readonly chunks: readonly ReplaceFileChunkInput[];
  }): Promise<FileChunkRow[]>;
  listChunksByVectorIds(vectorIds: readonly string[]): Promise<RetrievedFileChunkRow[]>;
  listProjectFiles(projectId: string): Promise<FileRow[]>;
  listProjectVectorIds(projectId: string): Promise<string[]>;
};

export function createFilesRepository(db: Kysely<InfinityDatabase>): FilesRepository {
  async function updateFileIngestionState(input: UpdateFileIngestionStateInput): Promise<FileRow> {
    const update: Updateable<FilesTable> = {
      status: input.status,
      updated_at: nowIso(),
    };

    let updateQuery = db
      .updateTable('files')
      .set(update)
      .where('id', '=', input.id);

    if (input.metadataPatch !== undefined) {
      updateQuery = updateQuery.set({
        metadata_json: sql`metadata_json || ${jsonb(input.metadataPatch)}`,
      });
    }

    return updateQuery.returningAll().executeTakeFirstOrThrow();
  }

  return {
    async registerFile(input) {
      const timestamp = nowIso();

      return db
        .insertInto('files')
        .values({
          id: createId(),
          project_id: input.projectId,
          session_id: input.sessionId ?? null,
          original_name: input.originalName,
          mime_type: input.mimeType,
          file_path: input.filePath,
          storage_key: input.storageKey ?? null,
          kind: input.kind ?? 'unknown',
          sha256: input.sha256,
          size_bytes: input.sizeBytes,
          status: 'registered',
          metadata_json: jsonb(input.metadata ?? {}),
          created_at: timestamp,
          updated_at: timestamp,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
    },

    async getFile(id) {
      const file = await db.selectFrom('files').selectAll().where('id', '=', id).executeTakeFirst();

      return file ?? null;
    },

    updateFileStatus(id, status) {
      return updateFileIngestionState({ id, status });
    },

    updateFileIngestionState,

    async replaceFileChunks(input) {
      const timestamp = nowIso();

      for (const chunk of input.chunks) {
        if (chunk.fileId !== input.fileId) {
          throw new Error('Replacement chunk fileId must match replacement fileId.');
        }
      }

      return db.transaction().execute(async (trx) => {
        const file = await trx
          .selectFrom('files')
          .select(['id', 'project_id'])
          .where('id', '=', input.fileId)
          .forUpdate()
          .executeTakeFirst();

        if (file === undefined) {
          throw new Error('File not found for chunk replacement.');
        }

        for (const chunk of input.chunks) {
          if (chunk.projectId !== file.project_id) {
            throw new Error('Replacement chunk projectId must match file projectId.');
          }

          if (chunk.sessionId !== null) {
            const session = await trx
              .selectFrom('sessions')
              .select('id')
              .where('id', '=', chunk.sessionId)
              .where('project_id', '=', file.project_id)
              .executeTakeFirst();

            if (session === undefined) {
              throw new Error('Replacement chunk sessionId must belong to file project.');
            }
          }
        }

        await trx.deleteFrom('file_chunks').where('file_id', '=', input.fileId).execute();

        if (input.chunks.length === 0) {
          return [];
        }

        return trx
          .insertInto('file_chunks')
          .values(
            input.chunks.map((chunk) => ({
              id: chunk.id,
              file_id: chunk.fileId,
              project_id: chunk.projectId,
              session_id: chunk.sessionId,
              chunk_index: chunk.chunkIndex,
              content: chunk.content,
              token_estimate: chunk.tokenEstimate,
              char_start: chunk.charStart,
              char_end: chunk.charEnd,
              embedding_status: chunk.embeddingStatus,
              vector_id: chunk.vectorId,
              metadata_json: jsonb(chunk.metadata ?? {}),
              created_at: timestamp,
              updated_at: timestamp,
            })),
          )
          .returningAll()
          .execute();
      });
    },

    listProjectFiles(projectId) {
      return db
        .selectFrom('files')
        .selectAll()
        .where('project_id', '=', projectId)
        .orderBy('created_at', 'desc')
        .execute();
    },

    async listProjectVectorIds(projectId) {
      const rows = await db
        .selectFrom('file_chunks')
        .select('vector_id')
        .where('project_id', '=', projectId)
        .where('vector_id', 'is not', null)
        .orderBy('vector_id', 'asc')
        .execute();

      return rows.flatMap((row) => (row.vector_id === null ? [] : [row.vector_id]));
    },

    async listChunksByVectorIds(vectorIds) {
      if (vectorIds.length === 0) {
        return [];
      }

      const order = new Map(vectorIds.map((vectorId, index) => [vectorId, index]));
      const rows = await db
        .selectFrom('file_chunks')
        .innerJoin('files', 'files.id', 'file_chunks.file_id')
        .selectAll('file_chunks')
        .select([
          'files.original_name as original_name',
          'files.kind as file_kind',
          'files.status as file_status',
        ])
        .where('file_chunks.vector_id', 'in', [...vectorIds])
        .where('file_chunks.embedding_status', '=', 'embedded')
        .where('files.kind', '=', 'rag-text')
        .where('files.status', '=', 'indexed')
        .execute();

      return rows.sort((left, right) => {
        const leftOrder = order.get(left.vector_id ?? '') ?? Number.MAX_SAFE_INTEGER;
        const rightOrder = order.get(right.vector_id ?? '') ?? Number.MAX_SAFE_INTEGER;

        return leftOrder - rightOrder;
      });
    },
  };
}
