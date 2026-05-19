import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import type { Repositories } from '@main/db/repositories';
import type { FileRow } from '@main/db/schema';
import { detectSupportedFileKind, inferMimeType } from '@main/files/file-types';
import type { FileVaultClient } from '@main/files/file-vault-client';
import type { PostgresJobQueue } from '@main/jobs/postgres-job-queue';
import { ipcContracts, type IpcRequest, type IpcResponse } from '@shared/ipc';
import { mapFile } from './mappers';

export type RegisterLocalFileInput = {
  readonly projectId: string;
  readonly sessionId?: string | null;
  readonly localPath: string;
  readonly mimeType?: string;
  readonly metadata?: unknown;
};

export type FilesService = {
  listProjectFiles(
    input: IpcRequest<'files:listProjectFiles'>,
  ): Promise<IpcResponse<'files:listProjectFiles'>>;
  registerLocalFile(
    input: RegisterLocalFileInput,
  ): Promise<IpcResponse<'files:listProjectFiles'>[number]>;
};

export type FilesServiceDependencies = {
  readonly fileVault?: FileVaultClient;
  readonly jobQueue?: PostgresJobQueue;
};

function createStorageKey(localPath: string): string {
  return `file-${randomUUID()}${extname(localPath).toLowerCase()}`;
}

export function createFilesService(
  repositories: Repositories,
  dependencies: FilesServiceDependencies = {},
): FilesService {
  return {
    async listProjectFiles(input) {
      const parsed = ipcContracts['files:listProjectFiles'].input.parse(input);

      return (await repositories.files.listProjectFiles(parsed.projectId)).map(mapFile);
    },

    async registerLocalFile(input) {
      if (dependencies.fileVault === undefined || dependencies.jobQueue === undefined) {
        throw new Error('File storage service is not configured.');
      }

      const originalName = basename(input.localPath);
      const mimeType = input.mimeType ?? inferMimeType(input.localPath);
      const fileKind = detectSupportedFileKind(input.localPath, input.mimeType);

      if (fileKind === null) {
        throw new RangeError('Unsupported file type.');
      }

      const bytes = await readFile(input.localPath);
      const storageKey = createStorageKey(input.localPath);
      const stored = await dependencies.fileVault.put(storageKey, new Blob([bytes]));
      let registeredFile: FileRow | undefined;

      try {
        registeredFile = await repositories.files.registerFile({
          projectId: input.projectId,
          sessionId: input.sessionId ?? null,
          originalName,
          mimeType,
          filePath: stored.fileId,
          storageKey: stored.fileId,
          kind: fileKind,
          sha256: stored.sha256,
          sizeBytes: stored.sizeBytes,
          metadata: input.metadata ?? {},
        });

        if (fileKind === 'rag-text') {
          await dependencies.jobQueue.enqueue({
            type: 'file.ingest',
            scopeType: 'file',
            projectId: registeredFile.project_id,
            sessionId: registeredFile.session_id,
            fileId: registeredFile.id,
            userStatus: 'Файл ожидает индексации',
            details: {
              fileId: registeredFile.id,
              projectId: registeredFile.project_id,
              sessionId: registeredFile.session_id,
              originalName,
              mimeType,
              sha256: stored.sha256,
              sizeBytes: stored.sizeBytes,
            },
          });
        }
      } catch (error) {
        await dependencies.fileVault.delete(stored.fileId).catch(() => undefined);

        if (registeredFile !== undefined) {
          await repositories.files
            .updateFileStatus(registeredFile.id, 'error')
            .catch(() => undefined);
        }

        throw error;
      }

      if (registeredFile === undefined) {
        throw new Error('File registration did not return metadata.');
      }

      return mapFile(registeredFile);
    },
  };
}
