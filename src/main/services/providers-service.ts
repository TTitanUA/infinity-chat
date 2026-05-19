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
  probeOpenAiCompatible(
    input: IpcRequest<'providers:probeOpenAiCompatible'>,
  ): Promise<IpcResponse<'providers:probeOpenAiCompatible'>>;
  syncModels(
    input: IpcRequest<'providers:syncModels'>,
  ): Promise<IpcResponse<'providers:syncModels'>>;
};

export function createProvidersService(
  repositories: Repositories,
  adapterRegistry: ProviderAdapterRegistry,
): ProvidersService {
  function isDbTrue(value: unknown): boolean {
    return value === true || value === 1;
  }

  function buildOpenAiCompatibleSettings(
    parsed: ReturnType<(typeof ipcContracts)['providers:saveOpenAiCompatible']['input']['parse']>,
  ): Record<string, JsonValue> {
    return {
      apiKey: parsed.apiKey,
      baseUrl: parsed.baseUrl,
      providerLocation: parsed.providerLocation,
      timeoutMs: parsed.timeoutMs,
      capabilityOverrides: capabilityOverridesToJson(parsed.capabilityOverrides),
      ...(parsed.providerLocation === 'external' ? { externalDataNoticeAcceptedAt: nowIso() } : {}),
    };
  }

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
            ...buildOpenAiCompatibleSettings(parsed),
          },
        }),
      );
    },

    async probeOpenAiCompatible(input) {
      const parsed = ipcContracts['providers:probeOpenAiCompatible'].input.parse(input);
      const adapter = adapterRegistry.get('openai-compatible');
      const models = await adapter.listModels({
        providerId: 'probe-openai-compatible',
        settings: buildOpenAiCompatibleSettings(parsed),
      });
      const chatModelCount = models.filter((model) => model.modelType === 'chat').length;

      if (chatModelCount === 0) {
        throw new RangeError('Провайдер доступен, но не вернул chat-модели.');
      }

      return {
        chatModelCount,
        modelCount: models.length,
      };
    },

    async syncModels(input) {
      const parsed = ipcContracts['providers:syncModels'].input.parse(input);
      const provider = await repositories.providers.getProvider(parsed.providerId);

      if (!provider || !isDbTrue(provider.enabled)) {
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
