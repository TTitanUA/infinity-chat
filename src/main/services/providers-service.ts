import type { Repositories } from '@main/db/repositories';
import { ipcContracts, type IpcRequest, type IpcResponse } from '@shared/ipc';
import { mapProvider, mapProviderModel } from './mappers';

export type ProvidersService = {
  list(): Promise<IpcResponse<'providers:list'>>;
  listModels(
    input: IpcRequest<'providers:listModels'>,
  ): Promise<IpcResponse<'providers:listModels'>>;
};

export function createProvidersService(repositories: Repositories): ProvidersService {
  return {
    async list() {
      return (await repositories.providers.listProviders()).map(mapProvider);
    },

    async listModels(input) {
      const parsed = ipcContracts['providers:listModels'].input.parse(input);

      return (await repositories.providers.listModels(parsed.providerId)).map(mapProviderModel);
    },
  };
}
