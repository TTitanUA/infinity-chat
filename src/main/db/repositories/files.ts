import type { Kysely, Updateable } from 'kysely';
import { createId, nowIso } from '../ids';
import { encodeJson } from '../json';
import type { FileRow, FilesTable, InfinityDatabase } from '../schema';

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

export type FilesRepository = {
  registerFile(input: RegisterFileInput): Promise<FileRow>;
  getFile(id: string): Promise<FileRow | null>;
  updateFileStatus(id: string, status: FileRow['status']): Promise<FileRow>;
  listProjectFiles(projectId: string): Promise<FileRow[]>;
};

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
      const file = await db
        .selectFrom('files')
        .selectAll()
        .where('id', '=', id)
        .executeTakeFirst();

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

    listProjectFiles(projectId) {
      return db
        .selectFrom('files')
        .selectAll()
        .where('project_id', '=', projectId)
        .orderBy('created_at', 'desc')
        .execute();
    },
  };
}
