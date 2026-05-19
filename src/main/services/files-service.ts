import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import type { Repositories } from '@main/db/repositories';
import type { FileRow } from '@main/db/schema';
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

const textExtensions = new Set(['.txt', '.md']);
const textMimeTypes = new Set(['text/plain', 'text/markdown', 'text/x-markdown']);
const imageExtensions = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);
const imageMimeTypes = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

function getFileKind(localPath: string, mimeType: string): 'text' | 'image' | null {
  const extension = extname(localPath).toLowerCase();
  const normalizedMimeType = mimeType.toLowerCase();

  if (textExtensions.has(extension) || textMimeTypes.has(normalizedMimeType)) {
    return 'text';
  }

  if (imageExtensions.has(extension) || imageMimeTypes.has(normalizedMimeType)) {
    return 'image';
  }

  return null;
}

function inferMimeType(localPath: string): string {
  switch (extname(localPath).toLowerCase()) {
    case '.md':
      return 'text/markdown';
    case '.txt':
      return 'text/plain';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.png':
      return 'image/png';
    case '.webp':
      return 'image/webp';
    case '.gif':
      return 'image/gif';
    default:
      return 'application/octet-stream';
  }
}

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
      const fileKind = getFileKind(input.localPath, mimeType);

      if (fileKind === null) {
        throw new RangeError('Unsupported file type.');
      }

      const bytes = await readFile(input.localPath);
      const storageKey = createStorageKey(input.localPath);
      const stored = await dependencies.fileVault.put(storageKey, new Blob([bytes]));
      let registeredFile: FileRow;

      try {
        registeredFile = await repositories.files.registerFile({
          projectId: input.projectId,
          sessionId: input.sessionId ?? null,
          originalName,
          mimeType,
          filePath: stored.fileId,
          sha256: stored.sha256,
          sizeBytes: stored.sizeBytes,
          metadata: input.metadata ?? {},
        });
      } catch (error) {
        await dependencies.fileVault.delete(stored.fileId).catch(() => undefined);

        throw error;
      }

      if (fileKind === 'text') {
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
            storageKey: stored.fileId,
            sha256: stored.sha256,
            sizeBytes: stored.sizeBytes,
          },
        });
      }

      return mapFile(registeredFile);
    },
  };
}
