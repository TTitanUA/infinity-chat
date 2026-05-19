import { stat } from 'node:fs/promises';
import { basename } from 'node:path';
import { createId } from '@main/db/ids';
import type { DatabasePaths } from '@main/db/paths';
import type { Repositories } from '@main/db/repositories';
import {
  classifySelectedFile,
  type SupportedFileKind,
  type SupportedFileType,
} from '@main/files/file-types';
import type { QueueFileIngestionInput } from '@main/files/file-ingestion-queue';
import { copySelectedFileIntoProjectStorage } from '@main/files/file-storage';
import { pickProjectFiles } from '@main/files/project-file-picker';
import { getProjectVisionCapability } from '@main/files/project-vision-capability';
import { ipcContracts, type IpcRequest, type IpcResponse } from '@shared/ipc';
import { mapBackgroundJob, mapFile } from './mappers';

export type FilesService = {
  listProjectFiles(
    input: IpcRequest<'files:listProjectFiles'>,
  ): Promise<IpcResponse<'files:listProjectFiles'>>;
  selectAndRegister(input: SelectAndRegisterFilesInput): Promise<SelectAndRegisterFilesResult>;
  retryIngestion(input: RetryFileIngestionInput): Promise<RetryFileIngestionResult>;
};

export type SelectAndRegisterFilesInput = {
  readonly projectId: string;
  readonly sessionId?: string | null;
};

export type RetryFileIngestionInput = {
  readonly fileId: string;
};

export type RegisteredFileResult = {
  readonly kind: SupportedFileKind;
  readonly file: IpcResponse<'files:listProjectFiles'>[number];
  readonly job: IpcResponse<'jobs:create'> | null;
  readonly warning?: string;
};

export type SelectAndRegisterFilesResult = {
  readonly cancelled: boolean;
  readonly registered: readonly RegisteredFileResult[];
};

export type RetryFileIngestionResult = {
  readonly file: IpcResponse<'files:listProjectFiles'>[number];
  readonly job: IpcResponse<'jobs:create'>;
};

export type FilesServiceDependencies = {
  readonly enqueueIngestion: (input: QueueFileIngestionForServiceInput) => Promise<void>;
  readonly pickFiles?: () => Promise<readonly string[]>;
};

export type QueueFileIngestionForServiceInput = QueueFileIngestionInput;

