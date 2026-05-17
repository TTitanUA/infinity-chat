import type { Repositories } from '@main/db/repositories';
import { ipcContracts, type IpcRequest, type IpcResponse } from '@shared/ipc';
import { mapFile } from './mappers';

export type FilesService = {
  listProjectFiles(
    input: IpcRequest<'files:listProjectFiles'>,
  ): Promise<IpcResponse<'files:listProjectFiles'>>;
};

export function createFilesService(repositories: Repositories): FilesService {
  return {
    async listProjectFiles(input) {
      const parsed = ipcContracts['files:listProjectFiles'].input.parse(input);

      return (await repositories.files.listProjectFiles(parsed.projectId)).map(mapFile);
    },
  };
}
