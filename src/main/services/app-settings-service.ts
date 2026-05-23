import type { Repositories } from '@main/db/repositories';
import { ipcContracts, jsonValueSchema, type IpcRequest, type IpcResponse } from '@shared/ipc';
import { parseMemorySettings } from '@shared/memory-settings';

export type AppSettingsService = {
  get(input: IpcRequest<'settings:get'>): Promise<IpcResponse<'settings:get'>>;
  set(input: IpcRequest<'settings:set'>): Promise<IpcResponse<'settings:set'>>;
};

export function createAppSettingsService(repositories: Repositories): AppSettingsService {
  return {
    async get(input) {
      const parsed = ipcContracts['settings:get'].input.parse(input);
      const stored = await repositories.appSettings.get(parsed.key);
      const value =
        parsed.key === 'memorySettings'
          ? parseMemorySettings(stored)
          : jsonValueSchema.nullable().parse(stored);

      return {
        key: parsed.key,
        value,
      };
    },

    async set(input) {
      const parsed = ipcContracts['settings:set'].input.parse(input);
      const value =
        parsed.key === 'memorySettings' ? parseMemorySettings(parsed.value) : parsed.value;
      await repositories.appSettings.set(parsed.key, value);

      return {
        key: parsed.key,
        value,
      };
    },
  };
}
