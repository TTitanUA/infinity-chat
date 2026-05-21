import { nowIso } from '@main/db/ids';
import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import {
  capabilityOverridesToJson,
  isOpenAiCompatibleApiKeySentinel,
  parseOpenAiCompatibleSettings,
} from '@main/providers/openai-compatible-settings';
import {
  ipcContracts,
  type IpcRequest,
  type IpcResponse,
  type JsonValue,
} from '@shared/ipc';
import { mapProvider, mapProviderModel } from './mappers';

export type ProvidersService = {
  list(): Promise<IpcResponse<'providers:list'>>;
  listModels(
    input: IpcRequest<'providers:listModels'>,
  ): Promise<IpcResponse<'providers:listModels'>>;
  saveOpenAiCompatible(
    input: IpcRequest<'providers:saveOpenAiCompatible'>,
  ): Promise<IpcResponse<'providers:saveOpenAiCompatible'>>;
  updateOpenAiCompatible(
    input: IpcRequest<'providers:updateOpenAiCompatible'>,
  ): Promise<IpcResponse<'providers:updateOpenAiCompatible'>>;
  setEnabled(
    input: IpcRequest<'providers:setEnabled'>,
  ): Promise<IpcResponse<'providers:setEnabled'>>;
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
  type SaveOpenAiCompatibleInput = ReturnType<
    (typeof ipcContracts)['providers:saveOpenAiCompatible']['input']['parse']
  >;
  type UpdateOpenAiCompatibleInput = ReturnType<
    (typeof ipcContracts)['providers:updateOpenAiCompatible']['input']['parse']
  >;
  type ProbeOpenAiCompatibleInput = ReturnType<
    (typeof ipcContracts)['providers:probeOpenAiCompatible']['input']['parse']
  >;

  function isDbTrue(value: unknown): boolean {
    return value === true || value === 1;
  }

  function buildOpenAiCompatibleSettings(
    parsed: SaveOpenAiCompatibleInput | UpdateOpenAiCompatibleInput | ProbeOpenAiCompatibleInput,
    options: { readonly apiKey?: string } = {},
  ): Record<string, JsonValue> {
    return {
      apiKey: options.apiKey ?? parsed.apiKey,
      baseUrl: parsed.baseUrl,
      providerLocation: parsed.providerLocation,
      timeoutMs: parsed.timeoutMs,
      capabilityOverrides: capabilityOverridesToJson(parsed.capabilityOverrides),
      ...(parsed.providerLocation === 'external' ? { externalDataNoticeAcceptedAt: nowIso() } : {}),
    };
  }

  async function getOpenAiCompatibleProvider(providerId: string) {
    const provider = await repositories.providers.getProvider(providerId);

    if (!provider) {
      throw new RangeError('OpenAI-compatible provider was not found.');
    }

    if (provider.kind !== 'openai-compatible') {
      throw new RangeError('Provider is not OpenAI-compatible.');
    }

    return provider;
  }

  function resolveOpenAiCompatibleApiKey(
    parsed: UpdateOpenAiCompatibleInput | ProbeOpenAiCompatibleInput,
    existingSettings: JsonValue,
  ): string {
    if (!isOpenAiCompatibleApiKeySentinel(parsed.apiKey)) {
      return parsed.apiKey;
    }

    const existing = parseOpenAiCompatibleSettings(existingSettings);

    if (existing.apiKey.length === 0 && parsed.providerLocation === 'external') {
      throw new RangeError('External OpenAI-compatible providers require an API key.');
    }

    return existing.apiKey;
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

    async updateOpenAiCompatible(input) {
      const parsed = ipcContracts['providers:updateOpenAiCompatible'].input.parse(input);
      const provider = await getOpenAiCompatibleProvider(parsed.providerId);
      const existingSettings = decodeJson<JsonValue>(provider.settings_json);
      const apiKey = resolveOpenAiCompatibleApiKey(parsed, existingSettings);

      return mapProvider(
        await repositories.providers.updateProvider({
          id: provider.id,
          name: parsed.name,
          baseUrl: parsed.baseUrl,
          enabled: parsed.enabled,
          settings: buildOpenAiCompatibleSettings(parsed, { apiKey }),
        }),
      );
    },

    async setEnabled(input) {
      const parsed = ipcContracts['providers:setEnabled'].input.parse(input);

      return mapProvider(
        await repositories.providers.updateProvider({
          id: parsed.providerId,
          enabled: parsed.enabled,
        }),
      );
    },

    async probeOpenAiCompatible(input) {
      const parsed = ipcContracts['providers:probeOpenAiCompatible'].input.parse(input);
      const adapter = adapterRegistry.get('openai-compatible');
      let providerId = 'probe-openai-compatible';
      let settings = buildOpenAiCompatibleSettings(parsed);

      if (isOpenAiCompatibleApiKeySentinel(parsed.apiKey)) {
        if (!parsed.providerId) {
          throw new RangeError('Existing OpenAI-compatible provider id is required.');
        }

        const provider = await getOpenAiCompatibleProvider(parsed.providerId);
        const existingSettings = decodeJson<JsonValue>(provider.settings_json);
        providerId = provider.id;
        settings = buildOpenAiCompatibleSettings(parsed, {
          apiKey: resolveOpenAiCompatibleApiKey(parsed, existingSettings),
        });
      } else if (parsed.providerId) {
        providerId = parsed.providerId;
      }

      const models = await adapter.listModels({
        providerId,
        settings,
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
