import type { Repositories } from '@main/db/repositories';
import { ipcContracts, type IpcRequest, type IpcResponse } from '@shared/ipc';

export type AppSettingsService = {
  get(input: IpcRequest<'settings:get'>): Promise<IpcResponse<'settings:get'>>;
  set(input: IpcRequest<'settings:set'>): Promise<IpcResponse<'settings:set'>>;
};

export function createAppSettingsService(repositories: Repositories): AppSettingsService {
  return {
    async get(input) {
      const parsed = ipcContracts['settings:get'].input.parse(input);

      return {
        key: parsed.key,
        value: await repositories.appSettings.get(parsed.key),
      };
    },

    async set(input) {
      const parsed = ipcContracts['settings:set'].input.parse(input);
      await repositories.appSettings.set(parsed.key, parsed.value);

      return {
        key: parsed.key,
        value: parsed.value,
      };
    },
  };
}
