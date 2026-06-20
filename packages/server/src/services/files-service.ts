import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import type { Repositories } from '@main/db/repositories';
import type { FileRow } from '@main/db/schema';
import { detectSupportedFileKind, inferMimeType } from '@main/files/file-types';
import type { FileVaultClient } from '@main/files/file-vault-client';
import { resolveVisionAttachmentMetadata } from '@main/files/vision-attachment';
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

export type RegisterLocalFilesInput = {
  readonly projectId: string;
  readonly sessionId?: string | null;
  readonly localPaths: readonly string[];
};

export type RegisterFileContentInput = {
  readonly projectId: string;
  readonly sessionId?: string | null;
  readonly originalName: string;
  readonly bytes: Uint8Array;
  readonly mimeType?: string;
  readonly metadata?: unknown;
};

export type UploadedFileContent = {
  readonly originalName: string;
  readonly bytes: Uint8Array;
  readonly mimeType?: string;
};

export type RegisterUploadedFilesInput = {
  readonly projectId: string;
  readonly sessionId?: string | null;
  readonly files: readonly UploadedFileContent[];
};

export type FilesService = {
  listProjectFiles(
    input: IpcRequest<'files:listProjectFiles'>,
  ): Promise<IpcResponse<'files:listProjectFiles'>>;
  registerFileContent(
    input: RegisterFileContentInput,
  ): Promise<IpcResponse<'files:listProjectFiles'>[number]>;
  registerLocalFile(
    input: RegisterLocalFileInput,
  ): Promise<IpcResponse<'files:listProjectFiles'>[number]>;
  registerLocalFiles(
    input: RegisterLocalFilesInput,
  ): Promise<IpcResponse<'files:selectAndRegister'>>;
  registerUploadedFiles(
    input: RegisterUploadedFilesInput,
  ): Promise<IpcResponse<'files:selectAndRegister'>>;
};

export type FilesServiceDependencies = {
  readonly fileVault?: FileVaultClient;
  readonly jobQueue?: PostgresJobQueue;
};

function createStorageKey(localPath: string): string {
  return `file-${randomUUID()}${extname(localPath).toLowerCase()}`;
}

function getObjectMetadata(value: unknown): Record<string, unknown> {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    return { ...value };
  }

  return {};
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

    async registerFileContent(input) {
      if (dependencies.fileVault === undefined || dependencies.jobQueue === undefined) {
        throw new Error('File storage service is not configured.');
      }

      const originalName = input.originalName;
      const mimeType = input.mimeType ?? inferMimeType(originalName);
      const fileKind = detectSupportedFileKind(originalName, input.mimeType);

      if (fileKind === null) {
        throw new RangeError('Unsupported file type.');
      }

      const metadata = getObjectMetadata(input.metadata);

      if (fileKind === 'image-attachment') {
        const project = await repositories.projects.getProject(input.projectId);

        if (project === null) {
          throw new Error('Project not found for file registration.');
        }

        const models =
          project.provider_id === null
            ? []
            : await repositories.providers.listModels(project.provider_id);

        metadata.vision = resolveVisionAttachmentMetadata({ project, models });
      }

      const bytes = input.bytes;
      const storageKey = createStorageKey(originalName);
      // Cast: a runtime Uint8Array is always a valid BlobPart; the @types/node
      // generic widens to Uint8Array<ArrayBufferLike> which the lib type rejects.
      const stored = await dependencies.fileVault.put(storageKey, new Blob([bytes as BlobPart]));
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
          metadata,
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

    async registerLocalFile(input) {
      const bytes = await readFile(input.localPath);

      return this.registerFileContent({
        projectId: input.projectId,
        sessionId: input.sessionId ?? null,
        originalName: basename(input.localPath),
        bytes,
        ...(input.mimeType === undefined ? {} : { mimeType: input.mimeType }),
        ...(input.metadata === undefined ? {} : { metadata: input.metadata }),
      });
    },

    async registerLocalFiles(input) {
      if (dependencies.fileVault === undefined || dependencies.jobQueue === undefined) {
        throw new Error('File storage service is not configured.');
      }

      const files: IpcResponse<'files:selectAndRegister'>['files'] = [];
      const rejected: IpcResponse<'files:selectAndRegister'>['rejected'] = [];

      for (const localPath of input.localPaths) {
        try {
          files.push(
            await this.registerLocalFile({
              projectId: input.projectId,
              sessionId: input.sessionId ?? null,
              localPath,
            }),
          );
        } catch (error) {
          if (error instanceof RangeError) {
            rejected.push({
              originalName: basename(localPath),
              message: 'Этот тип файла пока не поддерживается.',
            });
            continue;
          }

          throw error;
        }
      }

      return {
        cancelled: false,
        files,
        rejected,
      };
    },

    async registerUploadedFiles(input) {
      if (dependencies.fileVault === undefined || dependencies.jobQueue === undefined) {
        throw new Error('File storage service is not configured.');
      }

      const files: IpcResponse<'files:selectAndRegister'>['files'] = [];
      const rejected: IpcResponse<'files:selectAndRegister'>['rejected'] = [];

      for (const file of input.files) {
        try {
          files.push(
            await this.registerFileContent({
              projectId: input.projectId,
              sessionId: input.sessionId ?? null,
              originalName: file.originalName,
              bytes: file.bytes,
              ...(file.mimeType === undefined ? {} : { mimeType: file.mimeType }),
            }),
          );
        } catch (error) {
          if (error instanceof RangeError) {
            rejected.push({
              originalName: file.originalName,
              message: 'Этот тип файла пока не поддерживается.',
            });
            continue;
          }

          throw error;
        }
      }

      return {
        cancelled: false,
        files,
        rejected,
      };
    },
  };
}
