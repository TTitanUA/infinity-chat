import { sql, type Kysely, type RawBuilder, type Updateable } from 'kysely';
import {
  normalizeMessageSearchQuery,
  SEARCH_HIT_CLOSE,
  SEARCH_HIT_OPEN,
} from '@main/search/message-search';
import { createId, nowIso } from '../ids';
import { decodeJson, encodeJson } from '../json';
import type {
  FileChunkRow,
  FileRow,
  FilesTable,
  InfinityDatabase,
  NewFileChunkRow,
} from '../schema';

export type RegisterFileInput = {
  readonly projectId: string;
  readonly sessionId?: string | null;
  readonly originalName: string;
  readonly mimeType: string;
  readonly filePath: string;
  readonly sha256: string;
  readonly sizeBytes: number;
  readonly metadata?: unknown;
};

export type ReplaceFileChunkInput = {
  readonly chunkIndex: number;
  readonly content: string;
  readonly tokenEstimate: number;
  readonly charStart: number;
  readonly charEnd: number;
  readonly vectorId?: string | null;
  readonly metadata?: unknown;
};

export type ReplaceFileChunksInput = {
  readonly fileId: string;
  readonly projectId: string;
  readonly sessionId?: string | null;
  readonly chunks: readonly ReplaceFileChunkInput[];
};

export type SearchFileChunksInput = {
  readonly projectId: string;
  readonly sessionId?: string | null;
  readonly query: string;
  readonly limit?: number;
};

export type UpdateFileIngestionStateInput = {
  readonly status?: FileRow['status'];
  readonly metadataPatch?: Record<string, unknown>;
};

export type FileChunkSearchResult = {
  readonly chunk: FileChunkRow;
  readonly rank: number;
  readonly snippet: string;
};

export type FilesRepository = {
  registerFile(input: RegisterFileInput): Promise<FileRow>;
  getFile(id: string): Promise<FileRow | null>;
  updateFileStatus(id: string, status: FileRow['status']): Promise<FileRow>;
  updateFileIngestionState(id: string, input: UpdateFileIngestionStateInput): Promise<FileRow>;
  listProjectFiles(projectId: string): Promise<FileRow[]>;
  replaceFileChunks(input: ReplaceFileChunksInput): Promise<FileChunkRow[]>;
  listFileChunks(fileId: string): Promise<FileChunkRow[]>;
  searchFileChunks(input: SearchFileChunksInput): Promise<FileChunkSearchResult[]>;
};

const DEFAULT_FILE_CHUNK_SEARCH_LIMIT = 20;
const MAX_FILE_CHUNK_SEARCH_LIMIT = 50;

type FileChunkSearchRow = FileChunkRow & {
  readonly rank: number;
  readonly snippet: string;
};

function clampSearchLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) {
    return DEFAULT_FILE_CHUNK_SEARCH_LIMIT;
  }

  return Math.min(Math.max(Math.floor(limit), 1), MAX_FILE_CHUNK_SEARCH_LIMIT);
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function createFilesRepository(db: Kysely<InfinityDatabase>): FilesRepository {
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
          sha256: input.sha256,
          size_bytes: input.sizeBytes,
          status: 'registered',
          metadata_json: encodeJson(input.metadata ?? {}),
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
      const update: Updateable<FilesTable> = {
        status,
        updated_at: nowIso(),
      };

      return db
        .updateTable('files')
        .set(update)
        .where('id', '=', id)
        .returningAll()
        .executeTakeFirstOrThrow();
    },

    async updateFileIngestionState(id, input) {
      return db.transaction().execute(async (trx) => {
        const existing = await trx
          .selectFrom('files')
          .select('metadata_json')
          .where('id', '=', id)
          .executeTakeFirstOrThrow();
        const currentMetadata = decodeJson<unknown>(existing.metadata_json);
        const update: Updateable<FilesTable> = {
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.metadataPatch !== undefined
            ? {
                metadata_json: encodeJson({
                  ...(isJsonObject(currentMetadata) ? currentMetadata : {}),
                  ...input.metadataPatch,
                }),
              }
            : {}),
          updated_at: nowIso(),
        };

        return trx
          .updateTable('files')
          .set(update)
          .where('id', '=', id)
          .returningAll()
          .executeTakeFirstOrThrow();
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

    replaceFileChunks(input) {
      return db.transaction().execute(async (trx) => {
        const file = await trx
          .selectFrom('files')
          .select(['project_id', 'session_id'])
          .where('id', '=', input.fileId)
          .executeTakeFirstOrThrow();
        const sessionId = input.sessionId === undefined ? file.session_id : input.sessionId;

        if (file.project_id !== input.projectId) {
          throw new Error('file_chunks.file_id project mismatch');
        }

        if (file.session_id !== sessionId) {
          throw new Error('file_chunks.session_id project mismatch');
        }

        await trx.deleteFrom('file_chunks').where('file_id', '=', input.fileId).execute();

        if (input.chunks.length === 0) {
          return [];
        }

        const timestamp = nowIso();
        const rows: NewFileChunkRow[] = input.chunks.map((chunk) => {
          const vectorId = chunk.vectorId ?? null;

          return {
            id: createId(),
            file_id: input.fileId,
            project_id: file.project_id,
            session_id: file.session_id,
            chunk_index: chunk.chunkIndex,
            content: chunk.content,
            token_estimate: chunk.tokenEstimate,
            char_start: chunk.charStart,
            char_end: chunk.charEnd,
            embedding_status: vectorId === null ? 'pending' : 'embedded',
            vector_id: vectorId,
            metadata_json: encodeJson(chunk.metadata ?? {}),
            created_at: timestamp,
            updated_at: timestamp,
          };
        });

        await trx.insertInto('file_chunks').values(rows).execute();

        return trx
          .selectFrom('file_chunks')
          .selectAll()
          .where('file_id', '=', input.fileId)
          .orderBy('chunk_index', 'asc')
          .execute();
      });
    },

    listFileChunks(fileId) {
      return db
        .selectFrom('file_chunks')
        .selectAll()
        .where('file_id', '=', fileId)
        .orderBy('chunk_index', 'asc')
        .execute();
    },

    async searchFileChunks(input) {
      const normalizedQuery = normalizeMessageSearchQuery(input.query);

      if (normalizedQuery === null) {
        return [];
      }

      const filters: RawBuilder<unknown>[] = [
        sql`file_chunks_fts MATCH ${normalizedQuery}`,
        sql`c.project_id = ${input.projectId}`,
      ];

      if (input.sessionId !== undefined) {
        filters.push(
          input.sessionId === null
            ? sql`c.session_id IS NULL`
            : sql`c.session_id = ${input.sessionId}`,
        );
      }

      const result = await sql<FileChunkSearchRow>`
        SELECT
          c.*,
          rank,
          snippet(file_chunks_fts, 4, ${SEARCH_HIT_OPEN}, ${SEARCH_HIT_CLOSE}, '...', 12) AS snippet
        FROM file_chunks_fts
        INNER JOIN file_chunks AS c ON c.id = file_chunks_fts.chunk_id
        WHERE ${sql.join(filters, sql` AND `)}
        ORDER BY rank, c.created_at ASC, c.chunk_index ASC
        LIMIT ${clampSearchLimit(input.limit)}
      `.execute(db);

      return result.rows.map(({ rank, snippet, ...chunk }) => ({
        chunk,
        rank,
        snippet,
      }));
    },
  };
}