export function createFilesService(
  repositories: Repositories,
  paths: DatabasePaths,
  dependencies: FilesServiceDependencies,
): FilesService {
  const pickFiles = dependencies.pickFiles ?? pickProjectFiles;

  return {
    async listProjectFiles(input) {
      const parsed = ipcContracts['files:listProjectFiles'].input.parse(input);

      return (await repositories.files.listProjectFiles(parsed.projectId)).map(mapFile);
    },

    async selectAndRegister(input) {
      await validateProjectAndSession(repositories, input);

      const selectedPaths = await pickFiles();

      if (selectedPaths.length === 0) {
        return {
          cancelled: true,
          registered: [],
        };
      }

      const registered: RegisteredFileResult[] = [];

      for (const selectedPath of selectedPaths) {
        const fileType = classifySupportedSelection(selectedPath);
        const fileStats = await stat(selectedPath);

        if (fileStats.size > fileType.maxSizeBytes) {
          throw new RangeError(`Файл слишком большой: ${basename(selectedPath)}.`);
        }

        const storageId = createId();
        const stored = await copySelectedFileIntoProjectStorage({
          dataDir: paths.dataDir,
          fileId: storageId,
          projectId: input.projectId,
          sourcePath: selectedPath,
        });
        const vision =
          fileType.kind === 'image-attachment'
            ? await getProjectVisionCapability(repositories, input.projectId)
            : undefined;
        const file = await repositories.files.registerFile({
          projectId: input.projectId,
          sessionId: input.sessionId ?? null,
          originalName: stored.originalName,
          mimeType: fileType.mimeType,
          filePath: stored.filePath,
          sha256: stored.sha256,
          sizeBytes: stored.sizeBytes,
          metadata: {
            kind: fileType.kind,
            originalSource: 'native-dialog',
            storedRelativePath: stored.relativePath,
            ingestionStage: fileType.kind === 'rag-text' ? 'registered' : 'attachment',
            ...(vision !== undefined ? { vision } : {}),
          },
        });

        if (fileType.kind === 'rag-text') {
          const job = await repositories.jobs.createJob({
            type: 'file.ingestion',
            userStatus: 'Файл ожидает индексации',
            scopeType: 'file',
            projectId: input.projectId,
            sessionId: input.sessionId ?? null,
            fileId: file.id,
            details: {
              originalName: stored.originalName,
              sha256: stored.sha256,
            },
          });
          await dependencies.enqueueIngestion({
            fileId: file.id,
            jobId: job.id,
            projectId: file.project_id,
            sessionId: file.session_id,
            originalName: file.original_name,
            sha256: file.sha256,
            filePath: file.file_path,
          });
          registered.push({
            kind: fileType.kind,
            file: mapFile(file),
            job: mapBackgroundJob(job),
          });
        } else {
          registered.push({
            kind: fileType.kind,
            file: mapFile(file),
            job: null,
            ...(vision?.warning !== undefined ? { warning: vision.warning } : {}),
          });
        }
      }

      return {
        cancelled: false,
        registered,
      };
    },

    async retryIngestion(input) {
      const file = await repositories.files.getFile(input.fileId);

      if (file === null) {
        throw new RangeError('Файл не найден.');
      }

      const fileType = classifySupportedSelection(file.original_name);

      if (fileType.kind !== 'rag-text') {
        throw new RangeError('Повторная индексация доступна только для текстовых файлов.');
      }

      if (file.status !== 'error') {
        throw new RangeError('Повторная индексация доступна только для файлов с ошибкой.');
      }

      const job = await createRetryIngestionJob(repositories, file);
      const updatedFile = await repositories.files.updateFileIngestionState(file.id, {
        status: 'registered',
        metadataPatch: {
          ingestionStage: 'registered',
          ingestionError: null,
        },
      });
      await dependencies.enqueueIngestion({
        fileId: file.id,
        jobId: job.id,
        projectId: file.project_id,
        sessionId: file.session_id,
        originalName: file.original_name,
        sha256: file.sha256,
        filePath: file.file_path,
      });

      return {
        file: mapFile(updatedFile),
        job: mapBackgroundJob(job),
      };
    },
  };
}

async function createRetryIngestionJob(
  repositories: Repositories,
  file: NonNullable<Awaited<ReturnType<Repositories['files']['getFile']>>>,
) {
  try {
    return await repositories.jobs.createJob({
      type: 'file.ingestion',
      userStatus: 'Файл ожидает переиндексации',
      scopeType: 'file',
      projectId: file.project_id,
      sessionId: file.session_id,
      fileId: file.id,
      details: {
        retry: true,
        originalName: file.original_name,
        sha256: file.sha256,
      },
    });
  } catch (error) {
    if (isActiveFileIngestionConstraintError(error)) {
      throw new RangeError('Файл уже ожидает индексации.', { cause: error });
    }

    throw error;
  }
}

function isActiveFileIngestionConstraintError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  const code = 'code' in error ? error.code : undefined;

  return code === 'SQLITE_CONSTRAINT_UNIQUE' || code === 'SQLITE_CONSTRAINT';
}

function classifySupportedSelection(filePath: string): SupportedFileType {
  const fileType = classifySelectedFile(filePath);

  if (fileType === null) {
    throw new RangeError(`Формат файла не поддерживается: ${basename(filePath)}.`);
  }

  return fileType;
}

async function validateProjectAndSession(
  repositories: Repositories,
  input: SelectAndRegisterFilesInput,
): Promise<void> {
  const project = await repositories.projects.getProject(input.projectId);

  if (project === null) {
    throw new RangeError('Проект не найден.');
  }

  if (input.sessionId === undefined || input.sessionId === null) {
    return;
  }

  const session = await repositories.sessions.getSession(input.sessionId);

  if (session === null) {
    throw new RangeError('Сессия не найдена.');
  }

  if (session.project_id !== input.projectId) {
    throw new RangeError('Сессия не принадлежит выбранному проекту.');
  }
}
