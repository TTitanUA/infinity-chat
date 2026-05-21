import type { Kysely } from 'kysely';
import type { LocalDataPaths } from '@main/db/paths';
import type { Repositories } from '@main/db/repositories';
import { createId, nowIso } from '@main/db/ids';
import { jsonb } from '@main/db/json';
import type { InfinityDatabase } from '@main/db/schema';
import { createFileVaultToken } from '@main/config/local-services';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import { capabilityOverridesToJson } from '@main/providers/openai-compatible-settings';
import type { ProviderModelDescriptor } from '@main/providers/types';
import { ipcContracts, type IpcRequest, type IpcResponse, type JsonValue } from '@shared/ipc';
import { getProviderCapabilitySummary } from './provider-capabilities';

const fileVaultTokenSettingKey = 'localServices.fileVaultToken';

export type SetupService = {
  getStatus(): Promise<IpcResponse<'setup:getStatus'>>;
  complete(input: IpcRequest<'setup:complete'>): Promise<IpcResponse<'setup:complete'>>;
};

type SetupServiceOptions = {
  readonly databasePath: string;
  readonly fileVaultToken?: string;
};

type ParsedSetupInput = ReturnType<(typeof ipcContracts)['setup:complete']['input']['parse']>;
type OpenAiCompatibleSetupInput = Extract<
  ParsedSetupInput,
  { readonly providerMode: 'openai-compatible' }
>;

function buildOpenAiCompatibleSettings(
  input: OpenAiCompatibleSetupInput,
  externalDataNoticeAcceptedAt: string,
): JsonValue {
  const provider = input.openAiCompatibleProvider;
  const settings: Record<string, JsonValue> = {
    apiKey: provider.apiKey,
    baseUrl: provider.baseUrl,
    providerLocation: provider.providerLocation,
    timeoutMs: provider.timeoutMs,
    capabilityOverrides: capabilityOverridesToJson(provider.capabilityOverrides),
  };

  if (provider.providerLocation === 'external') {
    settings.externalDataNoticeAcceptedAt = externalDataNoticeAcceptedAt;
  }

  return settings;
}

export function createSetupService(
  paths: LocalDataPaths,
  repositories: Repositories,
  db: Kysely<InfinityDatabase>,
  adapterRegistry: ProviderAdapterRegistry,
  options: SetupServiceOptions,
): SetupService {
  let completionQueue: Promise<void> = Promise.resolve();

  async function getConfigured(): Promise<boolean> {
    return (await repositories.appSettings.get<boolean>('configured')) === true;
  }

  async function getLocale(): Promise<'ru'> {
    const storedLocale = await repositories.appSettings.get<string>('locale');

    return storedLocale === 'ru' ? 'ru' : 'ru';
  }

  async function buildStatus(): Promise<IpcResponse<'setup:getStatus'>> {
    return {
      configured: await getConfigured(),
      locale: await getLocale(),
      dataDirectory: paths.dataDir,
      databasePath: options.databasePath,
      ...(await getProviderCapabilitySummary(repositories)),
    };
  }

  async function createOpenAiCompatibleProvider(
    trx: Kysely<InfinityDatabase>,
    input: OpenAiCompatibleSetupInput,
    models: readonly ProviderModelDescriptor[],
    timestamp: string,
  ): Promise<void> {
    const providerId = createId();
    const providerSettings = buildOpenAiCompatibleSettings(input, timestamp);

    await trx
      .insertInto('providers')
      .values({
        id: providerId,
        name: input.openAiCompatibleProvider.name,
        kind: 'openai-compatible',
        base_url: input.openAiCompatibleProvider.baseUrl,
        enabled: input.openAiCompatibleProvider.enabled,
        settings_json: jsonb(providerSettings),
        created_at: timestamp,
        updated_at: timestamp,
      })
      .execute();

    for (const model of models) {
      await trx
        .insertInto('provider_models')
        .values({
          id: createId(),
          provider_id: providerId,
          name: model.name,
          provider_model_id: model.name,
          display_name: model.name,
          model_type: model.modelType,
          context_window: model.contextWindow,
          supports_streaming: model.supportsStreaming,
          supports_vision: model.supportsVision,
          supports_embeddings: model.supportsEmbeddings,
          created_at: timestamp,
          updated_at: timestamp,
        })
        .execute();
    }
  }

  async function setAppSetting(
    trx: Kysely<InfinityDatabase>,
    key: string,
    value: unknown,
    timestamp: string,
  ): Promise<void> {
    await trx
      .insertInto('app_settings')
      .values({
        key,
        value_json: jsonb(value),
        updated_at: timestamp,
      })
      .onConflict((oc) =>
        oc.column('key').doUpdateSet({
          value_json: jsonb(value),
          updated_at: timestamp,
        }),
      )
      .execute();
  }

  async function runCompletion(
    input: IpcRequest<'setup:complete'>,
  ): Promise<IpcResponse<'setup:complete'>> {
    const parsed = ipcContracts['setup:complete'].input.parse(input);
    const existingFileVaultToken =
      await repositories.appSettings.get<string>(fileVaultTokenSettingKey);
    const fileVaultToken =
      existingFileVaultToken ?? options.fileVaultToken ?? createFileVaultToken();
    let syncedModels: readonly ProviderModelDescriptor[] = [];

    if (parsed.providerMode === 'openai-compatible') {
      const settings = buildOpenAiCompatibleSettings(parsed, nowIso());
      const adapter = adapterRegistry.get('openai-compatible');

      syncedModels = await adapter.listModels({
        providerId: 'setup-openai-compatible',
        settings,
      });

      if (!syncedModels.some((model) => model.modelType === 'chat')) {
        throw new RangeError('Провайдер не вернул chat-модели.');
      }
    }

    await db.transaction().execute(async (trx) => {
      const timestamp = nowIso();

      if (parsed.providerMode === 'openai-compatible') {
        await createOpenAiCompatibleProvider(trx, parsed, syncedModels, timestamp);
      }

      await setAppSetting(trx, 'locale', parsed.locale, timestamp);
      await setAppSetting(trx, fileVaultTokenSettingKey, fileVaultToken, timestamp);
      await setAppSetting(trx, 'configured', true, timestamp);
    });

    return buildStatus();
  }

  async function enqueueCompletion(
    input: IpcRequest<'setup:complete'>,
  ): Promise<IpcResponse<'setup:complete'>> {
    const operation = completionQueue.then(() => runCompletion(input));
    completionQueue = operation.then(
      () => undefined,
      () => undefined,
    );

    return operation;
  }

  return {
    getStatus: buildStatus,
    complete: enqueueCompletion,
  };
}
