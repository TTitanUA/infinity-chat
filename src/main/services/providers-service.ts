import { nowIso } from '@main/db/ids';
import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import { capabilityOverridesToJson } from '@main/providers/openai-compatible-settings';
import { ipcContracts, type IpcRequest, type IpcResponse, type JsonValue } from '@shared/ipc';
import { mapProvider, mapProviderModel } from './mappers';

export type ProvidersService = {
  list(): Promise<IpcResponse<'providers:list'>>;
  listModels(
    input: IpcRequest<'providers:listModels'>,
  ): Promise<IpcResponse<'providers:listModels'>>;
  saveOpenAiCompatible(
    input: IpcRequest<'providers:saveOpenAiCompatible'>,
  ): Promise<IpcResponse<'providers:saveOpenAiCompatible'>>;
  syncModels(
    input: IpcRequest<'providers:syncModels'>,
  ): Promise<IpcResponse<'providers:syncModels'>>;
};

export function createProvidersService(
  repositories: Repositories,
  adapterRegistry: ProviderAdapterRegistry,
): ProvidersService {
  return {
    async list() {
      return (await repositories.providers.listProviders()).map(mapProvider);
    },

    async listModels(input) {
      const parsed = ipcContracts['providers:listModels'].input.parse(input);

      return (await repositories.providers.listModels(parsed.providerId)).map(mapProviderModel);
    },

    async saveOpenAiCompatible(input) {
      const parsed = ipcContracts['providers:saveOpenAiCompatible'].input.parse(input);

      return mapProvider(
        await repositories.providers.createProvider({
          name: parsed.name,
          kind: 'openai-compatible',
          baseUrl: parsed.baseUrl,
          enabled: parsed.enabled,
          settings: {
            apiKey: parsed.apiKey,
            baseUrl: parsed.baseUrl,
            providerLocation: parsed.providerLocation,
            timeoutMs: parsed.timeoutMs,
            capabilityOverrides: capabilityOverridesToJson(parsed.capabilityOverrides),
            ...(parsed.providerLocation === 'external'
              ? { externalDataNoticeAcceptedAt: nowIso() }
              : {}),
          },
        }),
      );
    },

    async syncModels(input) {
      const parsed = ipcContracts['providers:syncModels'].input.parse(input);
      const provider = await repositories.providers.getProvider(parsed.providerId);

      if (!provider || provider.enabled !== 1) {
        throw new RangeError('Выбранный провайдер недоступен.');
      }

      const adapter = adapterRegistry.get(provider.kind);
      const models = await adapter.listModels({
        providerId: provider.id,
        settings: decodeJson<JsonValue>(provider.settings_json),
      });

      return (
        await repositories.providers.replaceModels({
          providerId: provider.id,
          models: models.map((model) => ({
            providerId: provider.id,
            ...model,
          })),
        })
      ).map(mapProviderModel);
    },
  };
}
